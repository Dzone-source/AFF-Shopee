// Chạy trong trang Facebook: tìm bài khớp từ khoá, gắn thanh công cụ,
// điền sẵn bình luận vào ô nhập. KHÔNG tự nhấn gửi — người dùng tự nhấn Enter.
(() => {
  let settings = null;
  const processed = new WeakSet();

  function postId(article) {
    const a = article.querySelector('a[href*="/posts/"], a[href*="story_fbid"], a[href*="/permalink/"], a[href*="/videos/"]');
    if (a) {
      try {
        const u = new URL(a.href);
        return u.pathname + (u.searchParams.get("story_fbid") || "");
      } catch (_) {}
    }
    return "t:" + (article.innerText || "").slice(0, 200);
  }

  function matchKeyword(text) {
    const t = text.toLowerCase();
    if (settings.excludeKeywords.some((k) => k && t.includes(k.toLowerCase()))) return null;
    return settings.keywords.find((k) => k && t.includes(k.toLowerCase())) || null;
  }

  function findCommentBox(article) {
    return article.querySelector('div[contenteditable="true"][role="textbox"]');
  }

  function openCommentBox(article) {
    const btn = [...article.querySelectorAll('[role="button"], [aria-label]')].find((el) => {
      const l = (el.getAttribute("aria-label") || el.textContent || "").trim().toLowerCase();
      return /^(bình luận|viết bình luận|comment|leave a comment|write a comment)/.test(l);
    });
    if (btn) btn.click();
  }

  async function waitFor(fn, timeout = 4000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 150));
    }
    return null;
  }

  async function fillComment(article, bar, id) {
    const state = await getState();
    const left = cooldownLeft(settings, state);
    if (left !== 0) { updateBars(); return; }
    if (!settings.templates.length) { alert("Chưa có mẫu bình luận. Mở Cài đặt để thêm."); return; }

    let box = findCommentBox(article);
    if (!box) { openCommentBox(article); box = await waitFor(() => findCommentBox(article) || findCommentBoxNear(article)); }
    if (!box) { alert("Không tìm thấy ô bình luận. Hãy mở ô bình luận thủ công rồi bấm lại."); return; }

    const text = spin(settings.templates[Math.floor(Math.random() * settings.templates.length)]);
    box.focus();
    document.execCommand("selectAll", false, null);
    document.execCommand("insertText", false, text);

    state.lastCommentAt = Date.now();
    state.countToday += 1;
    state.commentedIds = [...state.commentedIds.slice(-1999), id];
    await saveState(state);

    bar.querySelector(".fca-msg").textContent = "Đã điền sẵn — hãy xem lại rồi nhấn Enter để gửi.";
    article.classList.add("fca-done");
    updateBars();
  }

  // Một số giao diện mở ô bình luận trong hộp thoại thay vì trong bài.
  function findCommentBoxNear() {
    const dlg = document.querySelector('div[role="dialog"]');
    return dlg ? dlg.querySelector('div[contenteditable="true"][role="textbox"]') : null;
  }

  function addBar(article, kw, id) {
    const bar = document.createElement("div");
    bar.className = "fca-bar";
    bar.innerHTML = `<span>Khớp từ khoá: <span class="fca-kw"></span></span>
      <button class="fca-fill">💬 Điền bình luận</button>
      <button class="fca-skip">Bỏ qua</button>
      <span class="fca-msg"></span>`;
    bar.querySelector(".fca-kw").textContent = kw;
    bar.querySelector(".fca-fill").addEventListener("click", (e) => { e.stopPropagation(); fillComment(article, bar, id); });
    bar.querySelector(".fca-skip").addEventListener("click", (e) => { e.stopPropagation(); bar.remove(); article.classList.remove("fca-match"); });
    article.classList.add("fca-match");
    article.prepend(bar);
  }

  async function updateBars() {
    const state = await getState();
    const left = cooldownLeft(settings, state);
    document.querySelectorAll(".fca-bar").forEach((bar) => {
      const btn = bar.querySelector(".fca-fill");
      if (left === -1) { btn.disabled = true; btn.textContent = `Đã đạt ${settings.maxPerDay}/ngày`; }
      else if (left > 0) { btn.disabled = true; btn.textContent = `Chờ ${Math.ceil(left / 1000)}s`; }
      else { btn.disabled = false; btn.textContent = "💬 Điền bình luận"; }
    });
  }

  async function scan() {
    if (!settings || !settings.enabled) return;
    const state = await getState();
    document.querySelectorAll('div[role="article"]').forEach((article) => {
      if (processed.has(article)) return;
      // Bỏ qua bình luận lồng bên trong bài (cũng có role=article).
      if (article.parentElement && article.parentElement.closest('div[role="article"]')) return;
      const text = article.innerText || "";
      if (text.length < 20) return; // chưa tải xong
      processed.add(article);
      const kw = matchKeyword(text);
      if (!kw) return;
      const id = postId(article);
      if (settings.skipCommented && state.commentedIds.includes(id)) return;
      addBar(article, kw, id);
    });
    updateBars();
  }

  async function init() {
    settings = await getSettings();
    chrome.storage.onChanged.addListener(async () => { settings = await getSettings(); updateBars(); });
    let t = null;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 600); })
      .observe(document.body, { childList: true, subtree: true });
    setInterval(updateBars, 1000);
    scan();
  }

  init();
})();
