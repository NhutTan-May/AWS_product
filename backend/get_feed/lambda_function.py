"""
ImageGuard - Lambda `imageguard-get-feed`
Route  : GET /feed[?label=...]  (Public read-only, khong can JWT)
Tra ve : danh sach anh da duoc nguoi dung xuat ban cong khai (moi nhat truoc).

Bao mat:
- Query theo sparse GSI `PublicFeedIndex` (feedScope = "PUBLIC", ScanIndexForward=False),
  khong bao gio dung DynamoDB Scan.
- Defense-in-depth: chi tra anh co `status == "APPROVED"`.
- Tuyet doi khong tra `userId`, `s3Key`, `moderationLabels`.

Environment variables:
  BUCKET_NAME          imageguard-images-<ACCOUNT_ID>
  TABLE_NAME           imageguard-images
  INDEX_NAME           PublicFeedIndex
  URL_EXPIRES_SECONDS  300
  MAX_ITEMS            50
"""
import json
import logging
import os

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

BUCKET_NAME = os.environ["BUCKET_NAME"]
TABLE_NAME = os.environ["TABLE_NAME"]
INDEX_NAME = os.environ.get("INDEX_NAME", "PublicFeedIndex")
URL_EXPIRES_SECONDS = int(os.environ.get("URL_EXPIRES_SECONDS", "300"))
MAX_ITEMS = int(os.environ.get("MAX_ITEMS", "50"))
REGION = os.environ.get("AWS_REGION", "us-east-1")

s3 = boto3.client(
    "s3",
    region_name=REGION,
    endpoint_url=f"https://s3.{REGION}.amazonaws.com",
    config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
)
table = boto3.resource("dynamodb", region_name=REGION).Table(TABLE_NAME)


def lambda_handler(event, context):
    """Handle GET /feed to list publicly published APPROVED images."""
    items = []
    kwargs = {
        "IndexName": INDEX_NAME,
        "KeyConditionExpression": Key("feedScope").eq("PUBLIC"),
        "ScanIndexForward": False,
        "Limit": 100,
    }
    while True:
        page = table.query(**kwargs)
        items.extend(page.get("Items", []))
        if "LastEvaluatedKey" not in page or len(items) >= 200:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    # Defense-in-depth: chi anh APPROVED moi duoc phep hien thi cong khai
    approved_items = [i for i in items if i.get("status") == "APPROVED"]
    total = len(approved_items)

    params = event.get("queryStringParameters") or {}
    label_filter = (params.get("label") or "").strip().lower()
    if label_filter:
        filtered = [i for i in approved_items if matches_label(i, label_filter)]
    else:
        filtered = approved_items

    result = [to_public_feed_item(i) for i in filtered[:MAX_ITEMS]]

    logger.info(
        json.dumps(
            {
                "msg": "public_feed_listed",
                "count": len(result),
                "total": total,
                "labelFilter": label_filter or None,
            }
        )
    )
    return response(200, {"images": result, "total": total})


def matches_label(item, label_filter):
    """Match case-insensitive substring against item's Rekognition labels."""
    label_names = [str(lbl.get("name", "")).lower() for lbl in item.get("labels", [])]
    return any(label_filter in name for name in label_names)


def to_public_feed_item(item):
    """Project only public-safe fields and sign short-lived presigned GET URL."""
    s3_key = item.get("s3Key") or f"uploads/{item['userId']}/{item['imageId']}.jpg"
    return {
        "imageId": item["imageId"],
        "publishedAt": item.get("publishedAt") or item.get("createdAt"),
        "authorLabel": item.get("authorLabel") or "Thanh vien",
        "caption": item.get("caption") or "",
        "labels": [l.get("name") for l in item.get("labels", []) if l.get("name")],
        "imageUrl": s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": BUCKET_NAME, "Key": s3_key},
            ExpiresIn=URL_EXPIRES_SECONDS,
        ),
    }


def response(status, body):
    """Build standard JSON HTTP response."""
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, ensure_ascii=False),
    }
