(async () => {
  const s = await getSettings();
  const st = await getState("");      // Facebook
  const stTh = await getState("th_"); // Threads
  const $ = (id) => document.getElementById(id);
  $("enabled").checked = s.enabled;
  $("enabled").onchange = () => saveSettings({ enabled: $("enabled").checked });
  s.keywords.forEach((k) => { const o = document.createElement("option"); o.textContent = k; $("kw").appendChild(o); });
  $("searchAll").onclick = () => {
    if (!s.keywords.length) return;
    const site = $("site").value;
    chrome.runtime.sendMessage({ type: "fca-search", site: site === "reels" ? "facebook" : site, searchType: site === "reels" ? "reels" : "posts", quote: s.quoteSearch, keywords: s.keywords, recent: s.sortRecent && s.sortBy !== "engagement" }, () => void chrome.runtime.lastError);
  };
  $("search").onclick = () => {
    const q = $("kw").value;
    if (q) chrome.tabs.create({ url: searchUrlFor($("site").value === "reels" ? "facebook" : $("site").value, q, s.sortRecent && s.sortBy !== "engagement", s.quoteSearch, $("site").value === "reels" ? "reels" : "posts") });
  };
  const left = cooldownLeft(s, st);
  $("stats").textContent = `Hôm nay — Facebook: ${st.countToday}/${s.maxPerDay}, Threads: ${stTh.countToday}/${s.maxPerDay} bình luận. ` +
    (left === -1 ? "Facebook đã đạt giới hạn." : left > 0 ? `Facebook: lần tiếp theo sau ${Math.ceil(left / 60000)} phút.` : "");
  // Kiểm tra plugin có đang chạy trên tab hiện tại không
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const isFb = tab && /^https:\/\/([a-z0-9-]+\.)*(facebook\.com|threads\.com|threads\.net)\//.test(tab.url || "");
  if (tab && /threads\.(com|net)/.test(tab.url || "")) $("site").value = "threads";
  else if (s.searchType === "reels") $("site").value = "reels";
  const ping = () => new Promise((r) => chrome.tabs.sendMessage(tab.id, { type: "fca-ping" }, (res) => { void chrome.runtime.lastError; r(!!(res && res.ok)); }));
  async function diag() {
    if (!isFb) { $("diag").textContent = "⚠️ Tab hiện tại không phải Facebook / Threads. Hãy mở facebook.com hoặc threads.com rồi bấm lại biểu tượng plugin."; $("show").disabled = true; return; }
    $("diag").textContent = (await ping()) ? "✅ Plugin đang chạy trên tab này." : "⚠️ Plugin chưa chạy trên tab này. Bấm nút bên dưới hoặc nhấn F5.";
  }
  $("show").onclick = async () => {
    await saveSettings({ enabled: true }); $("enabled").checked = true;
    if (!(await ping())) {
      try {
        await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["content.css"] });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["shared.js", "content.js"] });
      } catch (e) { $("diag").textContent = "❌ Không chạy được: " + e.message; return; }
    } else {
      chrome.tabs.sendMessage(tab.id, { type: "fca-show" }, () => void chrome.runtime.lastError);
    }
    setTimeout(diag, 500);
  };
  diag();

  // Phiên bản & kiểm tra bản mới trên GitHub
  const cur = chrome.runtime.getManifest().version;
  $("ver").textContent = "v" + cur;
  $("reload").onclick = () => chrome.runtime.reload();
  const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
  fetch("https://raw.githubusercontent.com/dzone-source/aff-shopee/HEAD/extension/manifest.json", { cache: "no-store" })
    .then((r) => r.json())
    .then((m) => {
      if (newer(m.version, cur)) {
        $("upd").innerHTML = `<div style="background:#fff3cd;border:1px solid #f5a623;border-radius:6px;padding:6px 8px;color:#222">
          <b>🆕 Có bản mới v${m.version}</b> (đang dùng v${cur})<br>
          1. Mở thư mục plugin (dòng "Loaded from / Đã tải từ" trong chrome://extensions)<br>
          2. Bấm đúp <b>update.bat</b>, chờ báo THANH CONG<br>
          3. Bấm nút <b>🔄 Tải lại plugin</b> bên dưới</div>`;
      } else {
        $("upd").textContent = "✅ Đang dùng bản mới nhất.";
      }
    })
    .catch(() => { $("upd").textContent = ""; });
  $("opts").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
})();
