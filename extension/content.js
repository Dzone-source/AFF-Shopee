// Chạy trong trang Facebook: tìm bài khớp từ khoá, hiện bảng nổi ở góc phải,
// bấm "Điền & gửi" để điền bình luận từ mẫu và tự nhấn Enter.
(() => {
  if (window.__fcaLoaded) { window.__fcaShow && window.__fcaShow(); return; }
  window.__fcaLoaded = true;
  // Xoá cửa sổ còn sót của bản cũ (sau khi bấm Tải lại plugin).
  document.querySelectorAll("#fca-panel").forEach((el) => el.remove());
  console.log("[FB Comment Assistant] đã chạy trên", location.href);
  let settings = { ...DEFAULT_SETTINGS };
  const matches = new Map(); // id -> { el, kw, snippet, done }
  let matchedEls = new WeakSet();
  let sending = false;
  let observer = null, ticker = null, autoTicker = null;

  // Sau khi plugin được tải lại, script cũ còn sót trong trang mất kết nối: tự dọn dẹp và dừng.
  function alive() { try { return !!chrome.runtime.id; } catch (_) { return false; } }
  function teardown() {
    if (observer) observer.disconnect();
    if (ticker) clearInterval(ticker);
    if (autoTicker) clearInterval(autoTicker);
    if (panel && panel.isConnected) panel.remove();
    panel = null;
    if (batch) batch.stop = true;
  }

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

  // Vùng KHÔNG phải bài viết: cửa sổ chat/Messenger, thanh bên, menu, thông báo.
  const NOT_POST_AREA = [
    "#fca-panel",
    '[role="complementary"]', '[role="navigation"]', '[role="banner"]',
    '[data-pagelet*="Chat"]', '[data-pagelet*="Messenger"]', '[data-pagelet*="RightRail"]', '[data-pagelet*="LeftRail"]',
    '[aria-label*="chat" i]', '[aria-label*="Messenger"]', '[aria-label*="tin nhắn" i]', '[aria-label*="nhắn tin" i]',
    '[aria-label*="message" i]', '[aria-label*="thông báo" i]', '[aria-label*="notification" i]'
  ].join(",");

  function inPostArea(el) {
    // Chỉ lấy bài trong cột nội dung chính (bảng tin, kết quả tìm kiếm, nhóm, trang cá nhân).
    const main = el.closest('[role="main"]');
    if (!main) {
      // Trang không có cột chính được đánh dấu: chấp nhận, trừ khi nằm trong chat / thanh bên.
      return !document.querySelector('[role="main"]') && !el.closest(NOT_POST_AREA);
    }
    // Chỉ loại khi vùng chat / thanh bên nằm BÊN TRONG cột chính (khung bao ngoài cả trang không tính).
    const bad = el.closest(NOT_POST_AREA);
    return !bad || !main.contains(bad) || bad === main;
  }

  // Khung bài "chắc chắn": có số thứ tự bài, khối FeedUnit, hoặc role=article (không phải bình luận).
  const STRONG_SEL = 'div[aria-posinset], div[data-pagelet^="FeedUnit"], div[role="article"]';
  function findPosts() {
    scanStats.outside = 0;
    const strong = [...document.querySelectorAll(STRONG_SEL)].filter((el) => !isComment(el));
    const okStrong = strong.filter((el) => {
      if (!inPostArea(el)) { scanStats.outside++; return false; }
      return true;
    });
    // Lấy khung ngoài cùng trong nhóm "chắc chắn" (bài chia sẻ lồng trong bài -> tính là 1 bài).
    const top = okStrong.filter((el) => !okStrong.some((o) => o !== el && o.contains(el)));
    // Con trực tiếp của feed chỉ dùng khi KHÔNG chứa / nằm trong khung "chắc chắn" nào
    // (tránh gộp nhiều bài trong một khung thành một bài).
    const weak = [...document.querySelectorAll('div[role="feed"] > div')].filter((el) =>
      inPostArea(el) && !top.some((t) => el.contains(t) || t.contains(el)));
    const all = [...top, ...weak];
    scanStats.frames = all.length;
    return all;
  }

  // ---------- Đọc nội dung bài (bỏ chữ ẩn / chữ chống bot của Facebook) ----------
  const MSG_SEL = [
    '[data-ad-rendering-role="story_message"]',
    '[data-ad-preview="message"]',
    '[data-ad-comet-preview="message"]'
  ].join(",");

  function visibleText(node) {
    // Chỉ lấy chữ thực sự hiển thị: bỏ phần tử ẩn, chữ quá nhỏ, nhãn lặp "Facebook".
    if (!node) return "";
    const parts = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue.trim();
      if (!t) continue;
      const pe = n.parentElement;
      if (!pe || pe.closest("#fca-panel, .fca-bar")) continue;
      if (pe.closest('[aria-hidden="true"], [hidden], [role="toolbar"], form')) continue;
      const btn = pe.closest('[role="button"]');
      if (btn && node.contains(btn) && (btn.textContent || "").length < 60) continue; // nút nhỏ: Thích, Bình luận, Xem thêm…
      const art = pe.closest('[role="article"]');
      if (art && art !== node && node.contains(art) && isComment(art)) continue; // bỏ chữ trong bình luận
      const cs = getComputedStyle(pe);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "absolute" && parseFloat(cs.fontSize) < 2) continue;
      parts.push(t);
    }
    return parts.join(" ").replace(/\s+/g, " ").replace(/(\bFacebook\b\s*){2,}/g, " ").trim();
  }

  // Chữ của một khối nội dung: dùng innerText (giữ nguyên chữ in đậm / link nằm giữa câu),
  // bỏ nút "Xem thêm", nhãn rác "Facebook".
  const SEE_MORE = /^(xem thêm|see more)…?$/i;
  function blockText(node) {
    let t = "";
    try { t = node.innerText || ""; } catch (_) {}
    if (!t.trim()) t = visibleText(node);
    return t.replace(/\u00a0/g, " ").replace(/(…|\.\.\.)?\s*(xem thêm|see more)\s*$/i, "")
      .replace(/\s+/g, " ").replace(/(\bFacebook\b\s*){2,}/g, " ").trim();
  }
  function inCommentOf(node, el) {
    const art = node.closest('[role="article"]');
    return !!art && art !== el && el.contains(art) && isComment(art);
  }
  const DIR_SEL = 'div[dir="auto"], span[dir="auto"]';

  // Nội dung bài viết: ưu tiên khối "message" của Facebook, sau đó các đoạn văn bản dir="auto".
  function postMessage(el) {
    const msg = [...el.querySelectorAll(MSG_SEL)].find((m) => !inCommentOf(m, el));
    if (msg) { const t = blockText(msg); if (t) return t; }
    const seen = new Set(), out = [];
    for (const d of el.querySelectorAll(DIR_SEL)) {
      if (inCommentOf(d, el) || d.closest("form, h2, h3, h4")) continue; // bỏ bình luận, tiêu đề, ô nhập
      const b = d.closest('[role="button"]');
      if (b && el.contains(b) && (b.textContent || "").length < 60) continue; // nút nhỏ
      const outer = d.parentElement && d.parentElement.closest(DIR_SEL);
      if (outer && el.contains(outer)) continue; // chỉ lấy khối ngoài cùng (giữ nguyên câu)
      const t = blockText(d);
      if (t.length < 2 || t === "Facebook" || SEE_MORE.test(t) || seen.has(t)) continue;
      seen.add(t); out.push(t);
    }
    if (out.length) return out.join(" ").trim();
    // Dự phòng: toàn bộ chữ hiển thị của bài, trừ tiêu đề (tên người đăng), bình luận, nút, ô nhập.
    const author = postAuthor(el);
    let t = visibleText(el);
    if (author && t.startsWith(author)) t = t.slice(author.length).trim();
    return t;
  }

  // Bấm "Xem thêm" để mở phần bài bị rút gọn (mỗi bài một lần). Không bấm link, không bấm "Xem thêm bình luận".
  const expanded = new WeakSet();
  function expandSeeMore(el) {
    if (expanded.has(el)) return false;
    const btn = [...el.querySelectorAll('[role="button"], span, div')].find((b) =>
      SEE_MORE.test((b.textContent || "").trim()) && b.children.length <= 1 && !b.closest("a[href]") && !inCommentOf(b, el) && !b.closest("form"));
    if (!btn) return false;
    expanded.add(el);
    (btn.closest('[role="button"]') || btn).click();
    return true;
  }

  function postAuthor(el) {
    const h = el.querySelector("h2 strong, h3 strong, h4 strong, h2 a, h3 a, h4 a, strong a, a strong");
    const t = h ? visibleText(h) : "";
    return t && t !== "Facebook" ? t.slice(0, 40) : "";
  }

  // Các "dấu vân tay" của bài: link bài (nếu có) + nội dung. Dùng để nhớ bài đã bình luận
  // kể cả khi tải lại trang hoặc Facebook ẩn link.
  function postKeys(el, id) {
    const keys = new Set([id]);
    const msg = postMessage(el);
    if (msg) keys.add(textKey(msg));
    return [...keys];
  }
  // Khoá theo PHẦN ĐẦU nội dung: bình luận mới hiện ở cuối bài nên phần đầu không đổi.
  function textKey(msg) { return "t:" + msg.replace(/\s+/g, " ").trim().slice(0, 60); }
  function alreadyCommented(state, keys) {
    return keys.some((k) => k && k !== "t:" && state.commentedIds.some((c) =>
      c === k || (k.startsWith("t:") && c.startsWith("t:") && c.length > 14 && k.length > 14 && (c.startsWith(k) || k.startsWith(c)))));
  }

  const idOf = new WeakMap();
  function postId(el) {
    if (idOf.has(el)) return idOf.get(el);
    const id = computeId(el);
    idOf.set(el, id); // ghi nhớ: sau khi bình luận, nội dung bài đổi (có thêm bình luận) nhưng vẫn là bài cũ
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
    return textKey(postMessage(el));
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

  // ---------- Số tương tác của bài: cảm xúc / bình luận / chia sẻ ----------
  const RE_COMMENTS = /^(\d[\d.,]*\s*(?:k|n|tr|m)?)\s*(bình luận|comments?)$/iu;
  const RE_SHARES = /^(\d[\d.,]*\s*(?:k|n|tr|m)?)\s*(lượt chia sẻ|chia sẻ|shares?)$/iu;
  function engagement(el) {
    let r = null, c = null, s = null;
    // Cảm xúc: phần tử có nhãn "Tất cả cảm xúc" / "All reactions" (số nằm trong nhãn hoặc ngay cạnh).
    for (const n of el.querySelectorAll('[aria-label*="cảm xúc" i], [aria-label*="reactions" i]')) {
      const art = n.closest('[role="article"]');
      if (art && art !== el && el.contains(art) && isComment(art)) continue; // bỏ cảm xúc của bình luận
      const v = parseCount(n.getAttribute("aria-label")) ?? parseCount(n.textContent) ?? parseCount(n.parentElement && n.parentElement.textContent);
      if (v != null) r = Math.max(r || 0, v);
    }
    // Bình luận / chia sẻ: dòng chữ ngắn "123 bình luận", "45 lượt chia sẻ".
    for (const n of el.querySelectorAll("span, div[role=button], a")) {
      if (n.children.length > 2) continue;
      const t = (n.textContent || "").replace(/\u00a0/g, " ").trim();
      if (!t || t.length > 30) continue;
      const art = n.closest('[role="article"]');
      if (art && art !== el && el.contains(art) && isComment(art)) continue;
      let m;
      if (c == null && (m = t.match(RE_COMMENTS))) c = parseCount(m[1]);
      else if (s == null && (m = t.match(RE_SHARES))) s = parseCount(m[1]);
    }
    const score = (r || 0) + 2 * (c || 0) + 3 * (s || 0);
    return { r, c, s, score, known: r != null || c != null || s != null };
  }
  function passesEngagement(e) {
    const need = settings.minReactions > 0 || settings.minComments > 0 || settings.minShares > 0;
    if (!need) return true;
    // Đạt nếu vượt BẤT KỲ ngưỡng nào đã đặt (ngưỡng = 0 bị bỏ qua).
    return (settings.minReactions > 0 && (e.r || 0) >= settings.minReactions) ||
           (settings.minComments > 0 && (e.c || 0) >= settings.minComments) ||
           (settings.minShares > 0 && (e.s || 0) >= settings.minShares);
  }
  const engText = (e) => e && e.known ? `👍 ${fmtCount(e.r || 0)} · 💬 ${fmtCount(e.c || 0)} · ↗ ${fmtCount(e.s || 0)}` : "";

  // Chuẩn hoá: Unicode NFC (chữ có dấu gõ kiểu nào cũng như nhau), chữ thường, gộp khoảng trắng.
  const norm = (t) => (t || "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Cụm từ phải xuất hiện NGUYÊN VẸN và đứng thành từ riêng:
  // "mất xe" khớp "bị mất xe tối qua" nhưng KHÔNG khớp "mất xem", "xe bị mất", "mat xe".
  function hasPhrase(text, kw) {
    const k = norm(kw);
    if (!k) return false;
    const re = new RegExp("(^|[^\\p{L}\\p{N}])" + escapeRe(k).replace(/ /g, "\\s+") + "(?=$|[^\\p{L}\\p{N}])", "u");
    return re.test(norm(text));
  }

  function matchKeyword(text) {
    const t = norm(text);
    if (settings.excludeKeywords.some((k) => k && t.includes(norm(k)))) return null;
    // Ô "Bắt buộc chứa chính xác" có nội dung -> chỉ bài chứa nguyên văn một trong các cụm đó.
    if (settings.exactKeywords && settings.exactKeywords.length) return settings.exactKeywords.find((k) => hasPhrase(t, k)) || null;
    if (settings.exactMatch) return activeKeywords().find((k) => hasPhrase(t, k)) || null;
    // Chế độ gần đúng (cũ): chứa chuỗi là được; ở trang tìm kiếm coi mọi kết quả là khớp.
    return activeKeywords().find((k) => k && t.includes(norm(k))) || searchKeyword();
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

  // Chỉ chấp nhận ô nhập là ô BÌNH LUẬN — không bao giờ là ô nhắn tin.
  function isCommentBox(box) {
    if (!box || box.closest(NOT_POST_AREA)) return false;
    const l = ((box.getAttribute("aria-label") || "") + " " + (box.getAttribute("aria-placeholder") || "")).toLowerCase();
    return /bình luận|comment|trả lời|reply|phản hồi/.test(l);
  }

  function boxInPost(post) {
    return [...post.querySelectorAll(BOX_SEL)].find(isCommentBox) || null;
  }

  // ----- Hộp thoại bài viết (Facebook mở bài trong cửa sổ nổi khi bấm "Bình luận" ở trang tìm kiếm) -----
  function postDialogs() {
    return [...document.querySelectorAll('div[role="dialog"]')]
      .filter((d) => d.isConnected && !d.closest("#fca-panel") && !d.matches(NOT_POST_AREA) && !d.closest(NOT_POST_AREA));
  }

  async function closePostDialogs() {
    for (let i = 0; i < 3; i++) {
      const open = postDialogs();
      if (!open.length) return true;
      for (const d of open) {
        const btn = d.querySelector('[aria-label="Đóng"], [aria-label="Close"], [aria-label="Đóng hộp thoại"]');
        if (btn) btn.click();
        else d.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
      }
      await waitFor(() => !postDialogs().some((d) => open.includes(d)) || null, 3000);
    }
    return !postDialogs().length;
  }

  // Hộp thoại có đúng là của bài này không? So một đoạn nội dung bài với chữ trong hộp thoại.
  function dialogMatchesPost(dlg, message) {
    const probe = message.replace(/\s+/g, " ").trim().slice(0, 40);
    if (probe.length < 12) return true; // bài quá ngắn để so: chấp nhận vì hộp thoại là mới mở cho bài này
    return visibleText(dlg).includes(probe.slice(0, 25));
  }

  // Tìm ô bình luận CỦA ĐÚNG BÀI: trong bài, hoặc trong hộp thoại MỚI mở ra sau khi bấm "Bình luận".
  async function findBoxFor(post, message) {
    const inline = boxInPost(post);
    if (inline) return { box: inline, dialog: null };
    const before = new Set(postDialogs());
    openCommentBox(post);
    const found = await waitFor(() => {
      const b = boxInPost(post);
      if (b) return { box: b, dialog: null };
      const dlg = postDialogs().find((d) => !before.has(d));
      const db = dlg && [...dlg.querySelectorAll(BOX_SEL)].find(isCommentBox);
      return db ? { box: db, dialog: dlg } : null;
    }, 6000);
    if (found && found.dialog && !dialogMatchesPost(found.dialog, message)) return { box: null, dialog: found.dialog, mismatch: true };
    return found || { box: null, dialog: null };
  }

  const usedBoxes = new WeakSet(); // mỗi ô bình luận chỉ được gửi một lần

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

  // ---------- Kéo trang tới bài đang bình luận ----------
  const HEADER_OFFSET = 72; // chừa thanh xanh trên cùng của Facebook
  let currentEl = null;
  function markCurrent(el) {
    if (currentEl && currentEl !== el) currentEl.classList.remove("fca-current");
    currentEl = el;
    if (el) el.classList.add("fca-current");
  }
  // Kéo trang để đầu bài nằm ngay dưới thanh trên cùng, và CHỜ tới khi bài đứng yên ở đó
  // (Facebook tải ảnh / bài khác có thể xô bài đi trong lúc cuộn -> kéo lại).
  async function scrollToPost(el, timeout = 5000) {
    const end = Date.now() + timeout;
    let stable = 0;
    while (Date.now() < end && el && document.contains(el)) {
      const top = el.getBoundingClientRect().top;
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (Math.abs(top - HEADER_OFFSET) < 8 || (atBottom && top >= 0 && top < window.innerHeight)) {
        if (++stable >= 3) return true;
      } else {
        stable = 0;
        window.scrollTo({ top: window.scrollY + top - HEADER_OFFSET, behavior: "smooth" });
      }
      await sleep(200);
    }
    return false;
  }
  // Kéo vừa đủ để thấy một phần tử (ví dụ ô bình luận ở cuối bài dài), không nhảy lung tung.
  function keepVisible(node) {
    if (!node || !document.contains(node)) return;
    const r = node.getBoundingClientRect();
    if (r.top < HEADER_OFFSET || r.bottom > window.innerHeight - 16) {
      window.scrollBy({ top: r.top - window.innerHeight / 2, behavior: "smooth" });
    }
  }

  // Gửi một bình luận vào bài `id`. Trả về true nếu gửi được. Không kiểm tra thời gian chờ.
  // Gửi một bình luận vào bài `id`. Trả về true nếu gửi được, false nếu bỏ qua, "abort" nếu phải dừng cả đợt.
  async function sendOne(id) {
    const m = matches.get(id);
    if (!m || m.done) return false;
    if (!document.contains(m.el)) { setStatus("Bài viết đã bị cuộn mất khỏi trang, bỏ qua."); m.done = true; return false; }

    // Bài này đã bình luận (kể cả ở lần trước)? -> bỏ qua.
    const st0 = await getState();
    if (alreadyCommented(st0, m.keys || [id])) { m.done = true; return false; }

    // Đóng mọi hộp thoại bài viết còn mở từ bài trước, để không gửi nhầm vào bài cũ.
    if (!(await closePostDialogs())) { setStatus("Không đóng được cửa sổ bài viết đang mở. Dừng để tránh bình luận nhầm."); return "abort"; }

    markCurrent(m.el);
    setStatus("Đang kéo tới bài…");
    await scrollToPost(m.el);
    await sleep(rand(400, 800));

    const message = postMessage(m.el);
    const { box, dialog, mismatch } = await findBoxFor(m.el, message);
    if (mismatch) { await closePostDialogs(); setStatus("Cửa sổ mở ra không khớp với bài này, bỏ qua."); m.done = true; return false; }
    if (!box) { await closePostDialogs(); setStatus("Không tìm thấy ô bình luận của bài này, bỏ qua."); m.done = true; return false; }
    if (usedBoxes.has(box)) {
      // Ô này đã được gửi rồi -> đây là bài vừa bình luận (trùng). Bỏ qua, ghi nhớ, đi tiếp.
      await closePostDialogs(); m.done = true;
      const st = await getState(); const keys = (m.keys || [id]).filter((k) => k !== "t:");
      st.commentedIds = [...st.commentedIds.filter((k) => !keys.includes(k)).slice(-2999), ...keys]; await saveState(st);
      setStatus("Bỏ qua bài đã bình luận (trùng)."); return false;
    }

    const pick = tplSel && +tplSel.value >= 0 && settings.templates[+tplSel.value];
    const text = spin(pick || settings.templates[Math.floor(Math.random() * settings.templates.length)]);
    box.focus({ preventScroll: true }); // không để trình duyệt tự nhảy trang
    if (!dialog) keepVisible(box);
    await sleep(rand(300, 700));
    document.execCommand("selectAll", false, null);
    document.execCommand("insertText", false, text);
    setStatus("Đã điền, đang gửi…");
    await sleep(rand(1200, 2500));

    usedBoxes.add(box);
    m.done = true; // đánh dấu trước khi gửi: dù kết quả thế nào cũng không thử lại bài này
    const before = box.innerText.trim();
    pressEnter(box);
    await sleep(1200);
    if (document.contains(box) && box.innerText.trim() === before && before) {
      clickSubmitNear(box);
      await sleep(1200);
    }
    const sent = !document.contains(box) || box.innerText.trim() === "";

    // Lưu ngay là "đã bình luận" để không bao giờ bình luận lại bài này.
    const state = await getState();
    const keys = [...new Set([...(m.keys || [id]), ...(dialog ? [textKey(postMessage(dialog))] : [])])].filter((k) => k !== "t:");
    state.commentedIds = [...state.commentedIds.filter((k) => !keys.includes(k)).slice(-2999), ...keys];
    if (sent) { state.lastCommentAt = Date.now(); state.countToday += 1; }
    await saveState(state);

    if (dialog) { await sleep(rand(800, 1500)); await closePostDialogs(); }
    await scrollToPost(m.el, 3000); // sau khi gửi (và đóng cửa sổ bài), kéo trang về lại đúng bài đó
    if (!dialog) keepVisible(box);
    if (!sent) { setStatus("Đã điền nhưng có vẻ chưa gửi được, bỏ qua bài này."); return false; }
    setStatus(`Đã gửi: "${text.slice(0, 60)}"`);
    return true;
  }

  async function preflight() {
    if (sending) return false;
    const state = await getState();
    const left = cooldownLeft(settings, state);
    if (left === -1) { setStatus(`Đã đạt giới hạn ${settings.maxPerDay} bình luận hôm nay.`); return false; }
    if (left > 0) { setStatus(`Chưa tới lượt, chờ thêm ${fmt(left)}.`); return false; }
    if (!settings.templates.length) { setStatus("Chưa có mẫu bình luận. Mở Cài đặt để thêm."); return false; }
    return true;
  }

  // Bình luận một bài cụ thể (nút trong danh sách).
  async function fillAndSend(id) {
    if (!(await preflight())) return;
    sending = true; render();
    try { await sendOne(id); } finally { sending = false; render(); }
  }

  // ---------- Cuộn trang để tải thêm bài ----------
  let loading = null; // { stop }
  const pendingCount = () => [...matches.values()].filter((m) => !m.done && document.contains(m.el)).length;

  // Cuộn mượt một đoạn (chia nhỏ để Facebook kịp tải nội dung).
  async function smoothScrollBy(dist) {
    const steps = Math.max(1, Math.round(Math.abs(dist) / 90));
    for (let i = 0; i < steps; i++) {
      if (loading && loading.stop) return;
      window.scrollBy(0, dist / steps);
      await sleep(16);
    }
  }

  // Cuộn xuống cho đến khi có ít nhất `want` bài chờ, hoặc trang không tải thêm được nữa.
  async function loadMore(want, auto = false) {
    if (loading) return pendingCount();
    loading = { stop: false, auto, exhausted: false };
    render();
    try {
      let stale = 0;
      for (let round = 0; round < 40 && !loading.stop; round++) {
        await scan();
        const have = pendingCount();
        if (have >= want) break;
        setStatus(`Đang cuộn tìm bài… (${have}/${want})`);
        const h0 = document.documentElement.scrollHeight, y0 = window.scrollY;
        await smoothScrollBy(window.innerHeight * 0.9);
        await waitFor(() => document.documentElement.scrollHeight > h0 || null, 2500);
        await sleep(400);
        const moved = window.scrollY > y0 + 10 || document.documentElement.scrollHeight > h0;
        stale = moved ? 0 : stale + 1;
        if (stale >= 4) { loading.exhausted = true; setStatus("Đã cuộn hết trang, không tải thêm được bài."); break; }
      }
      await scan();
      const have = pendingCount();
      if (loading.stop) setStatus(`Đã dừng cuộn (${have} bài chờ).`);
      else if (have >= want) setStatus(`Đã tìm đủ ${have} bài.`);
      lastLoad = { exhausted: loading.exhausted, stopped: loading.stop };
      return have;
    } finally {
      loading = null; render();
    }
  }

  // ---------- Tự cuộn tìm bài (không cần bấm) ----------
  let lastLoad = { exhausted: false, stopped: false };
  let lastUserInput = 0, autoPausedUntil = 0, autoUrl = location.href;
  function onUserScroll(e) {
    if (e.target && e.target.closest && e.target.closest("#fca-panel")) return;
    lastUserInput = Date.now();
    if (loading && loading.auto) loading.stop = true; // người dùng tự cuộn -> nhường
  }
  addEventListener("wheel", onUserScroll, { passive: true, capture: true });
  addEventListener("touchmove", onUserScroll, { passive: true, capture: true });
  addEventListener("keydown", (e) => {
    if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", " ", "Home", "End"].includes(e.key)) onUserScroll(e);
  }, { capture: true });

  async function autoScrollTick() {
    if (!settings.enabled || !settings.autoScroll) return;
    if (batch || loading || sending) return;
    if (document.visibilityState !== "visible") return;       // chỉ tab đang xem
    if (location.href !== autoUrl) { autoUrl = location.href; autoPausedUntil = 0; }
    if (Date.now() < autoPausedUntil) return;
    if (Date.now() - lastUserInput < 6000) return;            // bạn đang tự cuộn: chờ ngừng tay
    // Chỉ tự cuộn khi sẵn sàng bình luận: không trong thời gian nghỉ / đã đủ số trong ngày,
    // và không ngay sau một bình luận (để trang ở lại bài vừa bình luận).
    const st = await getState();
    if (cooldownLeft(settings, st) !== 0) return;
    if (Date.now() - (st.lastCommentAt || 0) < 15000) return;
    const want = Math.max(1, settings.batchSize);
    if (pendingCount() >= want) return;
    const before = pendingCount();
    await loadMore(want, true);
    if (lastLoad.exhausted && pendingCount() === before) autoPausedUntil = Date.now() + 120000; // hết trang: nghỉ 2 phút
  }

  // Đợt: bình luận lần lượt `batchSize` bài, mỗi bài cách nhau `batchDelaySeconds` giây.
  let batch = null; // { done, total, nextAt, stop }
  async function runBatch() {
    if (batch) { batch.stop = true; if (loading) loading.stop = true; setStatus("Đang dừng…"); return; }
    if (loading) { // đang cuộn tìm bài: dừng cuộn rồi bắt đầu bình luận luôn
      loading.stop = true;
      await waitFor(() => (!loading ? true : null), 5000);
    }
    if (!(await preflight())) return;
    if (!(await acquireLock())) { setStatus("Một tab Facebook khác đang chạy đợt bình luận. Chờ tab đó xong hoặc dừng nó."); return; }
    const st0 = await getState();
    const resume = st0.batchRemaining > 0;
    const total = resume ? Math.min(st0.batchRemaining, settings.batchSize) : Math.max(1, settings.batchSize);
    batch = { done: 0, total, nextAt: 0, stop: false };
    sending = true; render();
    try {
      let misses = 0;
      while (batch.done < total && !batch.stop) {
        const state = await getState();
        if (state.countToday >= settings.maxPerDay) { setStatus(`Đã đạt giới hạn ${settings.maxPerDay} bình luận hôm nay.`); break; }
        let id = pickNext();
        if (!id) {
          // Bên dưới chưa có bài: cuộn xuống một chút để Facebook tải thêm rồi làm tiếp.
          if (++misses > 2) { setStatus("Không còn bài khớp để bình luận."); break; }
          await loadMore(1);
          if (batch.stop) break;
          continue;
        }
        misses = 0;
        await refreshLock();
        const r = await sendOne(id);
        if (r === "abort") { batch.stop = true; batch.reason = statusEl ? statusEl.textContent : ""; break; }
        if (r === true) {
          batch.done += 1;
          if (batch.done < total) {
            const wait = settings.batchDelaySeconds * 1000 + rand(0, 8000);
            batch.nextAt = Date.now() + wait;
            while (Date.now() < batch.nextAt && !batch.stop) { render(); await sleep(500); await refreshLock(); }
            batch.nextAt = 0;
          }
        }
      }
      // Lưu tiến độ đợt: đủ -> bắt đầu nghỉ; chưa đủ -> lần bấm sau chạy tiếp phần còn lại ngay.
      const st = await getState();
      if (batch.done >= total) { st.batchRemaining = 0; st.lastBatchAt = Date.now(); }
      else st.batchRemaining = total - batch.done;
      await saveState(st);
      const tail = st.batchRemaining > 0 ? ` Bấm lại để bình luận tiếp ${st.batchRemaining} bài còn lại.` : "";
      setStatus(`${batch.stop ? "Đã dừng" : "Xong đợt"}: gửi ${batch.done}/${total} bình luận.` + (batch.reason ? " — " + batch.reason : "") + tail);
    } finally {
      batch = null; sending = false; await releaseLock(); render();
      if (needRescan) rescanAll();
    }
  }

  // ----- Khoá dùng chung giữa các tab: mỗi lúc chỉ MỘT tab chạy đợt bình luận -----
  const TAB_TOKEN = Math.random().toString(36).slice(2);
  const LOCK_TTL = 90000;
  const getLock = () => new Promise((r) => chrome.storage.local.get({ fcaLock: null }, (o) => r(o.fcaLock)));
  const setLock = (v) => new Promise((r) => chrome.storage.local.set({ fcaLock: v }, r));
  async function acquireLock() {
    const l = await getLock();
    if (l && l.id !== TAB_TOKEN && l.until > Date.now()) return false;
    await setLock({ id: TAB_TOKEN, until: Date.now() + LOCK_TTL });
    await sleep(150);
    const again = await getLock();
    return !!again && again.id === TAB_TOKEN;
  }
  let lastRefresh = 0;
  async function refreshLock() {
    if (Date.now() - lastRefresh < 20000) return;
    lastRefresh = Date.now();
    await setLock({ id: TAB_TOKEN, until: Date.now() + LOCK_TTL });
  }
  async function releaseLock() {
    const l = await getLock();
    if (l && l.id === TAB_TOKEN) await setLock(null);
  }

  // ---------- Cửa sổ nổi ----------
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} }
  };
  let panel, listEl, statusEl, infoEl, bigBtn, tplSel;
  const fmtLeft = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}` : t + "s"; };
  const fmt = (ms) => (ms >= 60000 ? Math.ceil(ms / 60000) + " phút" : Math.ceil(ms / 1000) + "s");

  function buildPanel() {
    panel = document.createElement("div");
    panel.id = "fca-panel";
    panel.innerHTML = `
      <div class="fca-head" title="Kéo để di chuyển">
        <b>💬 Comment Assistant <small style="font-weight:400;color:#888">v${chrome.runtime.getManifest().version}</small></b>
        <span><span class="fca-btn-ico fca-toggle" title="Thu nhỏ">–</span></span>
      </div>
      <div class="fca-body">
        <div class="fca-info"></div>
        <div class="fca-kwrow">
          <input class="fca-kw-input" placeholder="Từ khoá khớp, cách nhau dấu phẩy" title="Bài chứa chính xác một trong các từ khoá này sẽ được bình luận. Enter để lưu.">
          <button class="fca-kw-search" title="Mở mỗi từ khoá một tab tìm kiếm (bài viết gần đây)">🔎 Tìm tất cả</button>
        </div>
        <div class="fca-kwrow">
          <input class="fca-exact-input" placeholder="Bắt buộc chứa chính xác (để trống = dùng ô trên)" title="Bài phải chứa NGUYÊN VĂN một trong các cụm này (cách nhau dấu phẩy) mới được bình luận. Enter để lưu.">
        </div>
        <div class="fca-kw-note"></div>
        <div class="fca-engrow">
          <select class="fca-sort" title="Thứ tự bình luận">
            <option value="recent">⏱ Mới nhất</option>
            <option value="engagement">🔥 Tương tác cao</option>
          </select>
          <label title="Tối thiểu lượt cảm xúc (0 = không lọc)">👍≥<input type="number" min="0" class="fca-min-r"></label>
          <label title="Tối thiểu bình luận (0 = không lọc)">💬≥<input type="number" min="0" class="fca-min-c"></label>
        </div>
        <div class="fca-pacerow">
          <label title="Khoảng cách giữa 2 bình luận">⏱ Cách <input type="number" min="0.5" step="0.5" class="fca-delay"> phút/bài</label>
          <label title="Số bài mỗi lần bấm">· <input type="number" min="1" max="20" class="fca-bsize"> bài/lần</label>
        </div>
        <select class="fca-tpl" title="Chọn mẫu bình luận"></select>
        <button class="fca-big">▶ Điền & gửi bình luận</button>
        <div class="fca-scrollrow">
          <button class="fca-scroll">⬇ Cuộn tìm bài</button>
          <label class="fca-auto" title="Tự cuộn tải bài khi chưa đủ bài cho một đợt"><input type="checkbox" class="fca-auto-cb"> Tự cuộn</label>
        </div>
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

    bigBtn.onclick = () => runBatch();
    const kwIn = panel.querySelector(".fca-kw-input");
    const saveKw = async () => {
      const kws = parseKeywords(kwIn.value);
      if (kws.join("|") === settings.keywords.join("|")) return;
      await saveSettings({ keywords: kws });
      setStatus(kws.length ? `Đã lưu ${kws.length} từ khoá.` : "Đã xoá hết từ khoá.");
    };
    const delayIn = panel.querySelector(".fca-delay"), bsizeIn = panel.querySelector(".fca-bsize");
    for (const inp of [delayIn, bsizeIn]) {
      inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") inp.blur(); });
      inp.addEventListener("keyup", (e) => e.stopPropagation());
      inp.addEventListener("keypress", (e) => e.stopPropagation());
    }
    delayIn.addEventListener("change", () => {
      const sec = Math.max(30, Math.round((parseFloat(String(delayIn.value).replace(",", ".")) || 5) * 60));
      saveSettings({ batchDelaySeconds: sec }); setStatus(`Mỗi bài cách nhau ${fmtDelay(sec)}.`);
    });
    bsizeIn.addEventListener("change", () => {
      const n = Math.min(20, Math.max(1, parseInt(bsizeIn.value, 10) || 5));
      saveSettings({ batchSize: n }); setStatus(`Mỗi lần bấm bình luận ${n} bài.`);
    });
    const sortSel = panel.querySelector(".fca-sort"), minR = panel.querySelector(".fca-min-r"), minC = panel.querySelector(".fca-min-c");
    sortSel.onchange = () => saveSettings({ sortBy: sortSel.value });
    for (const [inp, key] of [[minR, "minReactions"], [minC, "minComments"]]) {
      inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") inp.blur(); });
      inp.addEventListener("keyup", (e) => e.stopPropagation());
      inp.addEventListener("keypress", (e) => e.stopPropagation());
      inp.addEventListener("change", () => saveSettings({ [key]: Math.max(0, parseInt(inp.value, 10) || 0) }));
    }
    const exIn = panel.querySelector(".fca-exact-input");
    const saveExact = async () => {
      const kws = parseKeywords(exIn.value);
      if (kws.join("|") === (settings.exactKeywords || []).join("|")) return;
      await saveSettings({ exactKeywords: kws });
      setStatus(kws.length ? `Chỉ bình luận bài chứa chính xác: ${kws.join(", ")}` : "Đã bỏ điều kiện bắt buộc chứa.");
    };
    for (const [inp, save] of [[kwIn, saveKw], [exIn, saveExact]]) {
      inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); save(); inp.blur(); } });
      inp.addEventListener("keyup", (e) => e.stopPropagation());   // không để phím tắt của Facebook bắt phím
      inp.addEventListener("keypress", (e) => e.stopPropagation());
      inp.addEventListener("blur", save);
    }
    panel.querySelector(".fca-kw-search").onclick = async () => {
      await saveKw();
      const kws = settings.keywords.length ? settings.keywords : parseKeywords(kwIn.value);
      if (!kws.length) return setStatus("Nhập ít nhất một từ khoá.");
      chrome.runtime.sendMessage({ type: "fca-search", keywords: kws, recent: settings.sortRecent && settings.sortBy !== "engagement" }, (r) => {
        void chrome.runtime.lastError;
        setStatus(r ? `Đã mở ${r.opened} tab tìm kiếm.` + (kws.length > 10 ? " (tối đa 10)" : "") : "Không mở được tab — hãy tải lại plugin.");
      });
    };
    panel.querySelector(".fca-scroll").onclick = () => {
      if (loading) { loading.stop = true; autoPausedUntil = Date.now() + 5 * 60000; setStatus("Đã dừng cuộn. Tự cuộn tạm nghỉ 5 phút."); return; }
      loadMore(pendingCount() + Math.max(1, settings.batchSize));
    };
    const autoCb = panel.querySelector(".fca-auto-cb");
    autoCb.onchange = () => { autoPausedUntil = 0; saveSettings({ autoScroll: autoCb.checked }); if (!autoCb.checked && loading && loading.auto) loading.stop = true; };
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

  function fillKeywords() {
    const kwIn = panel && panel.querySelector(".fca-kw-input");
    if (kwIn && document.activeElement !== kwIn) kwIn.value = settings.keywords.join(", ");
    const exIn = panel && panel.querySelector(".fca-exact-input");
    if (exIn && document.activeElement !== exIn) exIn.value = (settings.exactKeywords || []).join(", ");
    if (panel) {
      panel.querySelector(".fca-sort").value = settings.sortBy === "engagement" ? "engagement" : "recent";
      panel.querySelector(".fca-auto-cb").checked = !!settings.autoScroll;
      const dl = panel.querySelector(".fca-delay"), bs = panel.querySelector(".fca-bsize");
      if (document.activeElement !== dl) dl.value = Math.round(settings.batchDelaySeconds / 30) / 2;
      if (document.activeElement !== bs) bs.value = settings.batchSize;
      const r = panel.querySelector(".fca-min-r"), c = panel.querySelector(".fca-min-c");
      if (document.activeElement !== r) r.value = settings.minReactions || 0;
      if (document.activeElement !== c) c.value = settings.minComments || 0;
    }
  }

  function fillTemplates() {
    fillKeywords();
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
  // Thứ tự trên trang (trên xuống dưới). Khi đã sắp xếp "mới nhất", bài trên cùng là bài mới nhất.
  function byDocOrder(a, b) {
    if (!document.contains(a[1].el)) return 1;
    if (!document.contains(b[1].el)) return -1;
    return a[1].el.compareDocumentPosition(b[1].el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  }
  const byEngagement = (a, b) => ((b[1].eng && b[1].eng.score) || 0) - ((a[1].eng && a[1].eng.score) || 0) || byDocOrder(a, b);
  const orderFn = () => (settings.sortBy === "engagement" ? byEngagement : byDocOrder);
  function pickNext() {
    const list = [...matches.entries()].filter(([, m]) => !m.done && document.contains(m.el)).sort(orderFn());
    return list.length ? list[0][0] : null;
  }


  async function render() {
    if (!panel) return;
    if (!alive()) return teardown();
    if (!document.contains(panel)) document.body.appendChild(panel); // Facebook có thể xoá node lạ
    panel.classList.toggle("fca-off", !settings.enabled);
    const state = await getState();
    const left = cooldownLeft(settings, state);
    const ready = left === 0 && !sending;
    const n = Math.max(1, settings.batchSize);
    const pending = [...matches.values()].filter((m) => !m.done && document.contains(m.el)).length;
    infoEl.textContent = `Hôm nay ${state.countToday}/${settings.maxPerDay} · ${pending} bài chờ`;
    panel.querySelector(".fca-bubble").textContent = pending ? `💬 ${pending}` : "💬";

    const sb = panel.querySelector(".fca-scroll");
    sb.textContent = loading ? (loading.auto ? "■ Dừng tự cuộn" : "■ Dừng cuộn") : "⬇ Cuộn tìm bài";
    sb.disabled = !!batch && !loading;
    sb.classList.toggle("fca-stop", !!loading && !batch);
    const q = searchKeyword();
    const ex = settings.exactKeywords || [];
    panel.querySelector(".fca-kw-note").textContent = ex.length
      ? `Chỉ bình luận bài chứa chính xác: ${ex.join(", ")}`
      : (q ? `Trang đang tìm "${q}" — cũng được tính là từ khoá. ` : "") + (settings.exactMatch ? "Khớp chính xác cụm từ." : "Khớp gần đúng.");
    panel.querySelector(".fca-kw-input").disabled = !!batch;
    panel.querySelector(".fca-exact-input").disabled = !!batch;
    for (const sel of [".fca-sort", ".fca-min-r", ".fca-min-c", ".fca-delay", ".fca-bsize"]) panel.querySelector(sel).disabled = !!batch;
    bigBtn.classList.toggle("fca-stop", !!batch);
    if (batch) {
      bigBtn.disabled = false;
      bigBtn.textContent = `■ Dừng (${batch.done}/${batch.total}` +
        (batch.nextAt ? ` · bài tiếp sau ${fmtLeft(batch.nextAt - Date.now())})` : " · đang gửi…)");
    } else {
      bigBtn.disabled = !ready || !pending;
      bigBtn.textContent = sending ? "⏳ Đang gửi…"
        : left === -1 ? `Đã đạt ${settings.maxPerDay} bình luận hôm nay`
        : left > 0 ? (state.batchRemaining > 0 ? `⏱ Bài tiếp sau ${fmt(left)}` : `⏱ Đợt tiếp theo sau ${fmt(left)}`)
        : !pending ? "Chưa có bài khớp từ khoá"
        : state.batchRemaining > 0 ? `▶ Bình luận tiếp ${Math.min(state.batchRemaining, n)} bài còn lại`
        : `▶ Bình luận ${n} bài (cách ${fmtDelay(settings.batchDelaySeconds)})`;
    }

    const items = [...matches.entries()].filter(([, m]) => document.contains(m.el) || m.done).sort(orderFn()).slice(0, 30);
    if (!items.length) {
      const why = whyEmpty(), sig = why.join("|");
      if (listEl.dataset.sig === sig) return; // không vẽ lại mỗi giây (để bấm nút được)
      listEl.dataset.sig = sig;
      listEl.innerHTML = `<div class="fca-empty"><b>Chưa có bài phù hợp.</b><div class="fca-why"></div><button class="fca-diag">📋 Chép thông tin chẩn đoán</button></div>`;
      listEl.querySelector(".fca-why").innerHTML = why.map(() => `<div></div>`).join("");
      [...listEl.querySelectorAll(".fca-why > div")].forEach((d, i) => (d.textContent = why[i]));
      listEl.querySelector(".fca-diag").onclick = copyDiagnostics;
      return;
    }
    listEl.innerHTML = ""; listEl.dataset.sig = "";
    for (const [id, m] of items) {
      const row = document.createElement("div");
      row.className = "fca-item" + (m.done ? " fca-done" : "");
      row.innerHTML = `<div class="fca-snip"></div><div class="fca-actions">
        <button class="fca-go">Xem</button><button class="fca-send"></button></div>`;
      row.querySelector(".fca-snip").textContent = `[${m.kw}] ${m.snippet}`;
      const et = engText(m.eng);
      if (et) { const eb = document.createElement("div"); eb.className = "fca-eng"; eb.textContent = et; row.querySelector(".fca-snip").after(eb); }
      const send = row.querySelector(".fca-send");
      send.textContent = m.done ? "Đã gửi ✓" : "Điền & gửi";
      send.disabled = m.done || !ready;
      send.onclick = () => fillAndSend(id);
      row.querySelector(".fca-go").onclick = () => { markCurrent(m.el); scrollToPost(m.el); };
      listEl.appendChild(row);
    }
  }

  // ---------- Quét ----------
  function markSkipped(el) {
    el.classList.remove("fca-match");
    el.classList.add("fca-commented");
  }

  // Tự chuyển sang chế độ "mới nhất" (chỉ một lần cho mỗi trang, để không bị lặp chuyển trang).
  function ensureRecentSort() {
    if (!settings.sortRecent || settings.sortBy === "engagement") return false; // tương tác cao: giữ "Kết quả hàng đầu"
    const u = new URL(location.href);
    let target = null;
    if (/^\/search\/posts\/?$/.test(u.pathname) && u.searchParams.get("q") && !u.searchParams.get("filters")) {
      u.searchParams.set("filters", RECENT_FILTER); target = u.toString();
    } else if (/^\/groups\/[^/]+\/?$/.test(u.pathname) && !u.searchParams.get("sorting_setting")) {
      u.searchParams.set("sorting_setting", "CHRONOLOGICAL"); target = u.toString();
    }
    if (!target) return false;
    const flag = "fca-sorted:" + location.pathname + location.search;
    try { if (sessionStorage.getItem(flag)) return false; sessionStorage.setItem(flag, "1"); } catch (_) { return false; }
    setStatus("Đang chuyển sang bài mới nhất…");
    location.replace(target);
    return true;
  }

  const scanStats = { frames: 0, outside: 0, posts: 0, noText: 0, noKw: 0, commented: 0, lowEng: 0, samples: [] };

  // Giải thích vì sao chưa có bài nào trong danh sách (bài bị loại ở bước nào).
  function whyEmpty() {
    const st = scanStats, lines = [];
    const kwDesc = (settings.exactKeywords && settings.exactKeywords.length)
      ? `chứa chính xác "${settings.exactKeywords.join('", "')}" (ô viền cam)`
      : `chứa ${settings.exactMatch ? "chính xác " : ""}"${activeKeywords().join('", "') || "(chưa có từ khoá)"}"`;
    lines.push(`Tìm thấy ${st.posts} bài trên trang.` + (settings.autoScroll ? (Date.now() < autoPausedUntil ? " (tự cuộn đang nghỉ)" : loading && loading.auto ? " Đang tự cuộn tìm thêm…" : "") : ""));
    if (!st.posts) lines.push("→ Không nhận ra bài nào: hãy cuộn xuống cho Facebook tải bài, hoặc bấm 📋 bên dưới và gửi cho người hỗ trợ.");
    if (st.outside) lines.push(`→ ${st.outside} khung bị bỏ vì nằm ngoài cột bài viết (chat, thanh bên).`);
    if (st.noText) lines.push(`→ ${st.noText} bài chưa đọc được nội dung (đang tải, hoặc chỉ có ảnh/video).`);
    if (st.expanding) lines.push(`→ Đang mở "Xem thêm" ở ${st.expanding} bài để đọc hết nội dung…`);
    if (st.noKw) lines.push(`→ ${st.noKw} bài không ${kwDesc}.`);
    if (st.commented) lines.push(`→ ${st.commented} bài đã bình luận trước đó (bỏ qua).`);
    if (st.lowEng) lines.push(`→ ${st.lowEng} bài chưa đủ tương tác (👍≥${settings.minReactions} / 💬≥${settings.minComments} / ↗≥${settings.minShares}). Đặt về 0 để tắt lọc.`);
    if (st.noKw && (settings.exactMatch || (settings.exactKeywords || []).length)) lines.push("Gợi ý: thêm cách viết khác vào ô từ khoá, xoá ô viền cam, hoặc tắt \"khớp chính xác\" trong Cài đặt.");
    return lines;
  }

  async function copyDiagnostics() {
    const page = location.pathname.startsWith("/search") ? "search" : location.pathname.startsWith("/groups") ? "group" : location.pathname === "/" ? "feed" : "other";
    const report = {
      version: chrome.runtime.getManifest().version, page, sortParam: !!new URL(location.href).searchParams.get("filters"),
      counts: { ...scanStats, samples: undefined }, samples: scanStats.samples,
      dom: {
        main: document.querySelectorAll('[role="main"]').length, feed: document.querySelectorAll('[role="feed"]').length,
        posinset: document.querySelectorAll("[aria-posinset]").length, article: document.querySelectorAll('[role="article"]').length,
        feedUnit: document.querySelectorAll('[data-pagelet^="FeedUnit"]').length, dialogs: document.querySelectorAll('[role="dialog"]').length
      },
      settings: { keywords: settings.keywords.length, exactKeywords: (settings.exactKeywords || []).length, exactMatch: settings.exactMatch,
        minReactions: settings.minReactions, minComments: settings.minComments, minShares: settings.minShares, sortBy: settings.sortBy, enabled: settings.enabled }
    };
    const text = JSON.stringify(report);
    try { await navigator.clipboard.writeText(text); }
    catch (_) { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
    setStatus("Đã chép thông tin chẩn đoán (không chứa nội dung bài). Dán gửi cho người hỗ trợ.");
  }

  async function scan() {
    if (!alive()) return teardown();
    if (settings && settings.enabled && ensureRecentSort()) return;
    if (!settings || !settings.enabled) return render();
    const state = await getState();
    const posts = findPosts();
    Object.assign(scanStats, { posts: posts.length, noText: 0, noKw: 0, commented: 0, lowEng: 0, expanding: 0, samples: [] });
    for (const el of posts) {
      const message = postMessage(el);
      if (scanStats.samples.length < 5) scanStats.samples.push({ len: message.length, tag: el.getAttribute("role") || (el.hasAttribute("aria-posinset") ? "posinset" : "div"), eng: engagement(el).known });
      if (message.length < 2) { expandSeeMore(el); scanStats.noText++; continue; } // đang tải / chỉ có ảnh: chờ lần quét sau
      const author = postAuthor(el);
      const kw = matchKeyword(message); // chỉ xét nội dung bài, không xét tên người đăng
      if (!kw) {
        // Bài bị rút gọn "… Xem thêm": mở ra rồi đọc lại ở lần quét sau (từ khoá có thể ở phần bị ẩn).
        if (expandSeeMore(el)) scanStats.expanding++;
        scanStats.noKw++; continue;
      }
      if (matchedEls.has(el)) continue; // khung này đã có trong danh sách (dù nội dung đổi)
      // Bỏ khung lồng trong / bao ngoài một bài đã có (cùng một bài).
      if ([...matches.values()].some((m) => document.contains(m.el) && (m.el.contains(el) || el.contains(m.el)))) continue;
      const id = postId(el);
      if (matches.has(id)) { const mm = matches.get(id); mm.el = el; mm.eng = engagement(el); matchedEls.add(el); continue; }
      const keys = postKeys(el, id);
      if (settings.skipCommented && alreadyCommented(state, keys)) { markSkipped(el); scanStats.commented++; continue; }
      const eng = engagement(el);
      if (!passesEngagement(eng)) { scanStats.lowEng++; continue; } // chưa đủ tương tác (hoặc số chưa tải): xét lại ở lần quét sau
      el.classList.add("fca-match");
      const snippet = (author ? author + ": " : "") + message.slice(0, 110);
      matches.set(id, { el, kw, snippet, keys, eng, done: false });
      matchedEls.add(el);
    }
    for (const m of matches.values()) if (!m.done && document.contains(m.el)) m.eng = engagement(m.el);
    render();
  }

  let needRescan = false;
  function rescanAll() {
    needRescan = false;
    for (const m of matches.values()) if (m.el) m.el.classList.remove("fca-match");
    matches.clear(); matchedEls = new WeakSet(); scan();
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
    chrome.storage.onChanged.addListener(async (_, area) => {
      if (area !== "sync") return;
      settings = await getSettings(); fillTemplates();
      if (batch) { needRescan = true; return; } // đang chạy đợt: quét lại sau khi đợt xong
      rescanAll();
    });
    let t = null;
    observer = new MutationObserver((muts) => {
      if (!panel || muts.every((m) => panel.contains(m.target))) return;
      clearTimeout(t); t = setTimeout(scan, 700);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    ticker = setInterval(() => render().catch(() => {}), 1000);
    autoTicker = setInterval(() => autoScrollTick().catch(() => {}), 3000);
    scan();
  }

  init();
})();
