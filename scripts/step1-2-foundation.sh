#!/usr/bin/env bash
# ImageGuard - Step 1 & 2: Foundation (S3, DynamoDB, SNS, SQS DLQ, IAM Role, Lambda process-image + S3 Trigger)
set -euo pipefail
export AWS_REGION="${AWS_REGION:-us-east-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""

ACC=$(aws sts get-caller-identity --query Account --output text)
IMG_BUCKET="imageguard-images-$ACC"
TABLE="imageguard-images"
TOPIC_NAME="imageguard-alerts"
DLQ_NAME="imageguard-process-dlq"
ROLE_NAME="imageguard-process-image-role"
FN_NAME="imageguard-process-image"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
log() { echo -e "\n=== $* ==="; }

# ---------- 1.1 S3 Bucket anh ----------
log "1.1 S3 Bucket $IMG_BUCKET"
if [ "$AWS_REGION" = "us-east-1" ]; then
  aws s3api create-bucket --bucket "$IMG_BUCKET" >/dev/null 2>&1 || echo "bucket $IMG_BUCKET da ton tai"
else
  aws s3api create-bucket --bucket "$IMG_BUCKET" --create-bucket-configuration "LocationConstraint=$AWS_REGION" >/dev/null 2>&1 || echo "bucket $IMG_BUCKET da ton tai"
fi
aws s3api put-public-access-block --bucket "$IMG_BUCKET" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-ownership-controls --bucket "$IMG_BUCKET" --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'
aws s3api put-bucket-encryption --bucket "$IMG_BUCKET" --server-side-encryption-configuration \
  '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-bucket-lifecycle-configuration --bucket "$IMG_BUCKET" --lifecycle-configuration \
  '{"Rules":[{"ID":"delete-uploads-30d","Filter":{"Prefix":"uploads/"},"Status":"Enabled","Expiration":{"Days":30}}]}'
cat > /tmp/img-policy.json <<EOF
{"Version":"2012-10-17","Statement":[{"Sid":"DenyInsecureTransport","Effect":"Deny","Principal":"*","Action":"s3:*",
 "Resource":["arn:aws:s3:::$IMG_BUCKET","arn:aws:s3:::$IMG_BUCKET/*"],
 "Condition":{"Bool":{"aws:SecureTransport":"false"}}}]}
EOF
aws s3api put-bucket-policy --bucket "$IMG_BUCKET" --policy file:///tmp/img-policy.json

# ---------- 1.2 DynamoDB Table ----------
log "1.2 DynamoDB Table $TABLE"
if ! aws dynamodb describe-table --table-name "$TABLE" >/dev/null 2>&1; then
  aws dynamodb create-table --table-name "$TABLE" \
    --attribute-definitions \
      AttributeName=userId,AttributeType=S \
      AttributeName=imageId,AttributeType=S \
      AttributeName=feedScope,AttributeType=S \
      AttributeName=publishedAt,AttributeType=S \
    --key-schema AttributeName=userId,KeyType=HASH AttributeName=imageId,KeyType=RANGE \
    --global-secondary-indexes '[{"IndexName":"PublicFeedIndex","KeySchema":[{"AttributeName":"feedScope","KeyType":"HASH"},{"AttributeName":"publishedAt","KeyType":"RANGE"}],"Projection":{"ProjectionType":"ALL"}}]' \
    --billing-mode PAY_PER_REQUEST >/dev/null
  aws dynamodb wait table-exists --table-name "$TABLE"
elif ! aws dynamodb describe-table --table-name "$TABLE" --query "Table.GlobalSecondaryIndexes[?IndexName=='PublicFeedIndex'].IndexName" --output text | grep -q "PublicFeedIndex"; then
  aws dynamodb update-table --table-name "$TABLE" \
    --attribute-definitions AttributeName=feedScope,AttributeType=S AttributeName=publishedAt,AttributeType=S \
    --global-secondary-index-updates '[{"Create":{"IndexName":"PublicFeedIndex","KeySchema":[{"AttributeName":"feedScope","KeyType":"HASH"},{"AttributeName":"publishedAt","KeyType":"RANGE"}],"Projection":{"ProjectionType":"ALL"}}}]' >/dev/null
  echo "Dang tao GSI PublicFeedIndex tren bang $TABLE..."
fi
echo "OK $TABLE"

# ---------- 1.3 SNS Topic & SQS DLQ ----------
log "1.3 SNS Topic & SQS DLQ"
TOPIC_ARN=$(aws sns create-topic --name "$TOPIC_NAME" --query TopicArn --output text)
if [ -n "${ADMIN_EMAIL:-}" ]; then
  aws sns subscribe --topic-arn "$TOPIC_ARN" --protocol email --notification-endpoint "$ADMIN_EMAIL" >/dev/null
  echo "Da gui email xac nhan toi $ADMIN_EMAIL (hay bam Confirm subscription)."
fi
DLQ_URL=$(aws sqs create-queue --queue-name "$DLQ_NAME" --attributes MessageRetentionPeriod=1209600,SqsManagedSseEnabled=true --query QueueUrl --output text)
DLQ_ARN=$(aws sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names QueueArn --query Attributes.QueueArn --output text)
echo "Topic: $TOPIC_ARN | DLQ: $DLQ_ARN"

