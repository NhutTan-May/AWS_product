"""
ImageGuard - Lambda `imageguard-get-images`
Route  : GET /images[?label=...&status=...]  (API Gateway HTTP API + JWT Authorizer Cognito)
Tra ve : danh sach anh CUA CHINH user dang dang nhap (moi nhat truoc) + thong ke summary.

Bao mat:
- Query theo userId = claim `sub` cua JWT -> user A khong the doc anh cua user B.
- Chi anh APPROVED moi duoc cap presigned GET URL (5 phut) de hien thi;
  anh REJECTED / PENDING khong bao gio tra link anh.

Environment variables:
  BUCKET_NAME          imageguard-images-<ACCOUNT_ID>
  TABLE_NAME           imageguard-images
  URL_EXPIRES_SECONDS  300
  MAX_ITEMS            50
"""
import json
import logging
import os
from decimal import Decimal

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

BUCKET_NAME = os.environ["BUCKET_NAME"]
TABLE_NAME = os.environ["TABLE_NAME"]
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

VALID_STATUSES = {"APPROVED", "REJECTED", "PENDING"}


def lambda_handler(event, context):
    """Handle GET /images with optional label substring and status filtering."""
    user_id = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
        .get("sub")
    )
    if not user_id:
        return response(401, {"message": "Unauthorized"})

    items, kwargs = [], {"KeyConditionExpression": Key("userId").eq(user_id)}
    while True:
        page = table.query(**kwargs)
        items.extend(page.get("Items", []))
        if "LastEvaluatedKey" not in page or len(items) >= 1000:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    items.sort(key=lambda i: i.get("createdAt", ""), reverse=True)

    summary = build_summary(items)

    params = event.get("queryStringParameters") or {}
    label_filter = (params.get("label") or "").strip().lower()
    status_filter = (params.get("status") or "").strip().upper()
    if status_filter and status_filter not in VALID_STATUSES:
        return response(400, {"message": "status phai la APPROVED, REJECTED hoac PENDING"})

    filtered = [
        item
        for item in items
        if matches_filters(item, label_filter=label_filter, status_filter=status_filter)
    ]

    result = [to_public(user_id, item) for item in filtered[:MAX_ITEMS]]

    logger.info(
        json.dumps(
            {
                "msg": "images_listed",
                "userId": user_id,
                "count": len(result),
                "total": summary["total"],
                "labelFilter": label_filter or None,
                "statusFilter": status_filter or None,
            }
        )
    )
    return response(200, {"images": result, "summary": summary})


def build_summary(items):
    """Count total, approved, rejected, pending, and published images for the user."""
    counts = {
        "total": len(items),
        "approved": 0,
        "rejected": 0,
        "pending": 0,
        "published": 0,
    }
    for item in items:
        status = item.get("status", "PENDING")
        if status == "APPROVED":
            counts["approved"] += 1
            if item.get("isPublic") is True:
                counts["published"] += 1
        elif status == "REJECTED":
            counts["rejected"] += 1
        else:
            counts["pending"] += 1
    return counts


def matches_filters(item, label_filter="", status_filter=""):
    """Check whether an image item satisfies optional label and status filters."""
    if status_filter and item.get("status", "PENDING").upper() != status_filter:
        return False
    if label_filter:
        label_names = [
            str(lbl.get("name", "")).lower() for lbl in item.get("labels", [])
        ]
        if not any(label_filter in name for name in label_names):
            return False
    return True


def to_public(user_id, item):
    """Chi tra cac truong can thiet cho giao dien; chi ky GET URL voi anh APPROVED."""
    status = item.get("status", "PENDING")
    s3_key = item.get("s3Key") or f"uploads/{user_id}/{item['imageId']}.jpg"
    out = {
        "imageId": item["imageId"],
        "status": status,
        "createdAt": item.get("createdAt"),
        "processedAt": item.get("processedAt"),
        "reason": item.get("reason"),
        "isPublic": bool(item.get("isPublic", False)),
        "publishedAt": item.get("publishedAt"),
        "caption": item.get("caption") or "",
        "labels": [l.get("name") for l in item.get("labels", []) if l.get("name")],
        "blockedCategories": item.get("blockedCategories", []),
        "imageUrl": None,
    }
    if status == "APPROVED":
        out["imageUrl"] = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": BUCKET_NAME, "Key": s3_key},
            ExpiresIn=URL_EXPIRES_SECONDS,
        )
    return out


def decimal_default(obj):
    """Serialize DynamoDB Decimal values to JSON float."""
    if isinstance(obj, Decimal):
        return float(obj)
    raise TypeError


def response(status, body):
    """Build standard JSON HTTP response for API Gateway HTTP API."""
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, ensure_ascii=False, default=decimal_default),
    }
