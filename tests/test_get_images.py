"""Unit tests for backend/get_images/lambda_function.py."""
import json
import unittest
from decimal import Decimal

from tests.mock_aws import load_lambda

ENV = {
    "BUCKET_NAME": "imageguard-images-123456789012",
    "TABLE_NAME": "imageguard-images",
    "URL_EXPIRES_SECONDS": "300",
    "MAX_ITEMS": "50",
    "AWS_REGION": "us-east-1",
}


def make_event(sub="user-1", query=None):
    event = {"requestContext": {"authorizer": {"jwt": {"claims": {}}}}}
    if sub is not None:
        event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"] = sub
    if query is not None:
        event["queryStringParameters"] = query
    return event


class TestGetImages(unittest.TestCase):
    def setUp(self):
        self.mod, self.mocks = load_lambda("backend/get_images/lambda_function.py", ENV)
        self.s3 = self.mocks["clients"]["s3"]
        self.table = self.mocks["table"]
        self.s3.generate_presigned_url.side_effect = (
            lambda op, Params, ExpiresIn: f"https://signed.example/{Params['Key']}"
        )

        self.sample_items = [
            {
                "userId": "user-1",
                "imageId": "img-old",
                "s3Key": "uploads/user-1/img-old.png",
                "status": "APPROVED",
                "isPublic": True,
                "publishedAt": "2026-11-20T08:05:00+00:00",
                "createdAt": "2026-11-20T08:00:00+00:00",
                "labels": [{"name": "Laptop", "confidence": Decimal("98.5")}],
                "blockedCategories": [],
            },
            {
                "userId": "user-1",
                "imageId": "img-bad",
                "s3Key": "uploads/user-1/img-bad.jpg",
                "status": "REJECTED",
                "createdAt": "2026-11-20T09:00:00+00:00",
                "labels": [],
                "blockedCategories": ["Violence"],
            },
            {
                "userId": "user-1",
                "imageId": "img-new",
                "status": "APPROVED",  # tests legacy fallback key without s3Key
                "createdAt": "2026-11-20T10:00:00+00:00",
                "labels": [{"name": "Beer", "confidence": Decimal("95.0")}, {"name": "Bottle", "confidence": Decimal("92.0")}],
                "blockedCategories": [],
            },
        ]
        self.table.query.return_value = {"Items": self.sample_items}

    def test_missing_jwt_sub_returns_401(self):
        res = self.mod.lambda_handler(make_event(sub=None), None)
        self.assertEqual(res["statusCode"], 401)
        self.table.query.assert_not_called()

    def test_lists_newest_first_and_only_signs_approved_urls(self):
        res = self.mod.lambda_handler(make_event(sub="user-1"), None)
        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])

        self.assertEqual(
            body["summary"],
            {"total": 3, "approved": 2, "rejected": 1, "pending": 0, "published": 1},
        )
        images = body["images"]
        self.assertEqual([i["imageId"] for i in images], ["img-new", "img-bad", "img-old"])

        # Legacy fallback key (.jpg) for img-new, stored s3Key (.png) for img-old, None for REJECTED
        self.assertEqual(images[0]["imageUrl"], "https://signed.example/uploads/user-1/img-new.jpg")
        self.assertFalse(images[0]["isPublic"])
        self.assertIsNone(images[1]["imageUrl"])
        self.assertEqual(images[2]["imageUrl"], "https://signed.example/uploads/user-1/img-old.png")
        self.assertTrue(images[2]["isPublic"])
        self.assertEqual(images[2]["publishedAt"], "2026-11-20T08:05:00+00:00")

    def test_label_filter_is_case_insensitive_and_preserves_summary(self):
        res = self.mod.lambda_handler(make_event(query={"label": "lap"}), None)
        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])
        self.assertEqual([i["imageId"] for i in body["images"]], ["img-old"])
        self.assertEqual(body["summary"]["total"], 3)

    def test_status_filter_works_and_invalid_status_returns_400(self):
        res = self.mod.lambda_handler(make_event(query={"status": "rejected"}), None)
        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])
        self.assertEqual([i["imageId"] for i in body["images"]], ["img-bad"])

        bad = self.mod.lambda_handler(make_event(query={"status": "UNKNOWN"}), None)
        self.assertEqual(bad["statusCode"], 400)


if __name__ == "__main__":
    unittest.main()
