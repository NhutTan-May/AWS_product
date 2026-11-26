"""
ImageGuard - Lambda `imageguard-publish-image`
Route  : POST /images/{imageId}/publish  (API Gateway HTTP API + JWT Authorizer Cognito)
Body   : {"publish": true | false, "caption": "optional <= 120 chars"}
Tra ve : {"imageId", "isPublic", "publishedAt", "caption", "authorLabel"}

Bao mat:
- userId LUON lay tu claim `sub` cua JWT, KHONG nhan tu body.
- Database-enforced Publish Gate: khi publish=true, DynamoDB ConditionExpression
  bat buoc item ton tai va `status = APPROVED` -> anh PENDING/REJECTED bi chan 409.
- Khi publish=false, xoa `feedScope` va `publishedAt` khoi item de tu dong roi khoi
  sparse GSI `PublicFeedIndex`.

Environment variables:
  TABLE_NAME  imageguard-images
"""
import base64
import json
import logging
import os
import re
from datetime import datetime, timezone

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

TABLE_NAME = os.environ["TABLE_NAME"]
REGION = os.environ.get("AWS_REGION", "us-east-1")
table = boto3.resource("dynamodb", region_name=REGION).Table(TABLE_NAME)

IMAGE_ID_PATTERN = re.compile(r"^[A-Za-z0-9-]{1,64}$")
MAX_CAPTION_LEN = 120


def lambda_handler(event, context):
    """Handle POST /images/{imageId}/publish to publish or unpublish an APPROVED image."""
    claims = get_claims(event)
    user_id = claims.get("sub")
    if not user_id:
        return response(401, {"message": "Unauthorized"})

    image_id = (event.get("pathParameters") or {}).get("imageId") or ""
    if not IMAGE_ID_PATTERN.match(image_id):
        return response(400, {"message": "imageId khong hop le"})

    body = parse_body(event)
    if body is None:
        return response(400, {"message": "Body phai la JSON hop le"})

    publish = body.get("publish")
    if not isinstance(publish, bool):
        return response(400, {"message": "Truong 'publish' phai la boolean"})

    raw_caption = body.get("caption", "")
    if raw_caption is None:
        raw_caption = ""
    if not isinstance(raw_caption, str):
        return response(400, {"message": "Truong 'caption' phai la chuoi"})
    caption = raw_caption.strip()
    if len(caption) > MAX_CAPTION_LEN:
        return response(400, {"message": f"Chu thich toi da {MAX_CAPTION_LEN} ky tu"})

    if publish:
        now = datetime.now(timezone.utc).isoformat()
        author_label = mask_author(claims)
        try:
            table.update_item(
                Key={"userId": user_id, "imageId": image_id},
                UpdateExpression=(
                    "SET #ip = :true, #fs = :pub, #pat = :pat, #al = :al, #cp = :cp"
                ),
                ConditionExpression="attribute_exists(#uid) AND #st = :approved",
                ExpressionAttributeNames={
                    "#uid": "userId",
                    "#st": "status",
                    "#ip": "isPublic",
                    "#fs": "feedScope",
                    "#pat": "publishedAt",
                    "#al": "authorLabel",
                    "#cp": "caption",
                },
                ExpressionAttributeValues={
                    ":true": True,
                    ":pub": "PUBLIC",
                    ":pat": now,
                    ":al": author_label,
                    ":cp": caption,
                    ":approved": "APPROVED",
                },
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return response(
                    409,
                    {"message": "Chi anh da duyet (APPROVED) cua ban moi co the xuat ban."},
                )
            logger.exception("publish_update_failed")
            return response(500, {"message": "Khong cap nhat duoc trang thai xuat ban"})

        logger.info(
            json.dumps({"msg": "image_published", "userId": user_id, "imageId": image_id})
        )
        return response(
            200,
            {
                "imageId": image_id,
                "isPublic": True,
                "publishedAt": now,
                "caption": caption,
                "authorLabel": author_label,
            },
        )

    try:
        table.update_item(
            Key={"userId": user_id, "imageId": image_id},
            UpdateExpression="SET #ip = :false REMOVE #fs, #pat",
            ConditionExpression="attribute_exists(#uid)",
            ExpressionAttributeNames={
                "#uid": "userId",
                "#ip": "isPublic",
                "#fs": "feedScope",
                "#pat": "publishedAt",
            },
            ExpressionAttributeValues={":false": False},
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return response(404, {"message": "Khong tim thay anh"})
        logger.exception("unpublish_update_failed")
        return response(500, {"message": "Khong thu hoi duoc anh"})

    logger.info(
        json.dumps({"msg": "image_unpublished", "userId": user_id, "imageId": image_id})
    )
    return response(
        200,
        {
            "imageId": image_id,
            "isPublic": False,
            "publishedAt": None,
            "caption": "",
            "authorLabel": "",
        },
    )


def mask_author(claims):
    """Create a public-safe display handle without exposing full email or sub."""
    raw = claims.get("email") or claims.get("cognito:username") or ""
    local = raw.split("@", 1)[0].strip()
    if not local:
        return "Thanh vien"
    if len(local) <= 2:
        return f"{local[0]}***"
    return f"{local[:2]}***"


def get_claims(event):
    """Extract JWT claims from API Gateway HTTP API event."""
    return (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )


def parse_body(event):
    """Decode and parse JSON request body safely."""
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        try:
            raw = base64.b64decode(raw).decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            return None
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else None
    except (ValueError, UnicodeDecodeError):
        return None


def response(status, body):
    """Build standard JSON HTTP response."""
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, ensure_ascii=False),
    }
