// Dien gia tri that sau khi trien khai AWS SAM hoac scripts/step3-api-web.sh.
// File nay chi chua thong tin CONG KHAI (app client SPA khong co client secret).
window.IMAGEGUARD_CONFIG = {
  cognitoDomain: "https://<COGNITO_DOMAIN_PREFIX>.auth.us-east-1.amazoncognito.com",
  clientId: "<APP_CLIENT_ID>",
  redirectUri: "https://<CLOUDFRONT_DOMAIN>/",
  apiUrl: "https://<API_ID>.execute-api.us-east-1.amazonaws.com",
};
