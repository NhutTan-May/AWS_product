#!/usr/bin/env bash
# ImageGuard - Clean-up toan bo tai nguyen AWS (Workshop 5.7)
set -euo pipefail
export AWS_REGION="${AWS_REGION:-us-east-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""

ACC=$(aws sts get-caller-identity --query Account --output text)
echo "Don dep tai nguyen ImageGuard tren account $ACC ($AWS_REGION)..."

# 0. CloudFront (phai Disable truoc khi Delete)
DIST_ID=$(aws cloudfront list-distributions --query "DistributionList.Items[?Comment=='imageguard-web'].Id | [0]" --output text || true)
if [ -n "$DIST_ID" ] && [ "$DIST_ID" != "None" ]; then
  ETAG=$(aws cloudfront get-distribution-config --id "$DIST_ID" --query ETag --output text)
  ENABLED=$(aws cloudfront get-distribution-config --id "$DIST_ID" --query DistributionConfig.Enabled --output text)
  if [ "$ENABLED" = "True" ] || [ "$ENABLED" = "true" ]; then
    aws cloudfront get-distribution-config --id "$DIST_ID" --query DistributionConfig > /tmp/cf-cfg.json
    python3 -c "import json; d=json.load(open('/tmp/cf-cfg.json')); d['Enabled']=False; json.dump(d, open('/tmp/cf-cfg-disabled.json','w'))"
    aws cloudfront update-distribution --id "$DIST_ID" --if-match "$ETAG" --distribution-config file:///tmp/cf-cfg-disabled.json >/dev/null
    echo "Dang cho CloudFront $DIST_ID chuyen sang Deployed (disabled)..."
    aws cloudfront wait distribution-deployed --id "$DIST_ID"
    ETAG=$(aws cloudfront get-distribution-config --id "$DIST_ID" --query ETag --output text)
  fi
  aws cloudfront delete-distribution --id "$DIST_ID" --if-match "$ETAG" || true
  echo "Da xoa CloudFront distribution $DIST_ID"
fi

OAC_ID=$(aws cloudfront list-origin-access-controls --query "OriginAccessControlList.Items[?Name=='imageguard-web-oac'].Id | [0]" --output text || true)
if [ -n "$OAC_ID" ] && [ "$OAC_ID" != "None" ]; then
  OAC_ETAG=$(aws cloudfront get-origin-access-control --id "$OAC_ID" --query ETag --output text)
  aws cloudfront delete-origin-access-control --id "$OAC_ID" --if-match "$OAC_ETAG" || true
fi

# 1. Monitoring
aws cloudwatch delete-dashboards --dashboard-names imageguard 2>/dev/null || true
ALARMS=$(aws cloudwatch describe-alarms --alarm-name-prefix imageguard --query 'MetricAlarms[].AlarmName' --output text || true)
if [ -n "$ALARMS" ]; then
  aws cloudwatch delete-alarms --alarm-names $ALARMS || true
fi

# 2. API Gateway + Cognito
API_ID=$(aws apigatewayv2 get-apis --query "Items[?Name=='imageguard-api'].ApiId | [0]" --output text || true)
if [ -n "$API_ID" ] && [ "$API_ID" != "None" ]; then
  aws apigatewayv2 delete-api --api-id "$API_ID" || true
fi
POOL_ID=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='imageguard-users'].Id | [0]" --output text || true)
if [ -n "$POOL_ID" ] && [ "$POOL_ID" != "None" ]; then
  aws cognito-idp delete-user-pool-domain --user-pool-id "$POOL_ID" --domain "imageguard-$ACC" 2>/dev/null || true
  aws cognito-idp delete-user-pool --user-pool-id "$POOL_ID" || true
fi

# 3. Lambda + Log Groups
for f in process-image presign-upload get-images publish-image get-feed; do
  aws lambda delete-function --function-name "imageguard-$f" 2>/dev/null || true
  aws logs delete-log-group --log-group-name "/aws/lambda/imageguard-$f" 2>/dev/null || true
done

# 4. S3 Buckets
aws s3 rb "s3://imageguard-images-$ACC" --force 2>/dev/null || true
aws s3 rb "s3://imageguard-web-$ACC" --force 2>/dev/null || true

# 5. DynamoDB, SNS, SQS
aws dynamodb delete-table --table-name imageguard-images 2>/dev/null || true
aws sns delete-topic --topic-arn "arn:aws:sns:$AWS_REGION:$ACC:imageguard-alerts" 2>/dev/null || true
aws sqs delete-queue --queue-url "https://sqs.$AWS_REGION.amazonaws.com/$ACC/imageguard-process-dlq" 2>/dev/null || true

# 6. IAM Roles
for r in process-image presign-upload get-images publish-image get-feed; do
  aws iam delete-role-policy --role-name "imageguard-$r-role" --policy-name "imageguard-$r-policy" 2>/dev/null || true
  aws iam delete-role --role-name "imageguard-$r-role" 2>/dev/null || true
done

echo "Hoan tat don dep tai nguyen ImageGuard!"