# ---------- 1.4 IAM Role cho process-image ----------
log "1.4 IAM Role $ROLE_NAME"
cat > /tmp/trust.json <<'EOF'
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}
EOF
aws iam create-role --role-name "$ROLE_NAME" --assume-role-policy-document file:///tmp/trust.json >/dev/null 2>&1 || echo "role $ROLE_NAME da ton tai"
cat > /tmp/process-policy.json <<EOF
{"Version":"2012-10-17","Statement":[
 {"Sid":"ReadUploadedImages","Effect":"Allow","Action":"s3:GetObject","Resource":"arn:aws:s3:::$IMG_BUCKET/uploads/*"},
 {"Sid":"AnalyzeImagesWithRekognition","Effect":"Allow","Action":["rekognition:DetectModerationLabels","rekognition:DetectLabels"],"Resource":"*"},
 {"Sid":"UpdateImageResults","Effect":"Allow","Action":"dynamodb:UpdateItem","Resource":"arn:aws:dynamodb:$AWS_REGION:$ACC:table/$TABLE"},
 {"Sid":"SendModerationAlerts","Effect":"Allow","Action":"sns:Publish","Resource":"$TOPIC_ARN"},
 {"Sid":"SendFailedEventsToDLQ","Effect":"Allow","Action":"sqs:SendMessage","Resource":"$DLQ_ARN"},
 {"Sid":"WriteOwnLogsOnly","Effect":"Allow","Action":["logs:CreateLogGroup","logs:CreateLogStream","logs:PutLogEvents"],
  "Resource":["arn:aws:logs:$AWS_REGION:$ACC:log-group:/aws/lambda/$FN_NAME","arn:aws:logs:$AWS_REGION:$ACC:log-group:/aws/lambda/$FN_NAME:*"]}
]}
EOF
aws iam put-role-policy --role-name "$ROLE_NAME" --policy-name imageguard-process-image-policy --policy-document file:///tmp/process-policy.json
echo "Doi 15s cho IAM Role san sang"; sleep 15

# ---------- 2. Lambda process-image + Retry + DLQ + S3 Trigger ----------
log "2. Lambda $FN_NAME"
ZIP="/tmp/process-image.zip"
(cd "$ROOT_DIR/backend/process_image" && rm -f "$ZIP" && zip -q "$ZIP" lambda_function.py)
aws logs create-log-group --log-group-name "/aws/lambda/$FN_NAME" 2>/dev/null || true
aws logs put-retention-policy --log-group-name "/aws/lambda/$FN_NAME" --retention-in-days 14

ENV_VARS="TABLE_NAME=$TABLE,BUCKET_NAME=$IMG_BUCKET,TOPIC_ARN=$TOPIC_ARN,BLOCKED_CATEGORIES={Explicit,Violence,Visually Disturbing,Drugs & Tobacco,Hate Symbols},MIN_MODERATION_CONFIDENCE=60,MAX_LABELS=10,MIN_LABEL_CONFIDENCE=80"
# Tranh dau phay trong BLOCKED_CATEGORIES bang JSON env file
cat > /tmp/process-env.json <<EOF
{"Variables":{
  "TABLE_NAME":"$TABLE",
  "BUCKET_NAME":"$IMG_BUCKET",
  "TOPIC_ARN":"$TOPIC_ARN",
  "BLOCKED_CATEGORIES":"Explicit,Violence,Visually Disturbing,Drugs & Tobacco,Hate Symbols",
  "MIN_MODERATION_CONFIDENCE":"60",
  "MAX_LABELS":"10",
  "MIN_LABEL_CONFIDENCE":"80"
}}
EOF

if aws lambda get-function --function-name "$FN_NAME" >/dev/null 2>&1; then
  aws lambda update-function-code --function-name "$FN_NAME" --zip-file "fileb://$ZIP" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$FN_NAME"
  aws lambda update-function-configuration --function-name "$FN_NAME" --memory-size 256 --timeout 30 --environment file:///tmp/process-env.json >/dev/null
else
  aws lambda create-function --function-name "$FN_NAME" --runtime python3.12 --architectures arm64 \
    --handler lambda_function.lambda_handler --role "arn:aws:iam::$ACC:role/$ROLE_NAME" \
    --zip-file "fileb://$ZIP" --memory-size 256 --timeout 30 \
    --environment file:///tmp/process-env.json >/dev/null
fi
aws lambda wait function-active-v2 --function-name "$FN_NAME"

aws lambda put-function-event-invoke-config --function-name "$FN_NAME" \
  --maximum-event-age-in-seconds 3600 --maximum-retry-attempts 2 \
  --destination-config "{\"OnFailure\":{\"Destination\":\"$DLQ_ARN\"}}" >/dev/null

aws lambda add-permission --function-name "$FN_NAME" --statement-id s3-trigger \
  --action lambda:InvokeFunction --principal s3.amazonaws.com \
  --source-arn "arn:aws:s3:::$IMG_BUCKET" --source-account "$ACC" >/dev/null 2>&1 || true

FN_ARN=$(aws lambda get-function --function-name "$FN_NAME" --query Configuration.FunctionArn --output text)
cat > /tmp/s3-notif.json <<EOF
{"LambdaFunctionConfigurations":[{
  "Id":"imageguard-uploads",
  "LambdaFunctionArn":"$FN_ARN",
  "Events":["s3:ObjectCreated:*"],
  "Filter":{"Key":{"FilterRules":[{"Name":"prefix","Value":"uploads/"}]}}
}]}
EOF
aws s3api put-bucket-notification-configuration --bucket "$IMG_BUCKET" --notification-configuration file:///tmp/s3-notif.json

log "XONG STEP 1 & 2"
