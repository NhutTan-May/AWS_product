"""Unit tests for backend/process_image/lambda_function.py."""
import io
import json
import unittest
from contextlib import redirect_stdout

from tests.mock_aws import get_client_error_class, load_lambda

ENV = {
    "TABLE_NAME": "imageguard-images",
    "BUCKET_NAME": "imageguard-images-123456789012",
    "TOPIC_ARN": "arn:aws:sns:us-east-1:123456789012:imageguard-alerts",
    "BLOCKED_CATEGORIES": "Explicit,Violence,Visually Disturbing,Drugs & Tobacco,Hate Symbols",
    "MIN_MODERATION_CONFIDENCE": "60",
    "MAX_LABELS": "10",
    "MIN_LABEL_CONFIDENCE": "80",
    "MAX_IMAGE_BYTES": str(5 * 1024 * 1024),
}


def make_s3_event(key="uploads/user-1/img-1.jpg", size=1024, bucket=ENV["BUCKET_NAME"]):
    return {
        "Records": [
            {
                "s3": {
                    "bucket": {"name": bucket},
                    "object": {"key": key, "size": size},
                }
            }
        ]
    }


class TestProcessImage(unittest.TestCase):
    def setUp(self):
        self.mod, self.mocks = load_lambda("backend/process_image/lambda_function.py", ENV)
        self.rek = self.mocks["clients"]["rekognition"]
        self.sns = self.mocks["clients"]["sns"]
        self.table = self.mocks["table"]

    def test_clean_image_is_approved_labeled_and_emits_emf(self):
        self.rek.detect_moderation_labels.return_value = {"ModerationLabels": []}
        self.rek.detect_labels.return_value = {
            "Labels": [{"Name": "Laptop", "Confidence": 98.456}]
        }

        buf = io.StringIO()
        with redirect_stdout(buf):
            res = self.mod.lambda_handler(make_s3_event(), None)

        self.assertEqual(res, {"processed": 1})
        self.rek.detect_moderation_labels.assert_called_once()
        self.rek.detect_labels.assert_called_once()
        self.sns.publish.assert_not_called()

        vals = self.table.update_item.call_args.kwargs["ExpressionAttributeValues"]
        self.assertEqual(vals[":st"], "APPROVED")
        self.assertEqual(vals[":lb"][0]["name"], "Laptop")

        emf_line = json.loads(buf.getvalue().strip().splitlines()[-1])
        self.assertEqual(emf_line["ImagesProcessed"], 1)
        self.assertEqual(emf_line["ImagesApproved"], 1)
        self.assertEqual(emf_line["ImagesRejected"], 0)

    def test_violating_image_is_rejected_skips_detect_labels_and_alerts_after_db(self):
        call_order = []
        self.rek.detect_moderation_labels.return_value = {
            "ModerationLabels": [
                {"Name": "Weapons", "ParentName": "Violence", "Confidence": 96.5},
                {"Name": "Violence", "ParentName": "", "Confidence": 96.5},
            ]
        }
        self.table.update_item.side_effect = lambda **kw: call_order.append("update_item")
        self.sns.publish.side_effect = lambda **kw: call_order.append("sns_publish")

        with redirect_stdout(io.StringIO()):
            self.mod.lambda_handler(make_s3_event(key="uploads/user-1/img-bad.png"), None)

        self.rek.detect_labels.assert_not_called()
        self.assertEqual(call_order, ["update_item", "sns_publish"])

        vals = self.table.update_item.call_args.kwargs["ExpressionAttributeValues"]
        self.assertEqual(vals[":st"], "REJECTED")
        self.assertEqual(vals[":bc"], ["Violence"])

        sns_msg = json.loads(self.sns.publish.call_args.kwargs["Message"])
        self.assertEqual(sns_msg["event"], "IMAGE_REJECTED")
        self.assertEqual(sns_msg["blockedCategories"], ["Violence"])
        self.assertNotIn("uploadUrl", sns_msg)
        self.assertNotIn("imageUrl", sns_msg)

    def test_idempotency_conditional_failure_skips_sns_alert(self):
        ClientError = get_client_error_class()
        self.rek.detect_moderation_labels.return_value = {
            "ModerationLabels": [{"Name": "Explicit", "ParentName": "", "Confidence": 91.0}]
        }
        self.table.update_item.side_effect = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException", "Message": "Already processed"}},
            "UpdateItem",
        )

        with redirect_stdout(io.StringIO()):
            self.mod.lambda_handler(make_s3_event(), None)

        self.sns.publish.assert_not_called()

    def test_invalid_key_or_wrong_bucket_is_skipped(self):
        self.mod.lambda_handler(make_s3_event(key="uploads/../secret/img.jpg"), None)
        self.mod.lambda_handler(make_s3_event(bucket="other-bucket"), None)
        self.rek.detect_moderation_labels.assert_not_called()
        self.table.update_item.assert_not_called()

    def test_oversized_or_corrupt_image_marked_rejected_without_raising(self):
        with redirect_stdout(io.StringIO()):
            self.mod.lambda_handler(make_s3_event(size=6 * 1024 * 1024), None)
        vals = self.table.update_item.call_args.kwargs["ExpressionAttributeValues"]
        self.assertEqual(vals[":st"], "REJECTED")
        self.assertEqual(vals[":rs"], "TOO_LARGE")

        ClientError = get_client_error_class()
        self.rek.detect_moderation_labels.side_effect = ClientError(
            {"Error": {"Code": "InvalidImageFormatException", "Message": "Bad image"}},
            "DetectModerationLabels",
        )
        with redirect_stdout(io.StringIO()):
            self.mod.lambda_handler(make_s3_event(size=1024), None)
        vals2 = self.table.update_item.call_args.kwargs["ExpressionAttributeValues"]
        self.assertEqual(vals2[":st"], "REJECTED")
        self.assertIn("INVALID_IMAGE", vals2[":rs"])

    def test_sns_error_does_not_raise_and_emits_alert_failed_metric(self):
        ClientError = get_client_error_class()
        self.rek.detect_moderation_labels.return_value = {
            "ModerationLabels": [{"Name": "Explicit", "ParentName": "", "Confidence": 95.0}]
        }
        self.sns.publish.side_effect = ClientError(
            {"Error": {"Code": "InternalError", "Message": "SNS down"}},
            "Publish",
        )

        buf = io.StringIO()
        with redirect_stdout(buf):
            res = self.mod.lambda_handler(make_s3_event(), None)

        self.assertEqual(res, {"processed": 1})
        lines = [json.loads(line) for line in buf.getvalue().strip().splitlines()]
        self.assertTrue(any(item.get("AlertPublishFailed") == 1 for item in lines))


if __name__ == "__main__":
    unittest.main()
