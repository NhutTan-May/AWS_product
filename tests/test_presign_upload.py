"""Unit tests for backend/presign_upload/lambda_function.py."""
import json
import unittest

from tests.mock_aws import get_client_error_class, load_lambda

ENV = {
    "BUCKET_NAME": "imageguard-images-123456789012",
    "TABLE_NAME": "imageguard-images",
    "URL_EXPIRES_SECONDS": "300",
    "AWS_REGION": "us-east-1",
}


def make_event(sub="user-sub-1", body='{"contentType": "image/jpeg"}'):
    event = {"requestContext": {"authorizer": {"jwt": {"claims": {}}}}, "body": body}
    if sub is not None:
        event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"] = sub
    return event


class TestPresignUpload(unittest.TestCase):
    def setUp(self):
        self.mod, self.mocks = load_lambda("backend/presign_upload/lambda_function.py", ENV)
        self.s3 = self.mocks["clients"]["s3"]
        self.table = self.mocks["table"]
        self.s3.generate_presigned_url.return_value = "https://example.s3.amazonaws.com/presigned"

    def test_missing_jwt_sub_returns_401(self):
        res = self.mod.lambda_handler(make_event(sub=None), None)
        self.assertEqual(res["statusCode"], 401)
        self.table.put_item.assert_not_called()

    def test_invalid_json_body_returns_400(self):
        res = self.mod.lambda_handler(make_event(body="{not-json"), None)
        self.assertEqual(res["statusCode"], 400)
        self.table.put_item.assert_not_called()

    def test_unsupported_content_type_returns_400(self):
        res = self.mod.lambda_handler(make_event(body='{"contentType": "image/gif"}'), None)
        self.assertEqual(res["statusCode"], 400)
        self.table.put_item.assert_not_called()

    def test_valid_jpeg_creates_pending_item_and_returns_201(self):
        res = self.mod.lambda_handler(make_event(sub="user-abc", body='{"contentType": "image/jpeg"}'), None)
        self.assertEqual(res["statusCode"], 201)
        payload = json.loads(res["body"])
        self.assertEqual(payload["contentType"], "image/jpeg")
        self.assertEqual(payload["expiresIn"], 300)
        self.assertEqual(payload["uploadUrl"], "https://example.s3.amazonaws.com/presigned")

        put_kwargs = self.table.put_item.call_args.kwargs
        item = put_kwargs["Item"]
        self.assertEqual(item["userId"], "user-abc")
        self.assertEqual(item["imageId"], payload["imageId"])
        self.assertEqual(item["status"], "PENDING")
        self.assertEqual(item["s3Key"], f"uploads/user-abc/{payload['imageId']}.jpg")
        self.assertEqual(put_kwargs["ConditionExpression"], "attribute_not_exists(imageId)")

    def test_valid_png_uses_png_extension(self):
        res = self.mod.lambda_handler(make_event(sub="user-abc", body='{"contentType": "image/png"}'), None)
        self.assertEqual(res["statusCode"], 201)
        payload = json.loads(res["body"])
        self.assertEqual(payload["contentType"], "image/png")
        item = self.table.put_item.call_args.kwargs["Item"]
        self.assertTrue(item["s3Key"].endswith(".png"))

    def test_dynamodb_error_returns_500(self):
        ClientError = get_client_error_class()
        self.table.put_item.side_effect = ClientError(
            {"Error": {"Code": "ProvisionedThroughputExceededException", "Message": "throttled"}},
            "PutItem",
        )
        res = self.mod.lambda_handler(make_event(), None)
        self.assertEqual(res["statusCode"], 500)
        self.s3.generate_presigned_url.assert_not_called()


if __name__ == "__main__":
    unittest.main()
