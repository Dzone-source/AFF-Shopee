// Chạy trong trang Facebook: tìm bài khớp từ khoá, hiện bảng nổi ở góc phải,
// bấm "Điền & gửi" để điền bình luận từ mẫu và tự nhấn Enter.
(() => {
  let settings = null;
  const matches = new Map(); // id -> { el, kw, snippet, done }
  let sending = false;

  // ---------- Tìm khung bài viết (Facebook đổi DOM thường xuyên nên dùng nhiều selector) ----------
  const POST_SEL = [
    'div[aria-posinset]',
    'div[data-pagelet^="FeedUnit"]',
    'div[role="feed"] > div',
    'div[role="article"]'
  ].join(",");

  function isComment(el) {
    const l = (el.getAttribute("aria-label") || "").toLowerCase();
    return /^(comment|reply|bình luận|phản hồi|trả lời)/.test(l);
  }

  function findPosts() {
    const all = [...document.querySelectorAll(POST_SEL)];
    return all.filter((el) => {
      if (isComment(el)) return false;
      if (el.closest("#fca-panel")) return false;
      const parent = el.parentElement && el.parentElement.closest(POST_SEL);
      return !parent; // chỉ lấy khung ngoài cùng
    });
  }

  const idOf = new WeakMap();
  function postId(el) {
    if (idOf.has(el)) return idOf.get(el);
    const id = computeId(el);
    idOf.set(el, id);
    return id;
  }
  function computeId(el) {
    const a = el.querySelector('a[href*="/posts/"], a[href*="story_fbid"], a[href*="/permalink/"], a[href*="/videos/"], a[href*="/reel/"]');
    if (a) {
      try {
        const u = new URL(a.href);
        return u.pathname + (u.searchParams.get("story_fbid") || "");
      } catch (_) {}
    }
    return "t:" + (el.innerText || "").replace(/\s+/g, " ").slice(0, 160);
  }

  function matchKeyword(text) {
    const t = text.toLowerCase();
    if (settings.excludeKeywords.some((k) => k && t.includes(k.toLowerCase()))) return null;
    return settings.keywords.find((k) => k && t.includes(k.toLowerCase())) || null;
  }

  // ---------- Thao tác bình luận ----------
  const BOX_SEL = 'div[contenteditable="true"][role="textbox"]';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);

  async function waitFor(fn, timeout = 5000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(150);
    }
    return null;
  }

  function openCommentBox(post) {
    const btn = [...post.querySelectorAll('[role="button"], [aria-label]')].find((el) => {
      const l = (el.getAttribute("aria-label") || el.textContent || "").trim().toLowerCase();
      return /^(bình luận|viết bình luận|comment|leave a comment|write a comment)/.test(l);
    });
    if (btn) btn.click();
    return !!btn;
  }

  function findBox(post) {
    const inPost = post.querySelector(BOX_SEL);
    if (inPost) return inPost;
    const dlg = [...document.querySelectorAll('div[role="dialog"]')].pop();
    return dlg ? dlg.querySelector(BOX_SEL) : null;
  }

  function pressEnter(box) {
    const opts = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    box.dispatchEvent(new KeyboardEvent("keydown", opts));
    box.dispatchEvent(new KeyboardEvent("keypress", opts));
    box.dispatchEvent(new KeyboardEvent("keyup", opts));
  }

  function clickSubmitNear(box) {
    const scope = box.closest("form") || box.parentElement?.parentElement?.parentElement || document;
    const btn = [...scope.querySelectorAll('[role="button"][aria-label], button[aria-label]')].find((b) =>
      /^(bình luận|đăng|gửi|comment|post|submit)$/i.test((b.getAttribute("aria-label") || "").trim()) &&
      b.getAttribute("aria-disabled") !== "true"
    );
    if (btn) btn.click();
    return !!btn;
  }

  async function fillAndSend(id) {
    const m = matches.get(id);
    if (!m || m.done || sending) return;
    const state = await getState();
    const left = cooldownLeft(settings, state);
    if (left === -1) return setStatus(`Đã đạt giới hạn ${settings.maxPerDay} bình luận hôm nay.`);
    if (left > 0) return setStatus(`Chưa tới lượt, chờ thêm ${fmt(left)}.`);
    if (!settings.templates.length) return setStatus("Chưa có mẫu bình luận. Mở Cài đặt để thêm.");
    if (!document.contains(m.el)) return setStatus("Bài viết đã bị cuộn mất khỏi trang, hãy cuộn lại tới bài đó.");

    sending = true;
    try {
      m.el.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(rand(600, 1200));

      let box = findBox(m.el);
      if (!box) { openCommentBox(m.el); box = await waitFor(() => findBox(m.el)); }
      if (!box) return setStatus("Không tìm thấy ô bình luận. Hãy mở ô bình luận thủ công rồi bấm lại.");

      const text = spin(settings.templates[Math.floor(Math.random() * settings.templates.length)]);
      box.focus();
      await sleep(rand(300, 700));
      document.execCommand("selectAll", false, null);
      document.execCommand("insertText", false, text);
      setStatus("Đã điền, đang gửi…");
      await sleep(rand(1200, 2500));

      const before = box.innerText.trim();
      pressEnter(box);
      await sleep(1200);
      if (document.contains(box) && box.innerText.trim() === before && before) {
        clickSubmitNear(box);
        await sleep(1200);
      }
      const sent = !document.contains(box) || box.innerText.trim() === "";
      if (!sent) return setStatus("Đã điền nhưng có vẻ chưa gửi được. Hãy nhấn Enter thủ công.");

      state.lastCommentAt = Date.now();
      state.countToday += 1;
      state.commentedIds = [...state.commentedIds.slice(-1999), id];
      await saveState(state);
      m.done = true;
      setStatus(`Đã gửi: "${text.slice(0, 60)}"`);
    } finally {
      sending = false;
      render();
    }
  }

  // ---------- Bảng nổi ----------
  let panel, listEl, statusEl, headEl;
  const fmt = (ms) => (ms >= 60000 ? Math.ceil(ms / 60000) + " phút" : Math.ceil(ms / 1000) + "s");

  function buildPanel() {
    panel = document.createElement("div");
    panel.id = "fca-panel";
    panel.innerHTML = `
      <div class="fca-head"><b>💬 Comment Assistant</b><span class="fca-toggle">–</span></div>
      <div class="fca-body">
        <div class="fca-info"></div>
        <div class="fca-list"></div>
        <div class="fca-status"></div>
      </div>`;
    document.body.appendChild(panel);
    listEl = panel.querySelector(".fca-list");
    statusEl = panel.querySelector(".fca-status");
    headEl = panel.querySelector(".fca-info");
    panel.querySelector(".fca-toggle").onclick = () => panel.classList.toggle("fca-min");
  }

  function setStatus(t) { if (statusEl) statusEl.textContent = t; }

  async function render() {
    if (!panel) return;
    panel.style.display = settings.enabled ? "" : "none";
    const state = await getState();
    const left = cooldownLeft(settings, state);
    const ready = left === 0 && !sending;
    headEl.textContent = `Hôm nay ${state.countToday}/${settings.maxPerDay} · ` +
      (left === -1 ? "đã đạt giới hạn" : left > 0 ? `lượt tiếp sau ${fmt(left)}` : "sẵn sàng") +
      ` · ${matches.size} bài khớp`;

    const items = [...matches.entries()].filter(([, m]) => document.contains(m.el) || m.done).slice(-30).reverse();
    if (!items.length) {
      listEl.innerHTML = `<div class="fca-empty">Chưa thấy bài nào chứa từ khoá (${settings.keywords.join(", ") || "chưa đặt từ khoá"}). Hãy cuộn trang hoặc dùng nút "Tìm bài" trong popup.</div>`;
      return;
    }
    listEl.innerHTML = "";
    for (const [id, m] of items) {
      const row = document.createElement("div");
      row.className = "fca-item" + (m.done ? " fca-done" : "");
      row.innerHTML = `<div class="fca-snip"></div><div class="fca-actions">
        <button class="fca-go">Xem</button><button class="fca-send"></button></div>`;
      row.querySelector(".fca-snip").textContent = `[${m.kw}] ${m.snippet}`;
      const send = row.querySelector(".fca-send");
      send.textContent = m.done ? "Đã gửi ✓" : "Điền & gửi";
      send.disabled = m.done || !ready;
      send.onclick = () => fillAndSend(id);
      row.querySelector(".fca-go").onclick = () => m.el.scrollIntoView({ behavior: "smooth", block: "center" });
      listEl.appendChild(row);
    }
  }

  // ---------- Quét ----------
  async function scan() {
    if (!settings || !settings.enabled) return render();
    const state = await getState();
    for (const el of findPosts()) {
      const text = el.innerText || "";
      if (text.length < 20) continue;
      const kw = matchKeyword(text);
      if (!kw) continue;
      el.classList.add("fca-match");
      const id = postId(el);
      if (matches.has(id)) { matches.get(id).el = el; continue; }
      if (settings.skipCommented && state.commentedIds.includes(id)) continue;
      const snippet = text.replace(/\s+/g, " ").slice(0, 90);
      matches.set(id, { el, kw, snippet, done: false });
    }
    render();
  }

  async function init() {
    settings = await getSettings();
    buildPanel();
    chrome.storage.onChanged.addListener(async () => { settings = await getSettings(); matches.clear(); scan(); });
    let t = null;
    new MutationObserver((muts) => {
      if (muts.every((m) => panel.contains(m.target))) return;
      clearTimeout(t); t = setTimeout(scan, 700);
    }).observe(document.body, { childList: true, subtree: true });
    setInterval(render, 1000);
    scan();
  }

  init();
})();
