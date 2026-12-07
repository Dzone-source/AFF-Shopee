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
  batchDelaySeconds: 60,   // khoảng cách giữa 2 bình luận trong một đợt (giây)
  minIntervalMinutes: 30,  // nghỉ tối thiểu giữa 2 đợt (phút)
  maxPerDay: 10,           // tối đa số bình luận mỗi ngày
  skipCommented: true,     // bỏ qua bài đã bình luận
  sortRecent: true         // tự chuyển sang "Bài viết gần đây" (tìm kiếm) / "Mới nhất" (nhóm)
};

// Bộ lọc "Bài viết gần đây" của trang tìm kiếm Facebook: base64 của {"recent_posts:0":"{\"name\":\"recent_posts\",\"args\":\"\"}"}
var RECENT_FILTER = "eyJyZWNlbnRfcG9zdHM6MCI6IntcIm5hbWVcIjpcInJlY2VudF9wb3N0c1wiLFwiYXJnc1wiOlwiXCJ9In0=";
function searchPostsUrl(q, recent) {
  return "https://www.facebook.com/search/posts/?q=" + encodeURIComponent(q) +
    (recent ? "&filters=" + encodeURIComponent(RECENT_FILTER) : "");
}

var STATE_DEFAULT = { lastCommentAt: 0, day: "", countToday: 0, commentedIds: [] };

function getSettings() {
  return new Promise((r) => chrome.storage.sync.get(DEFAULT_SETTINGS, r));
}
function saveSettings(s) {
  return new Promise((r) => chrome.storage.sync.set(s, r));
}
function todayKey() {
  return new Date().toISOString().slice(0, 10);
}
async function getState() {
  const st = await new Promise((r) => chrome.storage.local.get(STATE_DEFAULT, r));
  if (st.day !== todayKey()) { st.day = todayKey(); st.countToday = 0; }
  return st;
}
function saveState(st) {
  return new Promise((r) => chrome.storage.local.set(st, r));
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
  const wait = state.lastCommentAt + settings.minIntervalMinutes * 60000 - Date.now();
  return Math.max(0, wait);
}
