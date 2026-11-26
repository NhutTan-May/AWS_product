// ImageGuard Workspace Console - Pure AWS Serverless (Cognito PKCE + Batch S3 Upload + Public Feed).
(() => {
  const cfg = window.IMAGEGUARD_CONFIG || {};
  const MAX_BYTES = 5 * 1024 * 1024;
  const MAX_FILES_PER_BATCH = 10;
  const UPLOAD_CONCURRENCY = 3;
  const ALLOWED_TYPES = new Set(["image/jpeg", "image/png"]);
  const VALID_STATUSES = new Set(["", "APPROVED", "REJECTED", "PENDING"]);
  const VALID_VIEWS = new Set([
    "overview",
    "upload",
    "pipeline",
    "vault",
    "feed",
    "policy",
    "activity",
    "settings",
  ]);

  const I18N = {
    vi: {
      skip_to_main: "Chuyển đến nội dung chính",
      preview_btn: "Xem trước Workspace",
      signup_btn: "Đăng ký",
      login_btn: "Đăng nhập",
      hero_pill: "Hệ thống kiểm duyệt AI đang hoạt động",
      hero_title: "Kiểm duyệt nội dung và xuất bản ảnh an toàn",
      hero_lead:
        "Tải nhiều ảnh lên cùng lúc, hệ thống AI tự động lọc bỏ hình ảnh vi phạm trong vài giây, gắn thẻ phân loại thông minh và chỉ cho phép chia sẻ công khai những bức ảnh đạt chuẩn.",
      hero_signup: "Đăng ký miễn phí",
      step1_title: "Tải ảnh lên nhanh chóng",
      step1_desc: "Chọn hoặc kéo thả cùng lúc tới 10 ảnh JPG, PNG và theo dõi tiến độ từng ảnh ngay trên màn hình.",
      step2_title: "AI tự động kiểm duyệt & gắn thẻ",
      step2_desc: "Tự động chặn ảnh nhạy cảm, bạo lực, vũ khí hoặc chất cấm; đồng thời gắn nhãn mô tả để bạn tìm lại dễ dàng.",
      step3_title: "Xuất bản lên bảng tin công khai",
      step3_desc: "Chỉ những ảnh đạt chuẩn mới được mở nút xuất bản công khai, và bạn có thể thu hồi bất cứ lúc nào.",
      guest_feed_title: "Bảng tin công khai đã kiểm duyệt",
      refresh: "Làm mới",
      grp_overview: "Tổng quan",
      grp_moderation: "Kiểm duyệt",
      grp_publishing: "Cộng đồng & Quy tắc",
      grp_workspace: "Không gian làm việc",
      nav_overview: "Tổng quan",
      nav_upload: "Tải ảnh lên",
      nav_pipeline: "Luồng xử lý",
      nav_vault: "Kho ảnh của tôi",
      nav_feed: "Bảng tin công khai",
      nav_policy: "Bộ quy tắc AI",
      nav_activity: "Hoạt động",
      nav_settings: "Cài đặt",
      user_role: "Thành viên ImageGuard",
      cta_new_upload: "+ Tải ảnh mới",
      ov_title: "Tổng quan kiểm duyệt",
      ov_sub: "Toàn cảnh kho ảnh cá nhân, tỷ lệ duyệt AI và xu hướng nhãn được gắn tự động.",
      kpi_total: "Tổng số ảnh",
      kpi_total_sub: "Lưu trữ an toàn trong kho riêng",
      kpi_rate: "Tỷ lệ đạt chuẩn",
      kpi_pub: "Đã xuất bản",
      kpi_pub_sub: "Hiển thị trên Bảng tin",
      kpi_rej: "Ảnh bị chặn",
      kpi_rej_sub: "Tự động khóa quyền xuất bản",
      ov_top_labels: "Nhãn AI phổ biến",
      ov_recent: "Xử lý gần đây",
      view_all: "Xem tất cả",
      view_timeline: "Xem dòng thời gian",
      up_title: "Tải ảnh hàng loạt",
      up_sub: "Hỗ trợ ảnh JPG, PNG tối đa 5\u00a0MB mỗi ảnh, tối đa 10\u00a0ảnh mỗi lượt.",
      drop_title: "Kéo thả nhiều ảnh vào đây hoặc chọn tệp từ máy",
      drop_sub: "Theo dõi tiến độ tải lên và kết quả kiểm duyệt tự động cho từng bức ảnh",
      retry_failed: "Thử lại tệp lỗi",
      clear_done: "Xóa đã xong",
      pl_title: "Luồng xử lý tự động",
      pl_sub: "Kiến trúc hướng sự kiện từ khi ảnh vào Amazon S3 đến lúc hoàn tất chấm điểm và cảnh báo.",
      pl_stages_title: "4 chặng xử lý của Amazon Rekognition",
      pl_s1: "Lambda presign-upload ghi bản ghi PENDING vào DynamoDB và cấp link PUT 5 phút.",
      pl_s2: "S3 Trigger kích hoạt process-image gọi DetectModerationLabels (ngưỡng ≥ 60%).",
      pl_s3: "Chỉ ảnh hợp lệ mới gọi tiếp DetectLabels để sinh tối đa 10 nhãn (≥ 80%).",
      pl_s4: "Cập nhật điều kiện idempotent; gửi email admin nếu REJECTED hoặc đẩy SQS DLQ khi lỗi.",
      pl_jobs: "Trạng thái xử lý gần nhất",
      open_vault: "Mở kho ảnh",
      pol_title: "Bộ quy tắc kiểm duyệt AI",
      pol_sub: "Danh sách các nhóm nội dung bị Amazon Rekognition chặn tự động và ngưỡng gắn nhãn tìm kiếm.",
      pol_k1: "Danh mục chặn",
      pol_k2: "Ngưỡng chặn",
      pol_k3: "Ngưỡng gắn nhãn",
      pol_k4: "Số nhãn tối đa",
      act_title: "Nhật ký hoạt động",
      act_sub: "Dòng thời gian tổng hợp từ các mốc tải lên, chấm điểm Rekognition và xuất bản.",
      set_title: "Cài đặt không gian làm việc",
      set_sub: "Thông tin phiên đăng nhập Cognito, cấu hình kết nối AWS và giới hạn tải tệp.",
      set_account: "Tài khoản & Kết nối AWS",
      set_limits: "Giới hạn & Chính sách hệ thống",
      status_APPROVED: "Đã duyệt",
      status_REJECTED: "Bị chặn",
      status_PENDING: "Đang kiểm duyệt",
    },
    en: {
      skip_to_main: "Skip to main content",
      preview_btn: "Preview Workspace",
      signup_btn: "Sign up",
      login_btn: "Sign in",
      hero_pill: "AI Moderation Engine Online",
      hero_title: "Moderate content and publish images safely",
      hero_lead:
        "Upload multiple images at once. AI automatically filters unsafe visuals in seconds, tags your photos for fast search, and unlocks public sharing only for approved shots.",
      hero_signup: "Sign up free",
      step1_title: "Fast batch upload",
      step1_desc: "Select or drag up to 10 JPG/PNG images at once and track real-time upload progress for each file.",
      step2_title: "Automated AI screening & tagging",
      step2_desc: "Automatically blocks explicit, violent, weapon, or drug content while tagging safe photos for instant search.",
      step3_title: "Safe public feed publishing",
      step3_desc: "Only approved photos unlock the publish button, and you can unpublish back to private anytime.",
      guest_feed_title: "Verified Public Feed",
      refresh: "Refresh",
      grp_overview: "Overview",
      grp_moderation: "Moderation",
      grp_publishing: "Publishing & Policy",
      grp_workspace: "Workspace",
      nav_overview: "Overview",
      nav_upload: "Upload images",
      nav_pipeline: "Pipeline",
      nav_vault: "My Vault",
      nav_feed: "Public Feed",
      nav_policy: "AI Policy",
      nav_activity: "Activity",
      nav_settings: "Settings",
      user_role: "ImageGuard Member",
      cta_new_upload: "+ New upload",
      ov_title: "Moderation Overview",
      ov_sub: "Snapshot of your private vault, AI approval rate, and top detected labels.",
      kpi_total: "Total images",
      kpi_total_sub: "Stored safely in private vault",
      kpi_rate: "Approval rate",
      kpi_pub: "Published",
      kpi_pub_sub: "Visible on Public Feed",
      kpi_rej: "Blocked images",
      kpi_rej_sub: "Publishing locked automatically",
      ov_top_labels: "Top AI Labels",
      ov_recent: "Recent Processing",
      view_all: "View all",
      view_timeline: "View timeline",
      up_title: "Batch Upload",
      up_sub: "Supports JPG and PNG up to 5\u00a0MB each, max 10\u00a0images per batch.",
      drop_title: "Drag & drop multiple images here or browse files",
      drop_sub: "Track live upload progress and automated AI moderation results for every photo",
      retry_failed: "Retry failed",
      clear_done: "Clear completed",
      pl_title: "Automated Pipeline",
      pl_sub: "Event-driven flow from S3 ObjectCreated to AI scoring, DynamoDB persistence, and SNS/DLQ.",
      pl_stages_title: "4 Stages of Amazon Rekognition Pipeline",
      pl_s1: "Lambda presign-upload creates a PENDING item in DynamoDB and returns a 5-min PUT URL.",
      pl_s2: "S3 Trigger invokes process-image calling DetectModerationLabels (threshold ≥ 60%).",
      pl_s3: "Only safe images call DetectLabels to extract up to 10 labels (≥ 80% confidence).",
      pl_s4: "Idempotent conditional update; alerts admin via email on REJECTED or routes failures to SQS DLQ.",
      pl_jobs: "Latest Pipeline Jobs",
      open_vault: "Open Vault",
      pol_title: "AI Moderation Policy",
      pol_sub: "Level-1 categories blocked automatically by Amazon Rekognition and labeling confidence thresholds.",
      pol_k1: "Blocked categories",
      pol_k2: "Block threshold",
      pol_k3: "Label threshold",
      pol_k4: "Max labels",
      act_title: "Activity Log",
      act_sub: "Chronological timeline derived from upload, Rekognition scoring, and publish timestamps.",
      set_title: "Workspace Settings",
      set_sub: "Cognito session info, AWS endpoints, and upload policy limits.",
      set_account: "Account & AWS Connection",
      set_limits: "Upload Limits & Policy",
      status_APPROVED: "Approved",
      status_REJECTED: "Blocked",
      status_PENDING: "Processing",
    },
  };

  const POLICY_RULES = [
    {
      id: "Explicit",
      type: "blocked",
      titleVi: "Explicit (Nội dung nhạy cảm / 18+)",
      titleEn: "Explicit (Nudity & Adult Content)",
      descVi: "Ảnh khỏa thân, nội dung tình dục rõ ràng hoặc phản cảm.",
      descEn: "Nudity, explicit sexual activity, or sexually suggestive adult content.",
      threshold: "≥ 60%",
      actionVi: "Chặn & gửi email admin",
      actionEn: "Block & email admin",
    },
    {
      id: "Violence",
      type: "blocked",
      titleVi: "Violence (Bạo lực & Vũ khí)",
      titleEn: "Violence & Weapons",
      descVi: "Vũ khí (súng, dao, chất nổ), máu me, hành vi bạo lực.",
      descEn: "Firearms, blades, explosives, blood, or physical violence.",
      threshold: "≥ 60%",
      actionVi: "Chặn & gửi email admin",
      actionEn: "Block & email admin",
    },
    {
      id: "Visually Disturbing",
      type: "blocked",
      titleVi: "Visually Disturbing (Hình ảnh gây sốc)",
      titleEn: "Visually Disturbing",
      descVi: "Thương tích nghiêm trọng, tai nạn ghê rợn hoặc thi thể.",
      descEn: "Severe injuries, graphic accidents, or disturbing gore.",
      threshold: "≥ 60%",
      actionVi: "Chặn & gửi email admin",
      actionEn: "Block & email admin",
    },
    {
      id: "Drugs & Tobacco",
      type: "blocked",
      titleVi: "Drugs & Tobacco (Chất cấm & Thuốc lá)",
      titleEn: "Drugs & Tobacco",
      descVi: "Chất kích thích, cần sa, thuốc lá, thuốc lá điện tử, dụng cụ sử dụng.",
      descEn: "Illicit drugs, cannabis, cigarettes, vaping, and paraphernalia.",
      threshold: "≥ 60%",
      actionVi: "Chặn & gửi email admin",
      actionEn: "Block & email admin",
    },
    {
      id: "Hate Symbols",
      type: "blocked",
      titleVi: "Hate Symbols (Biểu tượng thù ghét)",
      titleEn: "Hate Symbols",
      descVi: "Biểu tượng cực đoan, phân biệt chủng tộc hoặc thù ghét bị cấm.",
      descEn: "Extremist emblems, Nazi symbols, or hate group imagery.",
      threshold: "≥ 60%",
      actionVi: "Chặn & gửi email admin",
      actionEn: "Block & email admin",
    },
    {
      id: "Alcohol & Safe Objects",
      type: "allowed",
      titleVi: "Đồ vật thông thường & Đồ uống (DetectLabels)",
      titleEn: "General Objects & Beverages (DetectLabels)",
      descVi: "Laptop, xe đạp, đồ ăn, đồ uống (Beer/Bottle)… được duyệt và gắn tối đa 10 nhãn.",
      descEn: "Laptops, bicycles, food, beverages (Beer/Bottle) are approved and tagged up to 10 labels.",
      threshold: "≥ 80%",
      actionVi: "Duyệt & cho phép xuất bản",
      actionEn: "Approve & allow publishing",
    },
  ];

  const $ = (id) => document.getElementById(id);
  const numFmt = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

  let lang = "vi";
  let currentView = "overview";
  let statusFilter = "";
  let labelFilter = "";
  let feedLabelFilter = "";
  let policyFilter = "all";
  let policyQuery = "";
  let pollTimer = null;
  let searchTimer = null;
  let feedSearchTimer = null;
  let isUploading = false;
  let previewMode = false;
  let queueSeq = 0;
  let cachedUserItems = [];
  let cachedUserSummary = { total: 0, approved: 0, published: 0, rejected: 0, pending: 0 };
  const uploadQueue = [];

  // ---------- Safe storage & PKCE ----------
  const memoryStorage = new Map();
  const safeStorage = {
    get(key) {
      try {
        return window.sessionStorage.getItem(key);
      } catch {
        return memoryStorage.has(key) ? memoryStorage.get(key) : null;
      }
    },
    set(key, val) {
      try {
        window.sessionStorage.setItem(key, val);
      } catch {
        memoryStorage.set(key, String(val));
      }
    },
    remove(key) {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        memoryStorage.delete(key);
      }
    },
  };

  const base64Url = (bytes) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const randomString = (len = 64) => base64Url(crypto.getRandomValues(new Uint8Array(len)));
  const sha256 = (text) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));

  const tokens = {
    get: () => JSON.parse(safeStorage.get("ig_tokens") || "null"),
    set: (t) => safeStorage.set("ig_tokens", JSON.stringify(t)),
    clear: () => safeStorage.remove("ig_tokens"),
  };

  function hasPlaceholderConfig() {
    return (
      !cfg.cognitoDomain ||
      !cfg.apiUrl ||
      !cfg.clientId ||
      !cfg.redirectUri ||
      String(cfg.cognitoDomain).includes("<") ||
      String(cfg.apiUrl).includes("<") ||
      String(cfg.clientId).includes("<") ||
      String(cfg.redirectUri).includes("<")
    );
  }

  function formatDate(iso) {
    if (!iso) return "";
    return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  }

  function t(key) {
    return (I18N[lang] && I18N[lang][key]) || I18N.vi[key] || key;
  }

  // ---------- Gated UI Preview Samples (ONLY active when config.js has placeholders) ----------
  function previewSvg(title, bg, accent) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
      <rect width="400" height="300" fill="${bg}"/>
      <circle cx="320" cy="65" r="42" fill="${accent}" opacity="0.22"/>
      <rect x="28" y="38" width="110" height="10" rx="5" fill="${accent}" opacity="0.45"/>
      <text x="28" y="160" font-family="system-ui,sans-serif" font-size="24" font-weight="700" fill="#eaf0f8">${title}</text>
      <text x="28" y="192" font-family="system-ui,sans-serif" font-size="13" fill="#8496b0">ImageGuard UI Preview</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  const previewItems = [
    {
      imageId: "prev-101",
      status: "APPROVED",
      isPublic: true,
      createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      processedAt: new Date(Date.now() - 3595 * 1000).toISOString(),
      publishedAt: new Date(Date.now() - 3500 * 1000).toISOString(),
      authorLabel: "nh***",
      caption: "Góc làm việc Laptop",
      labels: ["Laptop", "Electronics", "Desk", "Computer"],
      blockedCategories: [],
      imageUrl: previewSvg("Laptop Setup", "#10203a", "#38bdf8"),
    },
    {
      imageId: "prev-102",
      status: "APPROVED",
      isPublic: false,
      createdAt: new Date(Date.now() - 7200 * 1000).toISOString(),
      processedAt: new Date(Date.now() - 7196 * 1000).toISOString(),
      publishedAt: null,
      authorLabel: "nh***",
      caption: "",
      labels: ["Bicycle", "Vehicle", "Street"],
      blockedCategories: [],
      imageUrl: previewSvg("City Bicycle", "#102922", "#22c55e"),
    },
    {
      imageId: "prev-103",
      status: "REJECTED",
      isPublic: false,
      createdAt: new Date(Date.now() - 10800 * 1000).toISOString(),
      processedAt: new Date(Date.now() - 10796 * 1000).toISOString(),
      publishedAt: null,
      authorLabel: "",
      caption: "",
      labels: [],
      blockedCategories: ["Violence"],
      imageUrl: null,
    },
    {
      imageId: "prev-104",
      status: "PENDING",
      isPublic: false,
      createdAt: new Date(Date.now() - 45 * 1000).toISOString(),
      processedAt: null,
      publishedAt: null,
      authorLabel: "",
      caption: "",
      labels: [],
      blockedCategories: [],
      imageUrl: null,
    },
  ];

  function enterPreviewMode() {
    if (!hasPlaceholderConfig()) return;
    previewMode = true;
    safeStorage.set("ig_ui_preview", "1");
    renderShell();
    navigate(currentView, false);
    loadImages().catch((e) => showMessage(e.message, true));
  }

  // ---------- Auth ----------
  async function startAuthFlow(mode = "login") {
    if (hasPlaceholderConfig()) {
      showGuestMessage(
        lang === "en"
          ? "Local UI preview is active. Click “Preview Workspace” to explore all 8 screens, or connect your backend config to enable live sign-up & sign-in."
          : "Trang đang chạy bản xem trước giao diện. Bấm “Xem trước Workspace” để trải nghiệm ngay cả 8 màn hình, hoặc kết nối cấu hình backend để dùng Đăng ký / Đăng nhập thật.",
        false,
      );
      return;
    }
    const verifier = randomString();
    const state = randomString(16);
    safeStorage.set("ig_pkce_verifier", verifier);
    safeStorage.set("ig_oauth_state", state);
    const challenge = base64Url(await sha256(verifier));
    const params = new URLSearchParams({
      response_type: "code",
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      scope: "openid email",
      state,
      code_challenge_method: "S256",
      code_challenge: challenge,
    });
    const endpoint = mode === "signup" ? "signup" : "oauth2/authorize";
    location.assign(`${cfg.cognitoDomain}/${endpoint}?${params}`);
  }

  async function handleCallback() {
    const url = new URL(location.href);
    const code = url.searchParams.get("code");
    if (!code) return;
    const state = url.searchParams.get("state");
    if (state !== safeStorage.get("ig_oauth_state")) {
      showGuestMessage("Sai tham số state khi đăng nhập, vui lòng thử lại.", true);
      return;
    }
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: cfg.clientId,
      code,
      redirect_uri: cfg.redirectUri,
      code_verifier: safeStorage.get("ig_pkce_verifier"),
    });
    const res = await fetch(`${cfg.cognitoDomain}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    safeStorage.remove("ig_pkce_verifier");
    safeStorage.remove("ig_oauth_state");
    history.replaceState({}, "", cfg.redirectUri);
    if (!res.ok) {
      showGuestMessage("Đăng nhập Cognito thất bại. Vui lòng thử lại.", true);
      return;
    }
    const tokenJson = await res.json();
    tokens.set({ ...tokenJson, expiresAt: Date.now() + tokenJson.expires_in * 1000 });
  }

  function logout() {
    clearTimeout(pollTimer);
    if (previewMode) {
      previewMode = false;
      safeStorage.remove("ig_ui_preview");
      renderShell();
      return;
    }
    tokens.clear();
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      logout_uri: cfg.redirectUri,
    });
    location.assign(`${cfg.cognitoDomain}/logout?${params}`);
  }

  function currentToken() {
    const tok = tokens.get();
    if (!tok || Date.now() > tok.expiresAt - 30000) {
      tokens.clear();
      return null;
    }
    return tok;
  }

  function emailFromIdToken(idToken) {
    try {
      const payload = idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(payload)).email || "";
    } catch {
      return "";
    }
  }

  // ---------- API ----------
  async function api(path, options = {}) {
    const tok = currentToken();
    if (!tok) {
      renderShell();
      throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    }
    const res = await fetch(`${cfg.apiUrl}${path}`, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${tok.access_token}` },
    });
    if (res.status === 401) {
      tokens.clear();
      renderShell();
      throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    }
    if (!res.ok) {
      let detail = `API ${path} trả về lỗi ${res.status}`;
      try {
        const errBody = await res.json();
        if (errBody && errBody.message) detail = errBody.message;
      } catch {
        // Ignore non-JSON error
      }
      throw new Error(detail);
    }
    return res.json();
  }

  function putFileWithProgress(uploadUrl, contentType, file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve();
        } else {
          reject(new Error(`S3 trả về HTTP ${xhr.status}`));
        }
      };
      xhr.onerror = () => reject(new Error("Lỗi kết nối khi đẩy ảnh lên S3."));
      xhr.onabort = () => reject(new Error("Đã hủy tải ảnh."));
      xhr.send(file);
    });
  }

  // ---------- Batch Upload Queue ----------
  function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) return `${numFmt.format(bytes / (1024 * 1024))} MB`;
    return `${numFmt.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
  }

  function addFilesToQueue(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    const existingKeys = new Set(
      uploadQueue.map((q) => `${q.file.name}:${q.file.size}:${q.file.lastModified}`),
    );
    const errors = [];
    let added = 0;

    for (const file of incoming) {
      if (uploadQueue.length >= MAX_FILES_PER_BATCH) {
        errors.push(`Mỗi lượt tối đa ${MAX_FILES_PER_BATCH} ảnh; một số tệp chưa được thêm.`);
        break;
      }
      const dedupeKey = `${file.name}:${file.size}:${file.lastModified}`;
      if (existingKeys.has(dedupeKey)) continue;
      if (!ALLOWED_TYPES.has(file.type)) {
        errors.push(`“${file.name}” không đúng định dạng JPG/PNG.`);
        continue;
      }
      if (file.size > MAX_BYTES) {
        errors.push(`“${file.name}” vượt quá giới hạn 5 MB.`);
        continue;
      }
      existingKeys.add(dedupeKey);
      uploadQueue.push({
        id: ++queueSeq,
        file,
        previewUrl: URL.createObjectURL(file),
        progress: 0,
        state: "queued",
        detail: lang === "en" ? "Ready to upload" : "Chờ tải lên",
      });
      added += 1;
    }

    renderQueue();
    if (errors.length) {
      showMessage(errors.join(" "), true);
    } else if (added > 0) {
      showMessage(
        lang === "en"
          ? `Added ${added} image(s) to queue.`
          : `Đã thêm ${added} ảnh vào hàng đợi.`,
      );
    }
  }

  function removeQueueItem(id) {
    const idx = uploadQueue.findIndex((q) => q.id === id);
    if (idx === -1 || uploadQueue[idx].state === "uploading") return;
    URL.revokeObjectURL(uploadQueue[idx].previewUrl);
    uploadQueue.splice(idx, 1);
    renderQueue();
  }

  function clearDoneItems() {
    for (let i = uploadQueue.length - 1; i >= 0; i--) {
      if (uploadQueue[i].state === "submitted") {
        URL.revokeObjectURL(uploadQueue[i].previewUrl);
        uploadQueue.splice(i, 1);
      }
    }
    renderQueue();
  }

  async function processSingleQueueItem(item) {
    item.state = "uploading";
    item.progress = 0;
    item.detail = lang === "en" ? "Requesting S3 URL…" : "Đang xin link S3…";
    renderQueue();

    if (previewMode) {
      await new Promise((r) => setTimeout(r, 250));
      item.progress = 60;
      item.detail = lang === "en" ? "Uploading preview (60%)…" : "Đang tải lên (60%)…";
      renderQueue();
      await new Promise((r) => setTimeout(r, 250));
      item.state = "submitted";
      item.progress = 100;
      item.detail = lang === "en" ? "Preview queued (UI only)" : "Đã gửi mô phỏng (chỉ UI preview)";
      previewItems.unshift({
        imageId: `prev-${Date.now()}-${item.id}`,
        status: "APPROVED",
        isPublic: false,
        createdAt: new Date().toISOString(),
        processedAt: new Date().toISOString(),
        publishedAt: null,
        authorLabel: "pr***",
        caption: item.file.name,
        labels: ["Uploaded Photo", "Preview"],
        blockedCategories: [],
        imageUrl: item.previewUrl,
      });
      renderQueue();
      return;
    }

    try {
      const { uploadUrl, contentType } = await api("/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: item.file.type }),
      });
      item.detail = lang === "en" ? "Uploading to S3…" : "Đang tải lên S3…";
      renderQueue();

      await putFileWithProgress(uploadUrl, contentType, item.file, (pct) => {
        item.progress = pct;
        item.detail = lang === "en" ? `Uploading (${pct}%)` : `Đang tải lên (${pct}%)`;
        renderQueue();
      });

      item.state = "submitted";
      item.progress = 100;
      item.detail = lang === "en" ? "Uploaded, awaiting AI check…" : "Đã lên S3, chờ AI kiểm duyệt…";
    } catch (err) {
      item.state = "error";
      item.detail = err.message || "Tải lên thất bại.";
    }
    renderQueue();
  }

  async function runBatchUpload(retryErrorsOnly = false) {
    if (isUploading) return;
    if (retryErrorsOnly) {
      for (const item of uploadQueue) {
        if (item.state === "error") {
          item.state = "queued";
          item.progress = 0;
          item.detail = lang === "en" ? "Waiting to retry" : "Chờ thử lại";
        }
      }
    }

    const targets = uploadQueue.filter((q) => q.state === "queued");
    if (!targets.length) {
      showMessage(lang === "en" ? "No queued images to upload." : "Không có ảnh nào đang chờ tải lên.", true);
      return;
    }

    isUploading = true;
    renderQueue();

    let cursor = 0;
    const workerCount = Math.min(UPLOAD_CONCURRENCY, targets.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < targets.length) {
        const nextItem = targets[cursor++];
        await processSingleQueueItem(nextItem);
      }
    });

    try {
      await Promise.all(workers);
      const failedCount = targets.filter((it) => it.state === "error").length;
      const okCount = targets.length - failedCount;
      if (failedCount > 0) {
        showMessage(`Đã gửi ${okCount}/${targets.length} ảnh; ${failedCount} ảnh lỗi.`, true);
      } else {
        showMessage(
          lang === "en"
            ? `Uploaded ${okCount} image(s). Track progress in Pipeline or My Vault.`
            : `Đã gửi xong ${okCount} ảnh. Theo dõi tiến trình ở mục Luồng xử lý hoặc Kho ảnh của tôi.`,
        );
      }
      await loadImages();
    } catch (err) {
      showMessage(err.message, true);
    } finally {
      isUploading = false;
      renderQueue();
    }
  }

  function renderQueue() {
    const section = $("queueSection");
    const list = $("queueList");
    const badge = $("navQueueBadge");

    const queuedCount = uploadQueue.filter((q) => q.state === "queued").length;
    badge.textContent = String(uploadQueue.length);
    badge.classList.toggle("hidden", uploadQueue.length === 0);

    if (!uploadQueue.length) {
      section.classList.add("hidden");
      list.replaceChildren();
      return;
    }
    section.classList.remove("hidden");

    const failedCount = uploadQueue.filter((q) => q.state === "error").length;
    const doneCount = uploadQueue.filter((q) => q.state === "submitted").length;
    const totalPct = Math.round(
      uploadQueue.reduce((acc, q) => acc + (q.state === "submitted" ? 100 : q.progress), 0) /
        uploadQueue.length,
    );

    $("queueTitle").textContent =
      lang === "en"
        ? `Upload Queue (${uploadQueue.length}/${MAX_FILES_PER_BATCH})`
        : `Hàng đợi tải lên (${uploadQueue.length}/${MAX_FILES_PER_BATCH} tệp)`;
    $("batchProgressText").textContent = `${totalPct}%`;
    $("batchProgressFill").style.width = `${totalPct}%`;
    $("batchProgressBar").setAttribute("aria-valuenow", String(totalPct));

    const uploadBtn = $("uploadBatchBtn");
    uploadBtn.disabled = isUploading || queuedCount === 0;
    uploadBtn.textContent = isUploading
      ? lang === "en" ? "Uploading…" : "Đang tải lên…"
      : queuedCount > 0
        ? lang === "en" ? `Upload ${queuedCount} file(s)` : `Tải lên ${queuedCount} ảnh`
        : lang === "en" ? "All sent" : "Đã gửi hết";

    const retryBtn = $("retryFailedBtn");
    retryBtn.classList.toggle("hidden", failedCount === 0);
    retryBtn.disabled = isUploading;

    const clearDoneBtn = $("clearDoneBtn");
    clearDoneBtn.disabled = isUploading || doneCount === 0;

    list.replaceChildren();
    for (const item of uploadQueue) {
      const li = document.createElement("li");
      li.className = "queue-item";

      const img = document.createElement("img");
      img.className = "queue-thumb";
      img.src = item.previewUrl;
      img.alt = "";
      img.width = 44;
      img.height = 44;

      const info = document.createElement("div");
      info.className = "queue-info";

      const top = document.createElement("div");
      top.className = "queue-top";
      const name = document.createElement("span");
      name.className = "queue-name";
      name.textContent = item.file.name;
      name.title = item.file.name;
      const size = document.createElement("span");
      size.className = "queue-size mono";
      size.textContent = formatBytes(item.file.size);
      top.append(name, size);

      const track = document.createElement("div");
      track.className = "item-track";
      const fill = document.createElement("div");
      fill.className = "item-fill";
      if (item.state === "submitted") fill.classList.add("ok");
      if (item.state === "error") fill.classList.add("bad");
      fill.style.width = `${item.state === "submitted" ? 100 : item.progress}%`;
      track.append(fill);

      const stateEl = document.createElement("span");
      stateEl.className = "queue-state";
      if (item.state === "submitted") stateEl.classList.add("ok");
      if (item.state === "error") stateEl.classList.add("bad");
      stateEl.textContent = item.detail;
      stateEl.title = item.detail;

      info.append(top, track, stateEl);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "ghost icon-btn";
      removeBtn.textContent = "✕";
      removeBtn.setAttribute("aria-label", `Xóa ${item.file.name} khỏi hàng đợi`);
      removeBtn.disabled = item.state === "uploading";
      removeBtn.addEventListener("click", () => removeQueueItem(item.id));

      li.append(img, info, removeBtn);
      list.append(li);
    }
  }

  // ---------- Publish / Unpublish ----------
  async function togglePublish(img, triggerBtn) {
    const nextPublish = !img.isPublic;
    triggerBtn.disabled = true;
    triggerBtn.textContent = nextPublish
      ? (lang === "en" ? "Publishing…" : "Đang xuất bản…")
      : (lang === "en" ? "Unpublishing…" : "Đang thu hồi…");

    showVaultMessage("");

    if (previewMode) {
      const target = previewItems.find((i) => i.imageId === img.imageId);
      if (target && target.status === "APPROVED") {
        target.isPublic = nextPublish;
        target.publishedAt = nextPublish ? new Date().toISOString() : null;
      }
      showToast(
        nextPublish
          ? (lang === "en"
            ? "Published your image to the Public Feed."
            : "Đã xuất bản ảnh của bạn lên Bảng tin công khai.")
          : (lang === "en"
            ? "Unpublished your image from the Public Feed."
            : "Đã thu hồi ảnh của bạn khỏi Bảng tin công khai."),
        nextPublish ? "publish" : "unpublish",
      );
      await loadImages();
      if (currentView === "feed") await loadPublicFeed();
      return;
    }

    try {
      await api(`/images/${encodeURIComponent(img.imageId)}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publish: nextPublish }),
      });
      showToast(
        nextPublish
          ? (lang === "en"
            ? "Published your image to the Public Feed."
            : "Đã xuất bản ảnh của bạn lên Bảng tin công khai.")
          : (lang === "en"
            ? "Unpublished your image from the Public Feed."
            : "Đã thu hồi ảnh của bạn khỏi Bảng tin công khai."),
        nextPublish ? "publish" : "unpublish",
      );
      await loadImages();
      if (currentView === "feed") await loadPublicFeed();
    } catch (err) {
      showToast(err.message, "error", 4000);
      triggerBtn.disabled = false;
      triggerBtn.textContent = img.isPublic
        ? (lang === "en" ? "Unpublish" : "Thu hồi")
        : (lang === "en" ? "Publish to Feed" : "Xuất bản ra bảng tin");
    }
  }

  // ---------- Data Loading & Rendering Across All 8 Views ----------
  function queryPreviewVault() {
    const summary = computeSummary(previewItems);
    const filtered = previewItems.filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (labelFilter) {
        const needle = labelFilter.toLowerCase();
        if (!(item.labels || []).some((l) => l.toLowerCase().includes(needle))) return false;
      }
      return true;
    });
    return { images: filtered, summary };
  }

  async function loadImages() {
    let data;
    if (previewMode) {
      data = queryPreviewVault();
    } else {
      const params = new URLSearchParams();
      if (labelFilter) params.set("label", labelFilter);
      if (statusFilter) params.set("status", statusFilter);
      const qs = params.toString();
      data = await api(qs ? `/images?${qs}` : "/images");
    }

    const images = data.images || [];
    const summary = data.summary || computeSummary(images);
    cachedUserItems = images;
    cachedUserSummary = summary;

    renderVaultStats(summary);
    renderGallery(images);
    renderOverview(images, summary);
    renderPipeline(images, summary);
    renderActivity(images);
    renderSettings();

    clearTimeout(pollTimer);
    if (!previewMode && (images.some((i) => i.status === "PENDING") || summary.pending > 0)) {
      pollTimer = setTimeout(() => {
        loadImages().catch((e) => showVaultMessage(e.message, true));
      }, 3000);
    }
  }

  function computeSummary(images) {
    return {
      total: images.length,
      approved: images.filter((i) => i.status === "APPROVED").length,
      published: images.filter((i) => i.status === "APPROVED" && i.isPublic).length,
      rejected: images.filter((i) => i.status === "REJECTED").length,
      pending: images.filter((i) => i.status === "PENDING").length,
    };
  }

  function renderVaultStats(summary) {
    $("statTotal").textContent = numFmt.format(summary.total ?? 0);
    $("statApproved").textContent = numFmt.format(summary.approved ?? 0);
    $("statPublished").textContent = numFmt.format(summary.published ?? 0);
    $("statRejected").textContent = numFmt.format(summary.rejected ?? 0);
    $("statPending").textContent = numFmt.format(summary.pending ?? 0);

    $("navVaultBadge").textContent = String(summary.total ?? 0);
    const pendingBadge = $("navPendingBadge");
    pendingBadge.textContent = String(summary.pending ?? 0);
    pendingBadge.classList.toggle("hidden", (summary.pending ?? 0) === 0);
  }

  function renderOverview(images, summary) {
    const total = summary.total || 0;
    const approved = summary.approved || 0;
    const rate = total > 0 ? Math.round((approved / total) * 100) : 0;

    $("kpiTotal").textContent = numFmt.format(total);
    $("kpiRate").textContent = `${rate}%`;
    $("kpiApprovedSub").textContent =
      lang === "en" ? `${approved} approved` : `${approved} đã duyệt`;
    $("kpiPublished").textContent = numFmt.format(summary.published || 0);
    $("kpiRejected").textContent = numFmt.format(summary.rejected || 0);

    // Top AI Labels bar chart
    const labelCounts = new Map();
    for (const img of images) {
      for (const lbl of img.labels || []) {
        labelCounts.set(lbl, (labelCounts.get(lbl) || 0) + 1);
      }
    }
    const topLabels = Array.from(labelCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    const chart = $("topLabelsChart");
    chart.replaceChildren();
    if (!topLabels.length) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = lang === "en" ? "No AI labels yet." : "Chưa có dữ liệu nhãn AI.";
      chart.append(p);
    } else {
      const maxCount = topLabels[0][1] || 1;
      for (const [name, count] of topLabels) {
        const row = document.createElement("div");
        row.className = "label-bar-row";

        const lbl = document.createElement("span");
        lbl.className = "label-bar-name";
        lbl.textContent = name;

        const track = document.createElement("div");
        track.className = "label-bar-track";
        const fill = document.createElement("div");
        fill.className = "label-bar-fill";
        fill.style.width = `${Math.round((count / maxCount) * 100)}%`;
        track.append(fill);

        const num = document.createElement("span");
        num.className = "mono muted";
        num.textContent = String(count);

        row.append(lbl, track, num);
        chart.append(row);
      }
    }

    // Recent items
    const recent = $("overviewRecent");
    recent.replaceChildren();
    const slice = images.slice(0, 5);
    if (!slice.length) {
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = lang === "en" ? "No recent uploads." : "Chưa có ảnh nào được xử lý.";
      recent.append(li);
    } else {
      for (const img of slice) {
        const li = document.createElement("li");
        li.className = "recent-row";
        const left = document.createElement("span");
        left.className = `badge ${img.status}`;
        left.textContent = t(`status_${img.status}`);
        const mid = document.createElement("span");
        mid.className = "muted";
        mid.textContent =
          img.status === "REJECTED"
            ? (img.blockedCategories || []).join(", ") || "Blocked"
            : (img.labels || []).slice(0, 3).join(", ") || img.imageId.slice(0, 8);
        const right = document.createElement("span");
        right.className = "meta-time";
        right.textContent = formatDate(img.createdAt);
        li.append(left, mid, right);
        recent.append(li);
      }
    }
  }

  function renderPipeline(images, summary) {
    $("stageCount1").textContent =
      lang === "en" ? `${summary.pending || 0} pending` : `${summary.pending || 0} chờ`;
    $("stageCount2").textContent =
      lang === "en" ? `${summary.rejected || 0} blocked` : `${summary.rejected || 0} chặn`;
    $("stageCount3").textContent =
      lang === "en" ? `${summary.approved || 0} passed` : `${summary.approved || 0} đạt`;
    $("stageCount4").textContent =
      lang === "en" ? `${summary.published || 0} public` : `${summary.published || 0} công khai`;

    const list = $("pipelineJobs");
    list.replaceChildren();
    const jobs = images.slice(0, 8);
    if (!jobs.length) {
      const p = document.createElement("p");
      p.className = "empty-state";
      p.textContent =
        lang === "en"
          ? "Upload images to watch events flow through S3, Rekognition, and DynamoDB."
          : "Hãy tải ảnh lên để theo dõi luồng sự kiện chạy qua S3, Rekognition và DynamoDB.";
      list.append(p);
      return;
    }
    for (const img of jobs) {
      const row = document.createElement("div");
      row.className = "job-row";

      const idEl = document.createElement("span");
      idEl.className = "mono small";
      idEl.textContent = img.imageId;

      const statusEl = document.createElement("span");
      statusEl.className = `badge ${img.status}`;
      statusEl.textContent = t(`status_${img.status}`);

      const detail = document.createElement("span");
      detail.className = "muted small job-detail";
      if (img.status === "APPROVED") {
        detail.textContent = (img.labels || []).slice(0, 4).join(", ") || "Approved";
      } else if (img.status === "REJECTED") {
        detail.textContent = (img.blockedCategories || []).join(", ") || "Blocked";
      } else {
        detail.textContent = lang === "en" ? "Running Rekognition…" : "Đang gọi Rekognition…";
      }

      const timeEl = document.createElement("span");
      timeEl.className = "meta-time";
      timeEl.textContent = formatDate(img.processedAt || img.createdAt);

      row.append(idEl, statusEl, detail, timeEl);
      list.append(row);
    }
  }

  function renderGallery(images) {
    const gallery = $("gallery");
    gallery.replaceChildren();
    if (!images.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent =
        labelFilter || statusFilter
          ? (lang === "en" ? "No images match your current filters." : "Không có ảnh nào khớp bộ lọc hiện tại.")
          : (lang === "en" ? "No images yet. Click “+ New upload” to start." : "Chưa có ảnh nào. Bấm “+ Tải ảnh mới” để bắt đầu.");
      gallery.append(empty);
      return;
    }

    for (const img of images) {
      const item = document.createElement("article");
      item.className = "card-item";

      const thumb = document.createElement("div");
      thumb.className = "thumb";
      if (img.status === "APPROVED" && img.imageUrl) {
        const pic = document.createElement("img");
        pic.src = img.imageUrl;
        pic.alt = (img.labels || []).join(", ") || "Approved image";
        pic.width = 400;
        pic.height = 300;
        pic.loading = "lazy";
        thumb.append(pic);
      } else if (img.status === "REJECTED") {
        thumb.classList.add("rejected");
        const cats = (img.blockedCategories || []).join(", ") || "unsafe";
        thumb.textContent = `${lang === "en" ? "Blocked" : "Ảnh bị chặn"}: ${cats}`;
      } else {
        thumb.classList.add("pending");
        thumb.textContent = lang === "en" ? "Moderating…" : "Đang kiểm duyệt…";
      }

      const meta = document.createElement("div");
      meta.className = "meta";

      const row = document.createElement("div");
      row.className = "meta-row";
      const badge = document.createElement("span");
      badge.className = `badge ${img.status}`;
      badge.textContent = t(`status_${img.status}`);
      const time = document.createElement("span");
      time.className = "meta-time";
      time.textContent = formatDate(img.createdAt);
      row.append(badge, time);
      meta.append(row);

      if (img.labels && img.labels.length) {
        const tags = document.createElement("div");
        tags.className = "tags";
        for (const labelName of img.labels) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "tag-chip";
          chip.textContent = labelName;
          chip.addEventListener("click", () => {
            $("labelSearch").value = labelName;
            applyLabelFilter(labelName);
          });
          tags.append(chip);
        }
        meta.append(tags);
      }

      if (img.status === "APPROVED") {
        const actions = document.createElement("div");
        actions.className = "card-actions";
        if (img.isPublic) {
          const pubBadge = document.createElement("span");
          pubBadge.className = "pub-badge";
          pubBadge.textContent = lang === "en" ? "Public" : "Công khai";
          const unpubBtn = document.createElement("button");
          unpubBtn.type = "button";
          unpubBtn.className = "unpublish-btn";
          unpubBtn.textContent = lang === "en" ? "Unpublish" : "Thu hồi";
          unpubBtn.addEventListener("click", () => togglePublish(img, unpubBtn));
          actions.append(pubBadge, unpubBtn);
        } else {
          const pubBtn = document.createElement("button");
          pubBtn.type = "button";
          pubBtn.className = "publish-btn";
          pubBtn.textContent = lang === "en" ? "Publish to Feed" : "Xuất bản ra bảng tin";
          pubBtn.addEventListener("click", () => togglePublish(img, pubBtn));
          actions.append(pubBtn);
        }
        meta.append(actions);
      } else if (img.status === "REJECTED") {
        const locked = document.createElement("p");
        locked.className = "locked-note";
        locked.textContent =
          lang === "en"
            ? "Cannot publish (policy violation)"
            : "Không thể xuất bản (vi phạm kiểm duyệt)";
        meta.append(locked);
      }

      item.append(thumb, meta);
      gallery.append(item);
    }
  }

  async function loadPublicFeed() {
    const isSignedIn = !!currentToken() || previewMode;
    const targetGrid = isSignedIn ? $("feedGallery") : $("guestFeedGallery");
    const countEl = isSignedIn ? $("feedCount") : $("guestFeedCount");

    if (previewMode) {
      const publicAll = previewItems.filter((i) => i.status === "APPROVED" && i.isPublic);
      const filtered = feedLabelFilter
        ? publicAll.filter((i) =>
            (i.labels || []).some((l) => l.toLowerCase().includes(feedLabelFilter.toLowerCase())),
          )
        : publicAll;
      countEl.textContent =
        lang === "en"
          ? `${publicAll.length} public (preview)`
          : `${publicAll.length} ảnh công khai (preview)`;
      renderFeedGrid(
        targetGrid,
        filtered,
        lang === "en" ? "No published preview images match." : "Chưa có ảnh công khai nào khớp.",
        true,
      );
      return;
    }

    if (hasPlaceholderConfig()) {
      countEl.textContent = "";
      renderFeedGrid(
        targetGrid,
        [],
        lang === "en"
          ? "No public photos available in local preview. Click “Preview Workspace” above to inspect sample public posts."
          : "Chưa có ảnh công khai ở chế độ xem trước. Bấm “Xem trước Workspace” ở trên để xem các ảnh mẫu đã kiểm duyệt.",
        false,
      );
      return;
    }

    const params = new URLSearchParams();
    if (isSignedIn && feedLabelFilter) params.set("label", feedLabelFilter);
    const qs = params.toString();
    const res = await fetch(`${cfg.apiUrl}${qs ? `/feed?${qs}` : "/feed"}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const images = data.images || [];
    const total = data.total ?? images.length;

    countEl.textContent =
      lang === "en" ? `${numFmt.format(total)} public images` : `${numFmt.format(total)} ảnh công khai`;
    if (isSignedIn) showFeedMessage("");
    renderFeedGrid(
      targetGrid,
      images,
      lang === "en" ? "No published images found." : "Chưa có ảnh nào được xuất bản lên bảng tin công khai.",
      isSignedIn,
    );
  }

  function renderFeedGrid(container, images, emptyText, allowTagFilter) {
    container.replaceChildren();
    if (!images.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = emptyText;
      container.append(empty);
      return;
    }

    for (const img of images) {
      const item = document.createElement("article");
      item.className = "card-item";

      const thumb = document.createElement("div");
      thumb.className = "thumb";
      if (img.imageUrl) {
        const pic = document.createElement("img");
        pic.src = img.imageUrl;
        pic.alt = img.caption || (img.labels || []).join(", ") || "Public image";
        pic.width = 400;
        pic.height = 300;
        pic.loading = "lazy";
        thumb.append(pic);
      }

      const meta = document.createElement("div");
      meta.className = "meta";

      const row = document.createElement("div");
      row.className = "meta-row";
      const author = document.createElement("span");
      author.className = "feed-meta-author";
      author.textContent = img.authorLabel || (lang === "en" ? "Member" : "Thành viên");
      const time = document.createElement("span");
      time.className = "meta-time";
      time.textContent = formatDate(img.publishedAt);
      row.append(author, time);
      meta.append(row);

      if (img.caption) {
        const cap = document.createElement("p");
        cap.className = "feed-caption";
        cap.textContent = img.caption;
        meta.append(cap);
      }

      if (img.labels && img.labels.length) {
        const tags = document.createElement("div");
        tags.className = "tags";
        for (const labelName of img.labels) {
          if (allowTagFilter) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "tag-chip";
            chip.textContent = labelName;
            chip.addEventListener("click", () => {
              $("feedSearch").value = labelName;
              applyFeedLabelFilter(labelName);
            });
            tags.append(chip);
          } else {
            const chip = document.createElement("span");
            chip.className = "tag-chip";
            chip.textContent = labelName;
            tags.append(chip);
          }
        }
        meta.append(tags);
      }

      item.append(thumb, meta);
      container.append(item);
    }
  }

  function renderPolicy() {
    const list = $("policyTable");
    list.replaceChildren();
    const q = policyQuery.trim().toLowerCase();
    const matches = POLICY_RULES.filter((r) => {
      if (policyFilter !== "all" && r.type !== policyFilter) return false;
      if (!q) return true;
      return `${r.id} ${r.titleVi} ${r.titleEn} ${r.descVi} ${r.descEn}`.toLowerCase().includes(q);
    });

    if (!matches.length) {
      const p = document.createElement("p");
      p.className = "empty-state";
      p.textContent = lang === "en" ? "No matching policy rules." : "Không tìm thấy quy tắc phù hợp.";
      list.append(p);
      return;
    }

    for (const r of matches) {
      const row = document.createElement("div");
      row.className = "policy-row";

      const main = document.createElement("div");
      main.className = "policy-main";
      const h3 = document.createElement("h3");
      h3.textContent = lang === "en" ? r.titleEn : r.titleVi;
      const desc = document.createElement("p");
      desc.className = "muted small";
      desc.textContent = lang === "en" ? r.descEn : r.descVi;
      main.append(h3, desc);

      const meta = document.createElement("div");
      meta.className = "policy-meta";
      const thr = document.createElement("span");
      thr.className = "ver-pill mono";
      thr.textContent = r.threshold;
      const badge = document.createElement("span");
      badge.className = `badge ${r.type === "blocked" ? "REJECTED" : "APPROVED"}`;
      badge.textContent = lang === "en" ? r.actionEn : r.actionVi;
      meta.append(thr, badge);

      row.append(main, meta);
      list.append(row);
    }
  }

  function renderActivity(images) {
    const list = $("activityList");
    list.replaceChildren();
    const events = [];

    for (const img of images) {
      if (img.createdAt) {
        events.push({
          time: img.createdAt,
          badge: "PENDING",
          badgeText: "UPLOAD",
          desc:
            lang === "en"
              ? "Your image was uploaded"
              : "Ảnh của bạn đã được tải lên",
        });
      }
      if (img.processedAt) {
        events.push({
          time: img.processedAt,
          badge: img.status,
          badgeText: t(`status_${img.status}`),
          desc:
            img.status === "REJECTED"
              ? (lang === "en" ? "Your image was blocked" : "Ảnh của bạn đã bị chặn")
              : (lang === "en" ? "Your image was approved" : "Ảnh của bạn đã được duyệt"),
        });
      }
      if (img.isPublic && img.publishedAt) {
        events.push({
          time: img.publishedAt,
          badge: "APPROVED",
          badgeText: lang === "en" ? "PUBLISHED" : "XUẤT BẢN",
          desc:
            lang === "en"
              ? "Your post was published to the Public Feed"
              : "Bài đăng của bạn đã được xuất bản lên Bảng tin công khai",
        });
      }
    }

    events.sort((a, b) => String(b.time).localeCompare(String(a.time)));

    if (!events.length) {
      const li = document.createElement("li");
      li.className = "empty-state";
      li.textContent = lang === "en" ? "No activity recorded yet." : "Chưa có hoạt động nào được ghi nhận.";
      list.append(li);
      return;
    }

    for (const ev of events.slice(0, 25)) {
      const li = document.createElement("li");
      li.className = "activity-item";
      const b = document.createElement("span");
      b.className = `badge ${ev.badge}`;
      b.textContent = ev.badgeText;
      const d = document.createElement("span");
      d.textContent = ev.desc;
      const tm = document.createElement("span");
      tm.className = "meta-time";
      tm.textContent = formatDate(ev.time);
      li.append(b, d, tm);
      list.append(li);
    }
  }

  function renderSettings() {
    const tok = currentToken();
    const accountRows = [
      [lang === "en" ? "Mode" : "Chế độ chạy", previewMode ? "UI Preview (Local)" : "AWS Serverless Live"],
      [lang === "en" ? "Account" : "Tài khoản", previewMode ? "preview@imageguard.local" : (tok ? emailFromIdToken(tok.id_token) : "—")],
      ["API Gateway URL", hasPlaceholderConfig() ? "(Chưa cấu hình)" : cfg.apiUrl],
      ["Cognito Domain", hasPlaceholderConfig() ? "(Chưa cấu hình)" : cfg.cognitoDomain],
      ["AWS Region", "us-east-1"],
    ];
    const limitRows = [
      [lang === "en" ? "Allowed formats" : "Định dạng hỗ trợ", "image/jpeg, image/png"],
      [lang === "en" ? "Max file size" : "Dung lượng tối đa", "5 MB / file"],
      [lang === "en" ? "Batch upload limit" : "Số ảnh tối đa / lượt", `${MAX_FILES_PER_BATCH} files (concurrency ${UPLOAD_CONCURRENCY})`],
      [lang === "en" ? "Presigned URL TTL" : "Thời hạn Presigned URL", "300s (5 minutes)"],
      [lang === "en" ? "S3 Lifecycle" : "Vòng đời ảnh S3", "Auto-expire after 30 days"],
    ];

    fillKvList($("settingsAccountList"), accountRows);
    fillKvList($("settingsLimitsList"), limitRows);
  }

  function fillKvList(el, rows) {
    el.replaceChildren();
    for (const [k, v] of rows) {
      const row = document.createElement("div");
      row.className = "kv-row";
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      row.append(dt, dd);
      el.append(row);
    }
  }

  // ---------- Navigation, Localization & Shell State ----------
  function syncUrlState() {
    const url = new URL(location.href);
    if (currentView && currentView !== "overview") url.searchParams.set("view", currentView);
    else url.searchParams.delete("view");
    if (labelFilter) url.searchParams.set("label", labelFilter);
    else url.searchParams.delete("label");
    if (statusFilter) url.searchParams.set("status", statusFilter);
    else url.searchParams.delete("status");
    history.replaceState({}, "", url);
  }

  function restoreUrlState() {
    const url = new URL(location.href);
    const viewParam = (url.searchParams.get("view") || "overview").trim().toLowerCase();
    const labelParam = (url.searchParams.get("label") || "").trim();
    const statusParam = (url.searchParams.get("status") || "").trim().toUpperCase();

    currentView = VALID_VIEWS.has(viewParam) ? viewParam : "overview";
    labelFilter = labelParam;
    statusFilter = VALID_STATUSES.has(statusParam) ? statusParam : "";

    $("labelSearch").value = labelFilter;
    $("clearSearchBtn").classList.toggle("hidden", !labelFilter);
    for (const btn of $("statusPills").querySelectorAll(".seg-btn")) {
      btn.classList.toggle("active", (btn.dataset.status || "") === statusFilter);
    }
  }

  function navigate(view, updateUrl = true) {
    currentView = VALID_VIEWS.has(view) ? view : "overview";
    for (const panel of document.querySelectorAll(".view-panel")) {
      panel.classList.toggle("hidden", panel.dataset.view !== currentView);
    }
    for (const navBtn of document.querySelectorAll(".nav-item")) {
      navBtn.classList.toggle("active", navBtn.dataset.nav === currentView);
    }
    $("breadcrumbCurrent").textContent = t(`nav_${currentView}`);
    closeMobileSidebar();
    if (updateUrl) syncUrlState();

    if (currentView === "feed") {
      loadPublicFeed().catch((e) => showFeedMessage(e.message, true));
    } else if (currentView === "policy") {
      renderPolicy();
    }
  }

  function applyLanguage(nextLang) {
    lang = nextLang === "en" ? "en" : "vi";
    document.documentElement.lang = lang;
    for (const btn of document.querySelectorAll(".lang-btn")) {
      btn.classList.toggle("active", btn.dataset.lang === lang);
    }
    for (const el of document.querySelectorAll("[data-i18n]")) {
      const key = el.getAttribute("data-i18n");
      if (key && I18N[lang][key]) el.textContent = I18N[lang][key];
    }
    $("breadcrumbCurrent").textContent = t(`nav_${currentView}`);
    renderQueue();
    renderOverview(cachedUserItems, cachedUserSummary);
    renderPipeline(cachedUserItems, cachedUserSummary);
    renderGallery(cachedUserItems);
    renderPolicy();
    renderActivity(cachedUserItems);
    renderSettings();
    loadPublicFeed().catch(() => {});
  }

  function openMobileSidebar() {
    $("sidebar").classList.add("open");
    $("sidebarBackdrop").classList.remove("hidden");
  }

  function closeMobileSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarBackdrop").classList.add("hidden");
  }

  function renderShell() {
    const tok = currentToken();
    const isSignedIn = !!tok || previewMode;
    const canPreview = hasPlaceholderConfig();

    $("guest").classList.toggle("hidden", isSignedIn);
    $("app").classList.toggle("hidden", !isSignedIn);
    $("previewBtn").classList.toggle("hidden", !canPreview);
    $("heroPreviewBtn").classList.toggle("hidden", !canPreview);

    const email = previewMode
      ? "preview@imageguard.local"
      : (tok ? emailFromIdToken(tok.id_token) : "");
    $("userEmail").textContent = email || "—";
    $("userAvatar").textContent = (email.slice(0, 2) || "IG").toUpperCase();
    $("envModeText").textContent = previewMode ? "UI Preview" : "Live";
    $("liveDot").classList.toggle("preview", previewMode);
    $("userRoleText").textContent = previewMode
      ? (lang === "en" ? "Local UI Preview" : "Chế độ xem trước")
      : t("user_role");
  }

  function applyLabelFilter(value) {
    labelFilter = value.trim();
    $("clearSearchBtn").classList.toggle("hidden", !labelFilter);
    syncUrlState();
    loadImages().catch((e) => showVaultMessage(e.message, true));
  }

  function applyFeedLabelFilter(value) {
    feedLabelFilter = value.trim();
    $("clearFeedSearchBtn").classList.toggle("hidden", !feedLabelFilter);
    loadPublicFeed().catch((e) => showFeedMessage(e.message, true));
  }

  function showMessage(text, isError = false) {
    const el = $("message");
    el.textContent = text;
    el.classList.toggle("error", isError);
  }

  function showVaultMessage(text, isError = false) {
    const el = $("vaultMessage");
    el.textContent = text;
    el.classList.toggle("error", isError);
  }

  function showFeedMessage(text, isError = false) {
    const el = $("feedMessage");
    el.textContent = text;
    el.classList.toggle("error", isError);
  }

  function showGuestMessage(text, isError = false) {
    const el = $("guestMessage");
    el.textContent = text;
    el.classList.toggle("error", isError);
  }

  function showToast(text, variant = "info", durationMs = 3000) {
    const container = $("toastContainer");
    if (!container || !text) return;
    const toast = document.createElement("div");
    toast.className = `toast ${variant}`;
    toast.textContent = text;
    container.append(toast);

    setTimeout(() => {
      toast.classList.add("leaving");
      setTimeout(() => toast.remove(), 260);
    }, durationMs);
  }

  // ---------- Event Wiring ----------
  const GLOW_SELECTOR = ".kpi-card, .panel, .card-item, .pipeline-step, .policy-row, .stage-card";
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      let el = e.target instanceof Element ? e.target.closest(GLOW_SELECTOR) : null;
      while (el) {
        const rect = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${(e.clientX - rect.left).toFixed(1)}px`);
        el.style.setProperty("--my", `${(e.clientY - rect.top).toFixed(1)}px`);
        el = el.parentElement ? el.parentElement.closest(GLOW_SELECTOR) : null;
      }
    },
    { passive: true },
  );

  $("signupBtn").addEventListener("click", () => startAuthFlow("signup"));
  $("heroSignupBtn").addEventListener("click", () => startAuthFlow("signup"));
  $("loginBtn").addEventListener("click", () => startAuthFlow("login"));
  $("heroLoginBtn").addEventListener("click", () => startAuthFlow("login"));
  $("previewBtn").addEventListener("click", enterPreviewMode);
  $("heroPreviewBtn").addEventListener("click", enterPreviewMode);
  $("logoutBtn").addEventListener("click", logout);

  $("mobileMenuBtn").addEventListener("click", openMobileSidebar);
  $("sidebarBackdrop").addEventListener("click", closeMobileSidebar);
  $("newUploadCtaBtn").addEventListener("click", () => navigate("upload"));

  for (const btn of document.querySelectorAll(".nav-item[data-nav]")) {
    btn.addEventListener("click", () => navigate(btn.dataset.nav));
  }
  for (const btn of document.querySelectorAll("[data-jump]")) {
    btn.addEventListener("click", () => navigate(btn.dataset.jump));
  }
  for (const btn of document.querySelectorAll(".lang-btn[data-lang]")) {
    btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
  }

  const dropzone = $("dropzone");
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer && e.dataTransfer.files) {
      addFilesToQueue(e.dataTransfer.files);
    }
  });

  $("fileInput").addEventListener("change", (e) => {
    if (e.target.files) addFilesToQueue(e.target.files);
    e.target.value = "";
  });

  $("uploadBatchBtn").addEventListener("click", () => runBatchUpload(false));
  $("retryFailedBtn").addEventListener("click", () => runBatchUpload(true));
  $("clearDoneBtn").addEventListener("click", clearDoneItems);

  for (const id of ["refreshBtn", "ovRefreshBtn", "plRefreshBtn", "actRefreshBtn"]) {
    $(id).addEventListener("click", () => {
      loadImages().catch((e) => showVaultMessage(e.message, true));
    });
  }
  $("refreshFeedBtn").addEventListener("click", () => {
    loadPublicFeed().catch((e) => showFeedMessage(e.message, true));
  });
  $("refreshGuestFeedBtn").addEventListener("click", () => {
    loadPublicFeed().catch((e) => showGuestMessage(e.message, true));
  });

  $("globalSearch").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = e.target.value.trim();
      if (currentView === "feed") {
        $("feedSearch").value = val;
        applyFeedLabelFilter(val);
      } else {
        $("labelSearch").value = val;
        navigate("vault");
        applyLabelFilter(val);
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      if (!$("app").classList.contains("hidden")) {
        e.preventDefault();
        $("globalSearch").focus();
      }
    } else if (e.key === "Escape") {
      closeMobileSidebar();
    }
  });

  $("labelSearch").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const val = e.target.value;
    searchTimer = setTimeout(() => applyLabelFilter(val), 250);
  });
  $("clearSearchBtn").addEventListener("click", () => {
    $("labelSearch").value = "";
    applyLabelFilter("");
  });

  $("feedSearch").addEventListener("input", (e) => {
    clearTimeout(feedSearchTimer);
    const val = e.target.value;
    feedSearchTimer = setTimeout(() => applyFeedLabelFilter(val), 250);
  });
  $("clearFeedSearchBtn").addEventListener("click", () => {
    $("feedSearch").value = "";
    applyFeedLabelFilter("");
  });

  $("statusPills").addEventListener("click", (e) => {
    const pill = e.target.closest(".seg-btn");
    if (!pill) return;
    for (const el of $("statusPills").querySelectorAll(".seg-btn")) {
      el.classList.remove("active");
    }
    pill.classList.add("active");
    statusFilter = pill.dataset.status || "";
    syncUrlState();
    loadImages().catch((err) => showVaultMessage(err.message, true));
  });

  $("policySearch").addEventListener("input", (e) => {
    policyQuery = e.target.value;
    renderPolicy();
  });
  $("policyFilterPills").addEventListener("click", (e) => {
    const pill = e.target.closest(".seg-btn");
    if (!pill) return;
    for (const el of $("policyFilterPills").querySelectorAll(".seg-btn")) {
      el.classList.remove("active");
    }
    pill.classList.add("active");
    policyFilter = pill.dataset.pfilter || "all";
    renderPolicy();
  });

  window.addEventListener("beforeunload", (e) => {
    if (isUploading) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  (async () => {
    await handleCallback();
    restoreUrlState();
    if (!currentToken() && hasPlaceholderConfig() && safeStorage.get("ig_ui_preview") === "1") {
      previewMode = true;
    }
    renderShell();
    renderPolicy();
    if (currentToken() || previewMode) {
      navigate(currentView, false);
      loadImages().catch((e) => showVaultMessage(e.message, true));
    } else {
      loadPublicFeed().catch((e) => showGuestMessage(e.message, true));
    }
  })();
})();
