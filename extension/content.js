// Chạy trong trang Facebook: tìm bài khớp từ khoá, hiện bảng nổi ở góc phải,
// bấm "Điền & gửi" để điền bình luận từ mẫu và tự nhấn Enter.
(() => {
  if (window.__fcaLoaded) { window.__fcaShow && window.__fcaShow(); return; }
  window.__fcaLoaded = true;
  console.log("[FB Comment Assistant] đã chạy trên", location.href);
  let settings = { ...DEFAULT_SETTINGS };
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

  // Ở trang tìm kiếm (/search/...?q=...), dùng luôn từ khoá đang tìm.
  function searchKeyword() {
    if (!location.pathname.startsWith("/search")) return null;
    const q = new URLSearchParams(location.search).get("q");
    return q ? q.trim() : null;
  }
  function activeKeywords() {
    const q = searchKeyword();
    return q ? [q, ...settings.keywords] : settings.keywords;
  }

  function matchKeyword(text) {
    const t = text.toLowerCase();
    if (settings.excludeKeywords.some((k) => k && t.includes(k.toLowerCase()))) return null;
    const found = activeKeywords().find((k) => k && t.includes(k.toLowerCase()));
    if (found) return found;
    // Kết quả tìm kiếm của Facebook có thể không chứa nguyên cụm từ: coi mọi bài ở trang tìm kiếm là khớp.
    return searchKeyword();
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
    render();
    try {
      m.el.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(rand(600, 1200));

      let box = findBox(m.el);
      if (!box) { openCommentBox(m.el); box = await waitFor(() => findBox(m.el)); }
      if (!box) return setStatus("Không tìm thấy ô bình luận. Hãy mở ô bình luận thủ công rồi bấm lại.");

      const pick = tplSel && +tplSel.value >= 0 && settings.templates[+tplSel.value];
      const text = spin(pick || settings.templates[Math.floor(Math.random() * settings.templates.length)]);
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

  // ---------- Cửa sổ nổi ----------
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} }
  };
  let panel, listEl, statusEl, infoEl, bigBtn, tplSel;
  const fmt = (ms) => (ms >= 60000 ? Math.ceil(ms / 60000) + " phút" : Math.ceil(ms / 1000) + "s");

  function buildPanel() {
    panel = document.createElement("div");
    panel.id = "fca-panel";
    panel.innerHTML = `
      <div class="fca-head" title="Kéo để di chuyển">
        <b>💬 Comment Assistant</b>
        <span><span class="fca-btn-ico fca-toggle" title="Thu nhỏ">–</span></span>
      </div>
      <div class="fca-body">
        <div class="fca-info"></div>
        <select class="fca-tpl" title="Chọn mẫu bình luận"></select>
        <button class="fca-big">▶ Điền & gửi bình luận</button>
        <div class="fca-status"></div>
        <div class="fca-sub">Bài khớp từ khoá:</div>
        <div class="fca-list"></div>
      </div>
      <div class="fca-bubble" title="Mở Comment Assistant">💬</div>`;
    document.body.appendChild(panel);
    listEl = panel.querySelector(".fca-list");
    statusEl = panel.querySelector(".fca-status");
    infoEl = panel.querySelector(".fca-info");
    bigBtn = panel.querySelector(".fca-big");
    tplSel = panel.querySelector(".fca-tpl");

    bigBtn.onclick = () => sendNext();
    panel.querySelector(".fca-toggle").onclick = () => setMin(true);
    panel.querySelector(".fca-bubble").onclick = () => setMin(false);
    if (ls.get("fca-min") === "1") panel.classList.add("fca-min");
    fillTemplates();
    makeDraggable(panel, panel.querySelector(".fca-head"));
  }

  function setMin(v) {
    panel.classList.toggle("fca-min", v);
    ls.set("fca-min", v ? "1" : "0");
  }

  function fillTemplates() {
    const cur = tplSel.value;
    tplSel.innerHTML = `<option value="-1">🎲 Mẫu ngẫu nhiên</option>` +
      settings.templates.map((t, i) => `<option value="${i}"></option>`).join("");
    settings.templates.forEach((t, i) => (tplSel.options[i + 1].textContent = t.slice(0, 50)));
    if ([...tplSel.options].some((o) => o.value === cur)) tplSel.value = cur;
  }

  function makeDraggable(el, handle) {
    const saved = JSON.parse(ls.get("fca-pos") || "null");
    if (saved) { el.style.left = saved.x + "px"; el.style.top = saved.y + "px"; el.style.right = "auto"; el.style.bottom = "auto"; }
    let sx, sy, ox, oy, drag = false;
    const start = (e) => {
      if (e.target.closest(".fca-btn-ico")) return;
      drag = true; const r = el.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; e.preventDefault();
    };
    handle.addEventListener("mousedown", start);
    el.querySelector(".fca-bubble").addEventListener("mousedown", (e) => { start(e); drag = "bubble"; el._moved = false; });
    document.addEventListener("mousemove", (e) => {
      if (!drag) return;
      const x = Math.min(window.innerWidth - 60, Math.max(0, ox + e.clientX - sx));
      const y = Math.min(window.innerHeight - 40, Math.max(0, oy + e.clientY - sy));
      if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 4) el._moved = true;
      Object.assign(el.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
    });
    document.addEventListener("mouseup", () => {
      if (!drag) return; drag = false;
      const r = el.getBoundingClientRect();
      ls.set("fca-pos", JSON.stringify({ x: r.left, y: r.top }));
    });
    // Không mở cửa sổ nếu vừa kéo bong bóng
    el.querySelector(".fca-bubble").addEventListener("click", (e) => { if (el._moved) { e.stopImmediatePropagation(); el._moved = false; } }, true);
  }

  function setStatus(t) { if (statusEl) statusEl.textContent = t; }

  // Chọn bài để bình luận: bài khớp chưa gửi gần giữa màn hình nhất.
  function pickNext() {
    const mid = window.innerHeight / 2;
    let best = null, bestD = Infinity;
    for (const [id, m] of matches) {
      if (m.done || !document.contains(m.el)) continue;
      const r = m.el.getBoundingClientRect();
      const d = Math.abs(r.top + Math.min(r.height, 300) / 2 - mid);
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }

  function sendNext() {
    const id = pickNext();
    if (!id) return setStatus("Chưa có bài khớp từ khoá trên trang. Cuộn thêm hoặc dùng \"Tìm bài\" trong popup.");
    fillAndSend(id);
  }

  async function render() {
    if (!panel) return;
    if (!document.contains(panel)) document.body.appendChild(panel); // Facebook có thể xoá node lạ
    panel.classList.toggle("fca-off", !settings.enabled);
    const state = await getState();
    const left = cooldownLeft(settings, state);
    const ready = left === 0 && !sending;
    const pending = [...matches.values()].filter((m) => !m.done && document.contains(m.el)).length;
    infoEl.textContent = `Hôm nay ${state.countToday}/${settings.maxPerDay} · ${pending} bài chờ`;
    panel.querySelector(".fca-bubble").textContent = pending ? `💬 ${pending}` : "💬";

    bigBtn.disabled = !ready || !pending;
    bigBtn.textContent = sending ? "⏳ Đang gửi…"
      : left === -1 ? `Đã đạt ${settings.maxPerDay} bình luận hôm nay`
      : left > 0 ? `⏱ Lượt tiếp sau ${fmt(left)}`
      : !pending ? "Chưa có bài khớp từ khoá"
      : "▶ Điền & gửi bình luận";

    const items = [...matches.entries()].filter(([, m]) => document.contains(m.el) || m.done).slice(-30).reverse();
    if (!items.length) {
      listEl.innerHTML = `<div class="fca-empty">Chưa thấy bài nào chứa từ khoá (${activeKeywords().join(", ") || "chưa đặt từ khoá"}). Hãy cuộn trang hoặc dùng nút "Tìm bài" trong popup.</div>`;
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
    if (!document.body) { setTimeout(init, 300); return; }
    buildPanel(); // hiện cửa sổ ngay, không chờ đọc cài đặt
    window.__fcaShow = () => { setMin(false); panel.classList.remove("fca-off"); };
    try { settings = await getSettings(); fillTemplates(); }
    catch (e) { setStatus("Không đọc được cài đặt — hãy tải lại trang (F5)."); console.warn(e); }
    chrome.runtime.onMessage.addListener((msg, _s, reply) => {
      if (msg && msg.type === "fca-ping") reply({ ok: true });
      if (msg && msg.type === "fca-show") { window.__fcaShow(); reply({ ok: true }); }
    });
    chrome.storage.onChanged.addListener(async (_, area) => { if (area !== "sync") return; settings = await getSettings(); fillTemplates(); matches.clear(); scan(); });
    let t = null;
    new MutationObserver((muts) => {
      if (muts.every((m) => panel.contains(m.target))) return;
      clearTimeout(t); t = setTimeout(scan, 700);
    }).observe(document.body, { childList: true, subtree: true });
    setInterval(() => render().catch(() => {}), 1000);
    scan();
  }

  init();
})();
