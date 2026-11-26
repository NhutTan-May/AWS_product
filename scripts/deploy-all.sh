#!/usr/bin/env bash
# ImageGuard - Deploy toan bo he thong tu dau toi cuoi (Step 1-4)
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo ">>> [1/3] Foundation & process-image Lambda..."
bash "$SCRIPT_DIR/step1-2-foundation.sh"

echo ">>> [2/3] API Lambdas, S3 Web, CloudFront, Cognito, API Gateway..."
bash "$SCRIPT_DIR/step3-api-web.sh"

echo ">>> [3/3] CloudWatch Alarms & Dashboard..."
bash "$SCRIPT_DIR/step4-monitoring.sh"

echo ">>> HOAN TAT TRIEN KHAI IMAGEGUARD!"
