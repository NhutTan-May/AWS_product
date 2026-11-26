"""Unit tests for backend/get_feed/lambda_function.py."""
import json
import unittest
from decimal import Decimal

from tests.mock_aws import load_lambda

ENV = {
    "BUCKET_NAME": "imageguard-images-123456789012",
    "TABLE_NAME": "imageguard-images",
    "INDEX_NAME": "PublicFeedIndex",
    "URL_EXPIRES_SECONDS": "300",
    "MAX_ITEMS": "50",
    "AWS_REGION": "us-east-1",
}


class TestGetFeed(unittest.TestCase):
    def setUp(self):
        self.mod, self.mocks = load_lambda("backend/get_feed/lambda_function.py", ENV)
        self.s3 = self.mocks["clients"]["s3"]
        self.table = self.mocks["table"]
        self.s3.generate_presigned_url.side_effect = (
            lambda op, Params, ExpiresIn: f"https://signed.example/{Params['Key']}"
        )

        self.table.query.return_value = {
            "Items": [
                {
                    "userId": "secret-sub-1",
                    "imageId": "pub-1",
                    "s3Key": "uploads/secret-sub-1/pub-1.png",
                    "status": "APPROVED",
                    "feedScope": "PUBLIC",
                    "publishedAt": "2026-11-26T10:00:00+00:00",
                    "authorLabel": "nh***",
                    "caption": "Ban laptop",
                    "labels": [{"name": "Laptop", "confidence": Decimal("98.5")}],
                    "moderationLabels": [{"name": "Safe"}],
                },
                {
                    "userId": "secret-sub-2",
                    "imageId": "bad-leak",
                    "s3Key": "uploads/secret-sub-2/bad-leak.jpg",
                    "status": "REJECTED",  # must be blocked by defense-in-depth
                    "feedScope": "PUBLIC",
                    "publishedAt": "2026-11-26T09:00:00+00:00",
                    "labels": [],
                },
                {
                    "userId": "secret-sub-3",
                    "imageId": "pub-2",
                    "status": "APPROVED",
                    "feedScope": "PUBLIC",
                    "publishedAt": "2026-11-26T08:00:00+00:00",
                    "authorLabel": "an***",
                    "labels": [{"name": "Bicycle", "confidence": Decimal("95.0")}],
                },
            ]
        }

    def test_queries_public_feed_index_filters_approved_and_redacts_private_fields(self):
        res = self.mod.lambda_handler({}, None)
        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])

        self.assertEqual(body["total"], 2)
        images = body["images"]
        self.assertEqual([i["imageId"] for i in images], ["pub-1", "pub-2"])
        self.assertEqual(images[0]["imageUrl"], "https://signed.example/uploads/secret-sub-1/pub-1.png")
        self.assertEqual(images[1]["imageUrl"], "https://signed.example/uploads/secret-sub-3/pub-2.jpg")
        self.assertEqual(images[0]["authorLabel"], "nh***")

        for item in images:
            self.assertNotIn("userId", item)
            self.assertNotIn("s3Key", item)
            self.assertNotIn("moderationLabels", item)

        q_kwargs = self.table.query.call_args.kwargs
        self.assertEqual(q_kwargs["IndexName"], "PublicFeedIndex")
        self.assertFalse(q_kwargs["ScanIndexForward"])

    def test_label_filter_preserves_total_public_count(self):
        res = self.mod.lambda_handler({"queryStringParameters": {"label": "bicy"}}, None)
        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])
        self.assertEqual(body["total"], 2)
        self.assertEqual([i["imageId"] for i in body["images"]], ["pub-2"])


if __name__ == "__main__":
    unittest.main()
