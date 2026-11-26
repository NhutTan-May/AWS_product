"""Unit tests for backend/publish_image/lambda_function.py."""
import json
import unittest

from tests.mock_aws import get_client_error_class, load_lambda

ENV = {
    "TABLE_NAME": "imageguard-images",
    "AWS_REGION": "us-east-1",
}


def make_event(
    sub="user-1",
    email="nhuttan@example.com",
    image_id="img-123",
    body='{"publish": true, "caption": "Laptop cu can ban"}',
):
    claims = {}
    if sub is not None:
        claims["sub"] = sub
    if email is not None:
        claims["email"] = email
    return {
        "requestContext": {"authorizer": {"jwt": {"claims": claims}}},
        "pathParameters": {"imageId": image_id} if image_id is not None else {},
        "body": body,
    }


class TestPublishImage(unittest.TestCase):
    def setUp(self):
        self.mod, self.mocks = load_lambda("backend/publish_image/lambda_function.py", ENV)
        self.table = self.mocks["table"]

    def test_missing_jwt_sub_returns_401(self):
        res = self.mod.lambda_handler(make_event(sub=None), None)
        self.assertEqual(res["statusCode"], 401)
        self.table.update_item.assert_not_called()

    def test_invalid_image_id_or_body_returns_400(self):
        self.assertEqual(self.mod.lambda_handler(make_event(image_id="../bad"), None)["statusCode"], 400)
        self.assertEqual(self.mod.lambda_handler(make_event(body="{bad-json"), None)["statusCode"], 400)
        self.assertEqual(self.mod.lambda_handler(make_event(body='{"publish": "yes"}'), None)["statusCode"], 400)
        long_cap = json.dumps({"publish": True, "caption": "a" * 121})
        self.assertEqual(self.mod.lambda_handler(make_event(body=long_cap), None)["statusCode"], 400)
        self.table.update_item.assert_not_called()

    def test_publish_approved_image_sets_public_feed_attributes_and_masks_author(self):
        res = self.mod.lambda_handler(make_event(), None)
        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])
        self.assertTrue(body["isPublic"])
        self.assertEqual(body["authorLabel"], "nh***")
        self.assertEqual(body["caption"], "Laptop cu can ban")
        self.assertTrue(body["publishedAt"])

        kwargs = self.table.update_item.call_args.kwargs
        self.assertEqual(kwargs["Key"], {"userId": "user-1", "imageId": "img-123"})
        self.assertEqual(kwargs["ConditionExpression"], "attribute_exists(#uid) AND #st = :approved")
        self.assertEqual(kwargs["ExpressionAttributeValues"][":pub"], "PUBLIC")

    def test_publish_rejected_or_pending_returns_409(self):
        ClientError = get_client_error_class()
        self.table.update_item.side_effect = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException", "Message": "Condition failed"}},
            "UpdateItem",
        )
        res = self.mod.lambda_handler(make_event(), None)
        self.assertEqual(res["statusCode"], 409)

    def test_unpublish_removes_sparse_gsi_attributes(self):
        res = self.mod.lambda_handler(make_event(body='{"publish": false}'), None)
        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])
        self.assertFalse(body["isPublic"])
        self.assertIsNone(body["publishedAt"])

        kwargs = self.table.update_item.call_args.kwargs
        self.assertIn("REMOVE #fs, #pat", kwargs["UpdateExpression"])
        self.assertEqual(kwargs["ConditionExpression"], "attribute_exists(#uid)")

    def test_unpublish_missing_item_returns_404(self):
        ClientError = get_client_error_class()
        self.table.update_item.side_effect = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException", "Message": "Not found"}},
            "UpdateItem",
        )
        res = self.mod.lambda_handler(make_event(body='{"publish": false}'), None)
        self.assertEqual(res["statusCode"], 404)


if __name__ == "__main__":
    unittest.main()
