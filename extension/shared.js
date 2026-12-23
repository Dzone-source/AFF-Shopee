// Dùng chung cho content script, popup và trang cài đặt.
var DEFAULT_SETTINGS = {
  enabled: true,
  keywords: ["review", "tìm mua", "xin link"],
  excludeKeywords: [],
  templates: [
    "{Chào|Hi} bạn, mình {thấy|đọc} bài này hay quá! {Tham khảo thêm|Xem thêm} nhé 😊",
    "{Cảm ơn|Thanks} bạn đã chia sẻ {thông tin|kinh nghiệm} hữu ích!"
  ],
  batchSize: 5,            // số bài bình luận mỗi đợt (1 lần bấm)
  batchDelaySeconds: 300,  // khoảng cách giữa 2 bình luận trong một đợt (giây) — mặc định 5 phút
  minIntervalMinutes: 30,  // nghỉ tối thiểu giữa 2 đợt (phút)
  maxPerDay: 10,           // tối đa số bình luận mỗi ngày
  skipCommented: true,     // (cũ, không dùng nữa)
  recommentOld: false,     // true = bình luận cả bài đã bình luận ở lần trước (chỉ tránh 2 lần trong cùng tab)
  exactKeywords: [],       // nếu có: bài PHẢI chứa nguyên văn một trong các cụm này mới được bình luận
  requireKeyword: true,    // tắt = không lọc từ khoá, bình luận mọi bài / reel
  exactMatch: true,        // chỉ bình luận bài chứa NGUYÊN cụm từ khoá
  autoScroll: true,        // tự cuộn tải bài khi chưa đủ bài cho một đợt
  sortBy: "recent",        // "recent": mới nhất trước | "engagement": tương tác cao nhất trước
  minReactions: 0,         // lọc: tối thiểu lượt cảm xúc (0 = không lọc)
  minComments: 0,          // lọc: tối thiểu bình luận
  minShares: 0,            // lọc: tối thiểu lượt chia sẻ
  searchType: "posts",     // Facebook: tìm "posts" (bài viết) hay "reels"
  quoteSearch: false,      // tìm cụm từ trong ngoặc kép ("mất xe") để kết quả tìm kiếm sát hơn
  autoNextKeyword: true,   // hết bài khớp ở từ khoá này -> tự mở tìm kiếm từ khoá tiếp theo (trong cùng lần chạy)
  sortRecent: true         // tự chuyển sang "Bài viết gần đây" (tìm kiếm) / "Mới nhất" (nhóm)
};

// Bộ lọc "Bài viết gần đây" của trang tìm kiếm Facebook: base64 của {"recent_posts:0":"{\"name\":\"recent_posts\",\"args\":\"\"}"}
var RECENT_FILTER = "eyJyZWNlbnRfcG9zdHM6MCI6IntcIm5hbWVcIjpcInJlY2VudF9wb3N0c1wiLFwiYXJnc1wiOlwiXCJ9In0=";
function searchPostsUrl(q, recent) {
  return "https://www.facebook.com/search/posts/?q=" + encodeURIComponent(q) +
    (recent ? "&filters=" + encodeURIComponent(RECENT_FILTER) : "");
}

// Tìm kiếm trên Threads: tab "Gần đây" (filter=recent) hoặc "Hàng đầu".
function threadsSearchUrl(q, recent) {
  return "https://www.threads.com/search?q=" + encodeURIComponent(q) + "&serp_type=default" + (recent ? "&filter=recent" : "");
}
// Tìm Reels trên Facebook: dùng trang tìm kiếm Video (reel hiện trong kết quả video).
// (Đường dẫn /search/reels/ không có trên bản web -> Facebook báo "không xem được nội dung này".)
function searchReelsUrl(q) {
  return "https://www.facebook.com/search/videos/?q=" + encodeURIComponent(q);
}
function searchUrlFor(site, q, recent, quote, type) {
  if (quote && q && !/^".*"$/.test(q)) q = '"' + q + '"';
  if (site === "threads") return threadsSearchUrl(q, recent);
  return type === "reels" ? searchReelsUrl(q) : searchPostsUrl(q, recent);
}

