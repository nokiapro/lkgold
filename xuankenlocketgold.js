/*
 * Locket Gold — script mở khoá (bản 2.0)
 * Tương thích: Quantumult X / Surge / Loon / Stash / Shadowrocket
 * Chỉ can thiệp đúng API RevenueCat, mọi request khác đi nguyên vẹn.
 *
 * ------------------------------------------------------------------
 * CẤU HÌNH NHANH
 * ------------------------------------------------------------------
 * Quantumult X ([rewrite_local] + [mitm]):
 *   ^https://api\.revenuecat\.com/v1/(subscribers|receipts|offerings) url script-response-body locket-gold.js
 *   hostname = api.revenuecat.com
 *
 * Surge ([Script] + [MITM]):
 *   LocketGold = type=http-response, pattern=^https://api\.revenuecat\.com/v1/(subscribers|receipts|offerings), requires-body=1, max-size=0, script-path=locket-gold.js
 *   hostname = %APPEND% api.revenuecat.com
 *
 * Loon ([Script] + [MITM]):
 *   http-response ^https://api\.revenuecat\.com/v1/(subscribers|receipts|offerings) script-path=locket-gold.js, requires-body=true, max-size=0, tag=LocketGold
 *   hostname = api.revenuecat.com
 *
 * Stash (yaml):
 *   http:
 *     - match: ^https://api\.revenuecat\.com/v1/(subscribers|receipts|offerings)
 *       name: LocketGold
 *       type: response
 *       require-body: true
 *       max-size: 0
 *       script-path: ./scripts/locket-gold.js
 *   mitm:
 *     - api.revenuecat.com
 * ------------------------------------------------------------------
 */

// ================== CONFIG ==================
const CFG = {
  // Gói thuê bao chính (đang bán trên App Store)
  productId: "com.locket02.premium.yearly",

  // Khai thêm các gói phụ — để bảng giá / màn hình mua trong app cũng hiểu là đã mua
  extraProducts: [
    "com.locket02.premium.monthly",
    "com.locket02.premium.weekly",
    "com.locket02.premium.lifetime"
  ],

  // Các entitlement sẽ được "kích hoạt". App hỏi tên nào cũng có.
  entitlements: [
    "Gold",
    "Locket Gold",
    "vip+watch_vip",
    "locket_gold",
    "locketgold",
    "premium",
    "pro"
  ],

  expires: "2099-12-18T01:04:17Z",        // hạn dùng
  purchaseDate: "2026-01-01T00:00:00Z",    // ngày mua
  store: "app_store",
  ownershipType: "PURCHASED",

  // Chỉ chạy trên các host/đường dẫn này (an toàn, không phá app khác)
  urlFilter: /^https?:\/\/api\.revenuecat\.com\/v1\/(subscribers|receipts|offerings|purchases)/i,

  // Chữ ký hiển thị trong JSON trả về (để "" nếu không muốn)
  signature: "Locket Gold unlocked",

  // Bật true nếu muốn xem log trong app proxy
  debug: false,

  // Tự đồng bộ request_date_ms / last_seen theo giờ máy -> app không thấy dữ liệu "cũ"
  syncClock: true
};
// ============================================

