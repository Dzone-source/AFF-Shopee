(async () => {
  const s = await getSettings();
  const st = await getState();
  const $ = (id) => document.getElementById(id);
  $("enabled").checked = s.enabled;
  $("enabled").onchange = () => saveSettings({ enabled: $("enabled").checked });
  s.keywords.forEach((k) => { const o = document.createElement("option"); o.textContent = k; $("kw").appendChild(o); });
  $("search").onclick = () => {
    const q = $("kw").value;
    if (q) chrome.tabs.create({ url: "https://www.facebook.com/search/posts/?q=" + encodeURIComponent(q) });
  };
  const left = cooldownLeft(s, st);
  $("stats").textContent = `Hôm nay: ${st.countToday}/${s.maxPerDay} bình luận. ` +
    (left === -1 ? "Đã đạt giới hạn." : left > 0 ? `Lần tiếp theo sau ${Math.ceil(left / 60000)} phút.` : "Sẵn sàng.");
  $("opts").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
})();