// batchRemaining: số bài còn lại của đợt dừng giữa chừng (được chạy tiếp ngay, không phải chờ nghỉ).
// lastBatchAt: lúc đợt gần nhất chạy ĐỦ số bài -> tính thời gian nghỉ giữa 2 đợt.
// "mất xe, bị trộm xe" hoặc mỗi dòng một từ -> ["mất xe", "bị trộm xe"]
function parseKeywords(str) {
  return [...new Set(String(str || "").split(/[,\n;]/).map((x) => x.trim()).filter(Boolean))];
}

// "1,2K" -> 1200, "3,4 N" -> 3400, "1,5 Tr" -> 1500000, "2M" -> 2000000, "1.234" -> 1234
function parseCount(str) {
  const m = String(str || "").replace(/\u00a0/g, " ").match(/(\d[\d.,]*)\s*(k|n|nghìn|ngàn|tr|triệu|m|b|tỷ)?(?![\p{L}])/iu);
  if (!m) return null;
  const unit = (m[2] || "").toLowerCase();
  const mult = { k: 1e3, n: 1e3, "nghìn": 1e3, "ngàn": 1e3, tr: 1e6, "triệu": 1e6, m: 1e6, b: 1e9, "tỷ": 1e9 }[unit] || 1;
  let num = m[1];
  if (mult > 1) num = parseFloat(num.replace(",", "."));       // 1,2K -> 1.2
  else num = parseInt(num.replace(/[.,]/g, ""), 10);           // 1.234 -> 1234
  return isNaN(num) ? null : Math.round(num * mult);
}
function fmtDelay(sec) {
  return sec >= 60 ? (Math.round(sec / 6) / 10).toString().replace(/\.0$/, "") + " phút" : sec + "s";
}
function fmtCount(n) {
  if (n == null) return "?";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "Tr";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}

var STATE_DEFAULT = { lastCommentAt: 0, lastBatchAt: 0, batchRemaining: 0, day: "", countToday: 0, pendingToday: 0, hiddenToday: 0, commentedIds: [] };

function getSettings() {
  return new Promise((r) => chrome.storage.sync.get(DEFAULT_SETTINGS, r));
}
function saveSettings(s) {
  return new Promise((r) => chrome.storage.sync.set(s, r));
}
function todayKey() {
  return new Date().toISOString().slice(0, 10);
}
// Mỗi trang (Facebook / Threads) có bộ đếm, danh sách bài đã bình luận riêng.
// Facebook dùng khoá gốc (giữ dữ liệu cũ), Threads dùng tiền tố "th_".
var STATE_NS = typeof STATE_NS === "string" ? STATE_NS : ""; // giữ giá trị nếu shared.js được nạp lại vào tab
async function getState(ns = STATE_NS) {
  const defs = {};
  for (const k in STATE_DEFAULT) defs[ns + k] = STATE_DEFAULT[k];
  const raw = await new Promise((r) => chrome.storage.local.get(defs, r));
  const st = {};
  for (const k in STATE_DEFAULT) st[k] = raw[ns + k];
  if (st.day !== todayKey()) { st.day = todayKey(); st.countToday = 0; st.pendingToday = 0; st.hiddenToday = 0; }
  return st;
}
function saveState(st, ns = STATE_NS) {
  const o = {};
  for (const k in STATE_DEFAULT) if (k in st) o[ns + k] = st[k];
  return new Promise((r) => chrome.storage.local.set(o, r));
}

// Spintax: "{a|b|c}" -> chọn ngẫu nhiên, hỗ trợ lồng nhau.
function spin(text) {
  const re = /\{([^{}]*)\}/;
  let m;
  while ((m = text.match(re))) {
    const opts = m[1].split("|");
    text = text.replace(m[0], opts[Math.floor(Math.random() * opts.length)]);
  }
  return text;
}

// Trả về số ms còn phải chờ (0 nếu được phép), hoặc -1 nếu đã đạt giới hạn ngày.
function cooldownLeft(settings, state) {
  if (state.countToday >= settings.maxPerDay) return -1;
  // Luôn cách bình luận trước ít nhất "Cách nhau (giây)".
  let until = (state.lastCommentAt || 0) + settings.batchDelaySeconds * 1000;
  // Chỉ phải nghỉ giữa 2 đợt khi đợt trước đã chạy đủ (không còn bài dở).
  if (!(state.batchRemaining > 0)) until = Math.max(until, (state.lastBatchAt || 0) + settings.minIntervalMinutes * 60000);
  return Math.max(0, until - Date.now());
}