(function () {
  const log = function () {
    if (!CFG.debug) return;
    try {
      console.log.apply(console, ["[LocketGold]"].concat([].slice.call(arguments)));
    } catch (e) {}
  };

  // Trả lại response (obj = null -> giữ nguyên bản gốc của app)
  const finish = function (obj) {
    try {
      if (obj === null || obj === undefined) $done({});
      else $done({ body: JSON.stringify(obj) });
    } catch (e) {
      try { $done({}); } catch (e2) {}
    }
  };

  const nowISO = function () {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  };

  try {
    // ---------- 1. Lọc URL ----------
    const reqUrl =
      typeof $request !== "undefined" && $request && $request.url
        ? String($request.url)
        : "";
    if (!reqUrl || !CFG.urlFilter.test(reqUrl)) {
      log("bỏ qua url", reqUrl);
      return finish(null);
    }

    // ---------- 2. Body rỗng / HTTP lỗi -> trả nguyên bản ----------
    const resp = typeof $response !== "undefined" && $response ? $response : null;
    if (!resp || !resp.body) {
      log("không có body");
      return finish(null);
    }

    // Quantumult X dùng statusCode, Surge/Loon dùng status -> đọc cả hai
    const code = Number(resp.status || resp.statusCode || 0);
    if (code && (code < 200 || code > 299)) {
      log("HTTP", code, "bỏ qua");
      return finish(null);
    }

    let data;
    try {
      data = JSON.parse(resp.body);
    } catch (e) {
      log("body không phải JSON, bỏ qua");
      return finish(null);
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return finish(null);
    }

    // ---------- 3. Nhận cả 2 kiểu response của RevenueCat v1 ----------
    // GET  /v1/subscribers/{id}  -> { subscriber: {...} }
    // POST /v1/receipts          -> { customer:   {...} }
    let rootKey = null;
    if (data.subscriber && typeof data.subscriber === "object") rootKey = "subscriber";
    else if (data.customer && typeof data.customer === "object") rootKey = "customer";

    if (!rootKey) {
      // /v1/offerings và các response khác: để nguyên, không đụng vào
      log("không thấy subscriber/customer, bỏ qua");
      return finish(null);
    }

    const root = data[rootKey];
    root.subscriptions = root.subscriptions || {};
    root.entitlements = root.entitlements || {};
    root.non_subscriptions = root.non_subscriptions || {};

    // ---------- 4. Đồng bộ mốc thời gian ----------
    if (CFG.syncClock) {
      root.first_seen = root.first_seen || CFG.purchaseDate;
      root.last_seen = nowISO();
      if (typeof data.request_date_ms === "number") data.request_date_ms = Date.now();
      if (typeof data.request_date === "string") data.request_date = nowISO();
    }

    // ---------- 5. Object thuê bao ----------
    const subEntry = function () {
      return {
        billing_issues_detected_at: null,
        expires_date: CFG.expires,
        grace_period_expires_date: null,
        is_sandbox: false,
        original_purchase_date: CFG.purchaseDate,
        ownership_type: CFG.ownershipType,
        period_type: "normal",
        purchase_date: CFG.purchaseDate,
        store: CFG.store,
        unsubscribe_detected_at: null,
        auto_resume_date: null,
        refunded_at: null
      };
    };

    const entEntry = function (pid) {
      return {
        expires_date: CFG.expires,
        grace_period_expires_date: null,
        product_identifier: pid || CFG.productId,
        purchase_date: CFG.purchaseDate
      };
    };

    // ---------- 6. Bơm gói chính + gói phụ ----------
    const pids = [CFG.productId].concat(CFG.extraProducts || []);
    pids.forEach(function (pid) {
      if (!pid) return;
      const old = root.subscriptions[pid];
      // giữ nguyên các field app đã trả về (nếu có), chỉ ghi đè phần cần thiết
      root.subscriptions[pid] = Object.assign({}, subEntry(), old || {}, {
        expires_date: CFG.expires,
        grace_period_expires_date: null,
        unsubscribe_detected_at: null,
        billing_issues_detected_at: null,
        refunded_at: null,
        is_sandbox: false,
        ownership_type: CFG.ownershipType,
        store: CFG.store
      });
    });

    // ---------- 7. Bơm toàn bộ entitlement ----------
    (CFG.entitlements || []).forEach(function (name) {
      if (!name) return;
      const old = root.entitlements[name];
      const pid = old && old.product_identifier ? old.product_identifier : CFG.productId;
      root.entitlements[name] = entEntry(pid);
    });

    // ---------- 8. Chữ ký ----------
    if (CFG.signature) data.Attention = CFG.signature;

    log("đã bơm Gold cho", rootKey, "-", Object.keys(root.entitlements).length, "entitlement");
    return finish(data);
  } catch (err) {
    // Bất kỳ lỗi gì cũng không được làm treo request của app
    log("lỗi:", err && err.message);
    return finish(null);
  }
})();
