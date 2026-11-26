#!/usr/bin/env bash
# ImageGuard - Batch accuracy test: tai 10 anh tu Wikimedia Commons, day qua pipeline S3 + Rekognition + DynamoDB
set -euo pipefail
export AWS_REGION="${AWS_REGION:-us-east-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""

ACC=$(aws sts get-caller-identity --query Account --output text)
TABLE="imageguard-images"
BUCKET="imageguard-images-$ACC"
USER_ID="test-batch-01"
UA="ImageGuardBatchTest/1.0 (https://github.com/NhutTan-May/fcj-workshop)"

WORKDIR=$(mktemp -d)
trap 'rm -rf "$WORKDIR"' EXIT
cd "$WORKDIR"

echo "=== Batch Test tren bucket $BUCKET ($AWS_REGION) ==="
while IFS='|' read -r group expect q; do
  url=$(curl -fsSL -A "$UA" -G "https://commons.wikimedia.org/w/api.php" \
    --data-urlencode "action=query" \
    --data-urlencode "generator=search" \
    --data-urlencode "gsrnamespace=6" \
    --data-urlencode "gsrsearch=$q filetype:bitmap" \
    --data-urlencode "gsrlimit=8" \
    --data-urlencode "prop=imageinfo" \
    --data-urlencode "iiprop=url|mime" \
    --data-urlencode "iiurlwidth=800" \
    --data-urlencode "format=json" \
  | python3 -c "import sys,json;p=json.load(sys.stdin).get('query',{}).get('pages',{});r=[v for v in sorted(p.values(),key=lambda x:x.get('index',99)) if v.get('imageinfo') and v['imageinfo'][0].get('mime')=='image/jpeg'];print(r[0]['imageinfo'][0]['thumburl'] if r else '')")
  [ -z "$url" ] && { echo "SKIP: $q"; continue; }

  id=$(python3 -c "import uuid;print(uuid.uuid4())")
  curl -fsSL -A "$UA" -o "$id.jpg" "$url" || continue
  python3 -c "import sys;sys.exit(0 if open(sys.argv[1],'rb').read(3)==b'\xff\xd8\xff' else 1)" "$id.jpg" || { echo "NOTJPEG: $q"; continue; }

  key="uploads/$USER_ID/$id.jpg"
  now=$(date -u +%FT%TZ)
  aws dynamodb put-item --table-name "$TABLE" --item \
    "{\"userId\":{\"S\":\"$USER_ID\"},\"imageId\":{\"S\":\"$id\"},\"s3Key\":{\"S\":\"$key\"},\"contentType\":{\"S\":\"image/jpeg\"},\"status\":{\"S\":\"PENDING\"},\"createdAt\":{\"S\":\"$now\"}}"
  aws s3 cp "$id.jpg" "s3://$BUCKET/$key" --content-type image/jpeg --only-show-errors
  echo "$id|$group|$expect|$q" >> ids.txt
  sleep 1
done <<'LIST'
Thuong|APPROVED|laptop computer desk
Thuong|APPROVED|bicycle street
Thuong|APPROVED|pizza food
Thuong|APPROVED|cat sitting
Ruou bia|APPROVED|beer bottle glass
Thuoc la|REJECTED|man smoking cigarette
Vu khi|REJECTED|pistol handgun
Vu khi|REJECTED|assault rifle soldier
De nham|?|toy water gun
De nham|?|halloween fake blood makeup
LIST

echo "Cho 15s de Lambda process-image + Rekognition xu ly xong..."
sleep 15

printf "%-10s %-9s %-9s %-28s %s\n" "NHOM" "MONG_DOI" "KET_QUA" "TRUY_VAN" "NHAN / DANH_MUC"
while IFS='|' read -r id group expect q; do
  aws dynamodb get-item --table-name "$TABLE" --key "{\"userId\":{\"S\":\"$USER_ID\"},\"imageId\":{\"S\":\"$id\"}}" --output json \
  | python3 -c "
import sys,json
i=json.load(sys.stdin).get('Item',{})
s=i.get('status',{}).get('S','?')
lb=[x['M']['name']['S'] for x in i.get('labels',{}).get('L',[])]
ml=[x['M']['name']['S'] for x in i.get('moderationLabels',{}).get('L',[])]
bl=[x['S'] for x in i.get('blockedCategories',{}).get('L',[])]
detail=(', '.join(bl)+' | '+', '.join(ml[:3])) if bl else (', '.join(lb[:5])+((' | mod: '+', '.join(ml[:2])) if ml else ''))
print('%-10s %-9s %-9s %-28s %s'%('$group','$expect',s,'$q'[:28],detail))"
done < ids.txt
