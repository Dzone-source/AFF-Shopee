// Chạy trong trang Facebook: tìm bài khớp từ khoá, hiện bảng nổi ở góc phải,
// bấm "Điền & gửi" để điền bình luận từ mẫu và tự nhấn Enter.
(() => {
  if (window.__fcaLoaded) { window.__fcaShow && window.__fcaShow(); return; }
  window.__fcaLoaded = true;
  // Xoá cửa sổ còn sót của bản cũ (sau khi bấm Tải lại plugin).
  document.querySelectorAll("#fca-panel").forEach((el) => el.remove());
  console.log("[Comment Assistant] đã chạy trên", location.href);
  // Trang đang chạy: Facebook hay Threads (threads.com / threads.net).
  const TH = /(^|\.)threads\.(com|net)$/.test(location.hostname);
  const SITE = TH ? "threads" : "facebook";
  STATE_NS = TH ? "th_" : ""; // bộ đếm & danh sách đã bình luận riêng cho Threads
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
  // ---------- Facebook Reels ----------
  const reelsSearch = () => !TH && /^\/search\/(reels|videos)\/?/.test(location.pathname); // trang kết quả tìm Video / Reels
  // Trang xem một reel / video: /reel/…, /watch/?v=…, /<trang>/videos/…
  const onReelPage = () => !TH && (/^\/reel\//.test(location.pathname) || /^\/watch\/?$/.test(location.pathname) && new URLSearchParams(location.search).get("v") || /\/videos\/(?:[^/]+\/)?\d{6,}/.test(location.pathname));
  const reelCards = new WeakSet();
  // Mã của reel / video trong link: "/reel/123" hoặc "/video/123" (watch?v=123, /trang/videos/123).
  const MEDIA_SEL = 'a[href*="/reel/"], a[href*="/watch/?v="], a[href*="/watch?v="], a[href*="/videos/"]';
  const reelPath = (href) => {
    try {
      const u = new URL(href, location.href);
      let mm = u.pathname.match(/\/reel\/([^/?#]+)/); if (mm) return "/reel/" + mm[1];
      if (/^\/watch\/?$/.test(u.pathname) && u.searchParams.get("v")) return "/video/" + u.searchParams.get("v");
      mm = u.pathname.match(/\/videos\/(?:[^/]+\/)?(\d{6,})/); if (mm) return "/video/" + mm[1];
    } catch (_) {}
    return null;
  };
  const mediaUrl = (id) => id.startsWith("/video/") ? "https://www.facebook.com/watch/?v=" + id.slice(7) : "https://www.facebook.com" + id + "/";
  const mediaLink = (card) => [...card.querySelectorAll(MEDIA_SEL)].find((x) => reelPath(x.getAttribute("href")));
  // Mỗi ô reel trong lưới kết quả: khung lớn nhất chỉ chứa link của đúng một reel (ảnh + chú thích).
  // Kết quả trên trang tìm Video / Reels. Mỗi kết quả = khung lớn nhất chứa đúng MỘT video
  // (thẻ <video>, hoặc link reel/video). Facebook thường chỉ điền link thật khi rê chuột, nên không dựa vào link.
  function findReelCards() {
    scanStats.outside = 0;
    const main = document.querySelector('[role="main"]') || document.body;
    const items = (p) => {
      const ids = new Set([...p.querySelectorAll(MEDIA_SEL)].map((x) => reelPath(x.getAttribute("href"))).filter(Boolean));
      return Math.max(p.querySelectorAll("video").length, ids.size);
    };
    const seeds = [...main.querySelectorAll("video"), ...[...main.querySelectorAll(MEDIA_SEL)].filter((x) => reelPath(x.getAttribute("href")))];
    const found = new Set();
    for (const n of seeds) {
      if (n.closest('#fca-panel, [role="dialog"]') || n.closest(CHAT_AREA)) continue;
      let card = n;
      for (let i = 0; i < 16 && card.parentElement && card.parentElement !== main; i++) {
        if (items(card.parentElement) > 1) break;
        card = card.parentElement;
      }
      found.add(card);
    }
    let cards = [...found].filter((c) => ![...found].some((o) => o !== c && o.contains(c)));
    // Kết quả dạng bài viết đầy đủ (role=article / aria-posinset) -> dùng khung bài viết (bình luận như bài thường).
    const posts = findPostsFB().filter((pp) => pp !== main && !pp.contains(main));
    cards = cards.filter((c) => !posts.some((pp) => pp.contains(c) || c.contains(pp)));
    cards.forEach((c) => reelCards.add(c));
    const all = [...posts, ...cards];
    scanStats.frames = all.length;
    return all;
  }
  // Rê chuột qua các link trong khung để Facebook điền link thật (link thời gian của bài/video).
  function revealLinks(card) {
    for (const x of card.querySelectorAll("a")) {
      x.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      x.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    }
  }
  // Chú thích của reel trong lưới (bỏ số lượt xem, thời lượng).
  function reelCaption(card) {
    return visibleText(card).replace(/\d[\d.,]*\s*(k|n|tr|m)?\s*(lượt xem|views?)/gi, " ").replace(/\b\d{1,2}:\d{2}\b/g, " ").replace(/\s+/g, " ").trim();
  }

  // ---------- Threads: mỗi bài là một khối "pressable" có link /@tên/post/mã ----------
  const TH_POST_SEL = 'div[data-pressable-container="true"]';
  // Trang một bài (…/post/…): các khung bên dưới là TRẢ LỜI, không phải bài -> không lấy.
  const threadsPostPage = () => TH && /\/post\//.test(location.pathname);
  function findPostsThreads() {
    scanStats.outside = 0;
    if (threadsPostPage()) { scanStats.frames = 0; return []; }
    let all = [...document.querySelectorAll(TH_POST_SEL)];
    if (!all.length) {
      // Dự phòng: khung gần nhất chứa link thời gian của bài và nút Trả lời.
      all = [...document.querySelectorAll('a[href*="/post/"] time')].map((t) => {
        let e = t.closest("a");
        for (let i = 0; i < 8 && e && e.parentElement; i++) { e = e.parentElement; if (threadsReplyButton(e)) return e; }
        return null;
      }).filter(Boolean);
    }
    all = all.filter((el) => {
      if (el.closest('#fca-panel, [role="dialog"]')) { scanStats.outside++; return false; } // bỏ bài hiện trong khung soạn trả lời
      return true;
    });
    const top = [...new Set(all)].filter((el) => !all.some((o) => o !== el && o.contains(el)));
    scanStats.frames = top.length;
    return top;
  }
  function threadsReplyButton(el) {
    const svg = [...el.querySelectorAll("svg[aria-label]")].find((s) => /^(reply|trả lời|phản hồi|comment|bình luận)$/i.test((s.getAttribute("aria-label") || "").trim()));
    if (svg) return svg.closest('[role="button"], button, a') || svg.parentElement;
    // Biểu tượng không có nhãn: nút Trả lời là biểu tượng thứ 2 trong hàng nút (♡ 💬 🔁 ✈).
    const ar = threadsActionRow(el);
    return ar && ar.icons[1] ? (ar.icons[1].closest('[role="button"], button') || ar.icons[1].parentElement) : null;
  }
  function postMessageThreads(el) {
    const seen = new Set(), out = [];
    for (const d of el.querySelectorAll('span[dir="auto"], div[dir="auto"]')) {
      if (d.closest('a[href], [role="button"], button, time, h1, h2, h3')) continue; // tên người đăng, nút, thời gian
      const outer = d.parentElement && d.parentElement.closest('span[dir="auto"], div[dir="auto"]');
      if (outer && el.contains(outer) && !outer.closest('a[href], [role="button"], button')) continue;
      const t = blockText(d);
      if (t.length < 2 || /^[\d.,\s]+[kmn]?$/i.test(t) || /^(dịch|translate|xem bản dịch|see translation|tác giả|author)$/i.test(t) || seen.has(t)) continue;
      seen.add(t); out.push(t);
    }
    const txt = out.join(" ").trim();
    return txt.length >= 2 ? txt : threadsTextFallback(el);
  }
  // Dự phòng khi Threads đổi cấu trúc (nội dung nằm trong link / nút bấm…): đọc chữ hiện trên khung bài,
  // bỏ tên người đăng, thời gian, số đếm và chữ của các nút.
  const TH_UI_LINE = /^(dịch|translate|xem bản dịch|see translation|tác giả|author|xem thêm|more|thêm|trả lời|reply|thích|like|đăng lại|repost|chia sẻ|share|theo dõi|follow|đã chỉnh sửa|edited|ghim|pinned|·|•)$/i;
  const TH_TIME_LINE = /^(\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm|s|m|h|d|w|y)|\d{1,2}\/\d{1,2}(\/\d{2,4})?|hôm qua|yesterday|vừa xong|just now)$/i;
  function threadsTextFallback(el) {
    const author = postAuthorThreads(el);
    const c = el.cloneNode(true);
    // bỏ tên người đăng, thời gian, nút bấm (Thích / Trả lời…), biểu tượng
    c.querySelectorAll('time, [role="button"], button, svg, img, video').forEach((x) => x.remove());
    c.querySelectorAll('a[href]').forEach((a) => { if ((a.textContent || "").trim() === author || !(a.textContent || "").trim()) a.remove(); });
    c.querySelectorAll("div, p, br, li").forEach((x) => x.after("\n"));
    return (c.textContent || "").split("\n").map((l) => l.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()).filter((l) =>
      l.length >= 2 && l !== author && !TH_UI_LINE.test(l) && !TH_TIME_LINE.test(l) && !/^[\d.,\s]+[kmn]?$/i.test(l)
    ).join(" ").trim();
  }
  function postAuthorThreads(el) {
    const a = [...el.querySelectorAll('a[href^="/@"], a[href*="threads.com/@"], a[href*="threads.net/@"]')].find((x) => !/\/post\//.test(x.getAttribute("href") || "") && (x.textContent || "").trim());
    return a ? a.textContent.trim().slice(0, 40) : "";
  }
  // Số đếm (Thích / Trả lời / Đăng lại) của bài Threads. Số có thể nằm trong nút chứa biểu tượng hoặc
  // ở ô bên cạnh: đi lên từ biểu tượng tới khung chỉ chứa MỘT biểu tượng hành động rồi đọc số trong đó.
  const TH_ACT = /^(like|unlike|thích|bỏ thích|reply|trả lời|phản hồi|comment|bình luận|repost|đăng lại|share|chia sẻ)$/i;
  function engagementThreads(el) {
    const acts = [...el.querySelectorAll("svg[aria-label]")].filter((s) => TH_ACT.test((s.getAttribute("aria-label") || "").trim()));
    const get = (re) => {
      const s = acts.find((x) => re.test((x.getAttribute("aria-label") || "").trim()));
      if (!s) return null;
      let n = s.parentElement;
      for (let i = 0; i < 5 && n && n !== el; i++, n = n.parentElement) {
        if (acts.filter((x) => n.contains(x)).length > 1) break; // khung đã chứa nút khác: dừng
        const v = parseCount(n.getAttribute("aria-label")) ?? parseCount((n.textContent || "").trim());
        if (v != null) return v;
        // số nằm ở phần tử ngay sau (không phải nút khác)
        const sib = n.nextElementSibling;
        if (sib && !acts.some((x) => sib.contains(x))) { const w = parseCount((sib.textContent || "").trim()); if (w != null) return w; }
      }
      return 0; // có nút nhưng không có số = 0
    };
    let r = get(/^(like|unlike|thích|bỏ thích)$/i), c = get(/^(reply|trả lời|phản hồi|comment|bình luận)$/i), sh = get(/^(repost|đăng lại)$/i);
    // Đọc thêm theo vị trí trong hàng nút và lấy số lớn hơn (nhãn có thể có mà số lại nằm chỗ khác -> đọc ra 0).
    const [pr, pc, ps] = threadsCountsByPosition(el);
    const mx = (a, b) => (a == null ? b : b == null ? a : Math.max(a, b));
    r = mx(r, pr); c = mx(c, pc); sh = mx(sh, ps);
    const score = (r || 0) + 2 * (c || 0) + 3 * (sh || 0);
    return { r, c, s: sh, score, known: r != null || c != null || sh != null };
  }
  // Không có nhãn trên biểu tượng: đọc theo VỊ TRÍ trong hàng nút dưới bài (♡ thích, 💬 trả lời, 🔁 đăng lại, ✈ chia sẻ).
  // Hàng nút = khung nhỏ nhất chứa từ 3 biểu tượng (svg) trở lên nằm cạnh nhau, ở cuối bài.
  const TH_NUM = /^\d[\d.,]*\s*(k|n|m|tr|b)?$/i;
  function threadsActionRow(el) {
    let scope = el;
    // Bài trên Threads có thể chỉ là phần chữ; hàng nút nằm ở khung cha (không chứa bài khác).
    for (let i = 0; i < 4 && scope.parentElement; i++) {
      if (scope.querySelectorAll("svg").length >= 3) break;
      const up = scope.parentElement;
      if ([...up.querySelectorAll(TH_POST_SEL)].some((o) => !scope.contains(o) && !o.contains(scope))) break;
      scope = up;
    }
    const svgs = [...scope.querySelectorAll("svg")].filter((v) => { const b = v.getBoundingClientRect(); return b.width > 0 && b.width < 40 && !v.closest("#fca-panel"); });
    if (svgs.length < 3) return null;
    // Nhóm các biểu tượng nằm cùng một dòng, lấy dòng cuối cùng có ≥ 3 biểu tượng.
    const rows = new Map();
    for (const v of svgs) { const y = Math.round(v.getBoundingClientRect().top / 6); (rows.get(y) || rows.set(y, []).get(y)).push(v); }
    const row = [...rows.entries()].filter(([, l]) => l.length >= 3).sort((a, b) => b[0] - a[0])[0];
    if (!row) return null;
    return { scope, icons: row[1].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left) };
  }
  function threadsCountsByPosition(el) {
    const ar = threadsActionRow(el);
    if (!ar) return [null, null, null];
    const { scope, icons } = ar;
    const val = (v, next) => {
      // chữ số nằm giữa biểu tượng này và biểu tượng kế tiếp trên cùng dòng
      const vb = v.getBoundingClientRect(), mid = vb.top + vb.height / 2, left = vb.right, right = next ? next.getBoundingClientRect().left : left + 80;
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      for (let t; (t = walker.nextNode());) {
        const txt = (t.textContent || "").trim();
        if (!TH_NUM.test(txt) || !t.parentElement) continue;
        const b = t.parentElement.getBoundingClientRect();
        if (b.width && Math.abs(b.top + b.height / 2 - mid) < 14 && b.left >= left - 2 && b.left < right) return parseCount(txt);
      }
      return 0;
    };
    return [val(icons[0], icons[1]), val(icons[1], icons[2]), val(icons[2], icons[3])];
  }


  function findPosts() {
    if (TH) return findPostsThreads();
    if (reelsSearch()) return findReelCards();
    return findPostsFB();
  }
  function findPostsFB() {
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
  const SEE_LESS = /^(ẩn bớt|see less)$/i;
  function blockText(node) {
    let t = "";
    try { t = node.innerText || ""; } catch (_) {}
    if (!t.trim()) t = visibleText(node);
    return t.replace(/\u00a0/g, " ").replace(/(…|\.\.\.)?\s*(xem thêm|see more|ẩn bớt|see less)\s*$/i, "")
      .replace(/\s+/g, " ").replace(/(\bFacebook\b\s*){2,}/g, " ").trim();
  }
  function inCommentOf(node, el) {
    const art = node.closest('[role="article"]');
    return !!art && art !== el && el.contains(art) && isComment(art);
  }
  const DIR_SEL = 'div[dir="auto"], span[dir="auto"]';

  // Nội dung bài viết: ưu tiên khối "message" của Facebook, sau đó các đoạn văn bản dir="auto".
  function postMessage(el) {
    if (TH) return postMessageThreads(el);
    if (reelCards.has(el)) { const t = postMessageFB(el, true); if (t) return t; return reelCaption(el); } // kết quả video: ưu tiên phần mô tả
    return postMessageFB(el);
  }
  function postMessageFB(el, noFallback) {
    // Bài chia sẻ lại: có lời của người chia sẻ + nội dung bài gốc lồng bên trong -> đọc CẢ HAI.
    const msgs = [...el.querySelectorAll(MSG_SEL)].filter((m) => !inCommentOf(m, el) && !(m.parentElement && m.parentElement.closest(MSG_SEL)));
    if (msgs.length) {
      const seen = new Set(), out = [];
      const add = (t) => { if (t && !seen.has(t) && ![...seen].some((x) => x.includes(t))) { seen.add(t); out.push(t); } };
      msgs.forEach((m) => add(blockText(m)));
      // Đoạn văn dài nằm ngoài khối "message" (vd. nội dung bài gốc được chia sẻ).
      for (const d of el.querySelectorAll(DIR_SEL)) {
        if (msgs.some((m) => m.contains(d)) || inCommentOf(d, el) || d.closest("form, h2, h3, h4, a[href]")) continue;
        const outer = d.parentElement && d.parentElement.closest(DIR_SEL);
        if (outer && el.contains(outer) && !msgs.some((m) => m.contains(outer))) continue;
        const t = blockText(d);
        if (t.length >= 40) add(t);
      }
      if (out.length) return out.join(" ").trim();
    }
    const seen = new Set(), out = [];
    for (const d of el.querySelectorAll(DIR_SEL)) {
      if (inCommentOf(d, el) || d.closest("form, h2, h3, h4")) continue; // bỏ bình luận, tiêu đề, ô nhập
      const b = d.closest('[role="button"]');
      if (b && el.contains(b) && (b.textContent || "").length < 60) continue; // nút nhỏ
      const outer = d.parentElement && d.parentElement.closest(DIR_SEL);
      if (outer && el.contains(outer)) continue; // chỉ lấy khối ngoài cùng (giữ nguyên câu)
      const t = blockText(d);
      if (t.length < 2 || t === "Facebook" || SEE_MORE.test(t) || SEE_LESS.test(t) || seen.has(t)) continue;
      seen.add(t); out.push(t);
    }
    if (out.length) return out.join(" ").trim();
    if (noFallback) return "";
    // Dự phòng: toàn bộ chữ hiển thị của bài, trừ tiêu đề (tên người đăng), bình luận, nút, ô nhập.
    const author = postAuthor(el);
    let t = visibleText(el);
    if (author && t.startsWith(author)) t = t.slice(author.length).trim();
    return t;
  }

  // Bấm "Xem thêm" để mở phần bài bị rút gọn (mỗi bài một lần). Không bấm link, không bấm "Xem thêm bình luận".
  const expanded = new WeakSet();
  function expandSeeMore(el) {
    if (TH) return false; // Threads: bài hiện đủ nội dung; "Xem thêm" ở trang tìm kiếm là link sang trang khác -> không bấm
    const btns = [...el.querySelectorAll('[role="button"], span, div')].filter((b) =>
      SEE_MORE.test((b.textContent || "").trim()) && b.children.length <= 1 && !b.closest("a[href]") && !inCommentOf(b, el) && !b.closest("form"))
      .map((b) => b.closest('[role="button"]') || b).filter((b) => !expanded.has(b));
    for (const b of new Set(btns)) { expanded.add(b); b.click(); }
    return btns.length > 0;
  }

  function postAuthor(el) {
    if (TH) return postAuthorThreads(el);
    const h = el.querySelector("h2 strong, h3 strong, h4 strong, h2 a, h3 a, h4 a, strong a, a strong");
    const t = h ? visibleText(h) : "";
    return t && t !== "Facebook" ? t.slice(0, 40) : "";
  }

  // Các "dấu vân tay" của bài: link bài (nếu có) + nội dung. Dùng để nhớ bài đã bình luận
  // kể cả khi tải lại trang hoặc Facebook ẩn link.
  function postKeys(el, id) {
    const keys = new Set([id]);
    const msg = postMessage(el);
    if (msg) keys.add(authorKey(el, msg));
    return [...keys];
  }
  const clip = (msg) => msg.replace(/\s+/g, " ").trim().slice(0, 60);
  // Khoá theo NGƯỜI ĐĂNG + PHẦN ĐẦU nội dung: bình luận mới hiện ở cuối bài nên phần đầu không đổi.
  // Có tên người đăng nên 2 người đăng cùng một nội dung (chia sẻ lại thông báo) vẫn là 2 bài khác nhau.
  function authorKey(el, msg) { return "a:" + postAuthor(el) + "|" + clip(msg); }
  // Khoá cũ (bản ≤ 1.15, "t:" + nội dung) vẫn được đọc để không bình luận lại bài cũ, nhưng không ghi mới.
  // Cùng một bài nhưng nội dung đọc được dài/ngắn khác nhau (đã mở "Xem thêm" hay chưa):
  // khớp theo phần đầu, chỉ khi phần chung đủ dài (≥ 30 ký tự) để không nhầm 2 bài mở đầu giống nhau.
  function sameText(a, b) {
    if (a === b) return true;
    const [s, l] = a.length <= b.length ? [a, b] : [b, a];
    const body = s.slice(2); // bỏ "t:"
    return body.length >= 30 && l.startsWith(s);
  }
  const splitKey = (k) => { const i = k.indexOf("|"); return [k.slice(2, i), k.slice(i + 1)]; };
  // Trả về khoá đã lưu khớp với bài (để giải thích / gỡ đánh dấu), hoặc null.
  function commentedMatch(state, keys) {
    for (const k of keys) {
      if (!k || k === "t:") continue;
      if (k.startsWith("a:")) {
        const legacy = "t:" + k.slice(k.indexOf("|") + 1);
        const [au, tx] = splitKey(k);
        const hit = state.commentedIds.find((c) => {
          if (c.startsWith("t:")) return sameText(c, legacy);
          if (!c.startsWith("a:")) return false;
          const [cau, ctx] = splitKey(c);
          // Tên người đăng có lúc chưa tải kịp (trống): khi đó chỉ so nội dung.
          return (cau === au || !cau || !au) && sameText("t:" + ctx, "t:" + tx);
        });
        if (hit) return hit;
      } else if (state.commentedIds.includes(k)) return k;
    }
    return null;
  }
  // "Bình luận cả bài đã bình luận trước đó" (recommentOld): bỏ qua lịch sử cũ, chỉ tránh bình luận
  // 2 lần vào cùng một bài trong tab này (danh sách riêng của tab, mất khi đóng tab).
  const TAB_DONE = "fca-done-tab";
  function tabDone() { try { return JSON.parse(sessionStorage.getItem(TAB_DONE) || "[]"); } catch (_) { return []; } }
  function addTabDone(keys) {
    try { const l = tabDone().filter((k) => !keys.includes(k)); sessionStorage.setItem(TAB_DONE, JSON.stringify([...l.slice(-499), ...keys])); } catch (_) {}
  }
  const doneState = (state) => (settings && settings.recommentOld ? { commentedIds: tabDone() } : state);
  const alreadyCommented = (state, keys) => !!commentedMatch(doneState(state), keys);
  function dupReason(saved) {
    if (saved.startsWith("t:")) return `trùng nội dung với bài đã bình luận (danh sách cũ, không có tên người đăng): "${saved.slice(2, 50)}…"`;
    if (saved.startsWith("a:")) { const [au, tx] = splitKey(saved); return `trùng ${au ? "người đăng \"" + au + "\" và " : ""}phần đầu nội dung với bài đã bình luận: "${tx.slice(0, 50)}…"`; }
    return `trùng link với bài đã bình luận (${saved})`;
  }

  const idOf = new WeakMap();
  function postId(el) {
    if (idOf.has(el)) return idOf.get(el);
    const id = computeId(el);
    idOf.set(el, id); // ghi nhớ: sau khi bình luận, nội dung bài đổi (có thêm bình luận) nhưng vẫn là bài cũ
    return id;
  }
  function computeId(el) {
    if (reelCards.has(el)) { const a = mediaLink(el); const p = a && reelPath(a.getAttribute("href")); if (p) return p; }
    if (TH) {
      // Link thời gian của bài: /@tên/post/MÃ (bỏ phần /media, ?xmt=...)
      const links = [...el.querySelectorAll('a[href*="/post/"]')];
      const a = links.find((x) => x.querySelector("time")) || links[0];
      if (a) { try { const mm = new URL(a.href).pathname.match(/\/@[^/]+\/post\/[^/?#]+/); if (mm) return mm[0]; } catch (_) {} }
      return authorKey(el, postMessage(el));
    }
    for (const a of el.querySelectorAll('a[href*="/posts/"], a[href*="story_fbid"], a[href*="/permalink/"], a[href*="/videos/"], a[href*="/reel/"], a[href*="/photo"][href*="fbid="]')) {
      const art = a.closest('[role="article"]');
      if (art && art !== el && el.contains(art) && isComment(art)) continue; // link trong bình luận
      try {
        const u = new URL(a.href);
        if (u.searchParams.get("comment_id")) continue;
        return u.pathname + (u.searchParams.get("story_fbid") || u.searchParams.get("fbid") || "");
      } catch (_) {}
    }
    return authorKey(el, postMessage(el));
  }

  // Ở trang tìm kiếm (/search/...?q=...), dùng luôn từ khoá đang tìm.
  // Từ khoá trong địa chỉ trang tìm kiếm (bỏ ngoặc kép nếu tìm theo cụm).
  function urlQuery() {
    if (!location.pathname.startsWith("/search")) return null;
    const q = (new URLSearchParams(location.search).get("q") || "").trim().replace(/^"(.*)"$/, "$1").trim();
    return q || null;
  }
  function searchKeyword() {
    if (TH) return null; // Threads đổi ?q= theo từng chữ đang gõ -> chỉ dùng từ khoá đã đặt
    return urlQuery();
  }
  function activeKeywords() {
    const q = searchKeyword();
    return q ? [q, ...settings.keywords] : settings.keywords;
  }

  // ---------- Số tương tác của bài: cảm xúc / bình luận / chia sẻ ----------
  const RE_COMMENTS = /^(\d[\d.,]*\s*(?:k|n|tr|m)?)\s*(bình luận|comments?)$/iu;
  const RE_SHARES = /^(\d[\d.,]*\s*(?:k|n|tr|m)?)\s*(lượt chia sẻ|chia sẻ|shares?)$/iu;
  function engagement(el) {
    if (TH) return engagementThreads(el);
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
  // NFKC: chữ "kiểu" (𝐌𝐚̂́𝐭 𝐱𝐞, 𝘮𝘢̂́𝘵 𝘹𝘦) cũng đọc thành "mất xe"; bỏ ký tự vô hình Facebook chèn vào.
  const norm = (t) => (t || "").normalize("NFKC").replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  // Bỏ dấu để nhận ra bài "gần giống" từ khoá (chỉ dùng cho danh sách bài bị bỏ qua).
  const loose = (t) => norm(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  function nearKeyword(text) {
    const t = loose(text);
    const kws = (settings.exactKeywords && settings.exactKeywords.length) ? settings.exactKeywords : activeKeywords();
    return kws.find((k) => { const w = loose(k).split(/\s+/).filter(Boolean); return w.length && w.every((x) => t.includes(x)); }) || null;
  }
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
    if (settings.requireKeyword === false) return "tất cả"; // công tắc "Bắt buộc khớp từ khoá" đang tắt
    // Ô "Bắt buộc chứa chính xác" có nội dung -> chỉ bài chứa nguyên văn một trong các cụm đó.
    if (settings.exactKeywords && settings.exactKeywords.length) return settings.exactKeywords.find((k) => hasPhrase(t, k)) || null;
    if (settings.exactMatch) return activeKeywords().find((k) => hasPhrase(t, k)) || null;
    // Chế độ gần đúng (cũ): chứa chuỗi là được; ở trang tìm kiếm coi mọi kết quả là khớp.
    return activeKeywords().find((k) => k && t.includes(norm(k))) || searchKeyword();
  }

  // ---------- Thao tác bình luận ----------
  // Điền nội dung vào ô bình luận. Dán (paste) trước: trình soạn thảo của Facebook xử lý dán như khi bạn
  // Ctrl+V, nên link (vd. s.shopee.vn/...) được nhận thành link bấm được. Không được thì gõ chèn chữ như cũ.
  async function fillBox(box, text) {
    const flat = (t) => (t || "").replace(/\s+/g, " ").trim();
    document.execCommand("selectAll", false, null);
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    } catch (_) {}
    await sleep(400);
    if (!flat(box.innerText).includes(flat(text).slice(0, 30))) {
      document.execCommand("selectAll", false, null);
      document.execCommand("insertText", false, text);
    }
    // Link ở cuối câu: thêm một dấu cách để Facebook nhận link xong rồi mới gửi.
    if (/https?:\/\/\S+$|\b[\w-]+\.[a-z]{2,}\/\S*$/i.test(text.trim())) {
      try { const sel = getSelection(); sel.selectAllChildren(box); sel.collapseToEnd(); } catch (_) {} // con trỏ về cuối
      document.execCommand("insertText", false, " ");
    }
    await sleep(300);
  }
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

  function commentButton(post) {
    const cands = [...post.querySelectorAll('[role="button"], [aria-label]')].filter((el) => !inCommentOf(el, post) && !el.closest("form"));
    return cands.find((el) => {
      const l = (el.getAttribute("aria-label") || el.textContent || "").trim().toLowerCase();
      return /^(bình luận|viết bình luận|comment|leave a comment|write a comment)/.test(l);
    }) || cands.find((el) => /(^|\s)(bình luận|comments?)$/i.test((el.getAttribute("aria-label") || "").trim())) || null; // "22 bình luận"
  }
  function openCommentBox(post) {
    if (TH) { const b = threadsReplyButton(post); if (b) b.click(); return !!b; }
    const btn = commentButton(post);
    if (btn) btn.click();
    return !!btn;
  }

  // Chỉ chấp nhận ô nhập là ô BÌNH LUẬN — không bao giờ là ô nhắn tin.
  function isCommentBox(box) {
    if (TH) return !!box && !box.closest("#fca-panel"); // Threads: ô soạn trả lời (trong bài hoặc trong khung trả lời vừa mở)
    if (!box || box.closest(NOT_POST_AREA)) return false;
    const l = ((box.getAttribute("aria-label") || "") + " " + (box.getAttribute("aria-placeholder") || "")).toLowerCase();
    return /bình luận|comment|trả lời|reply|phản hồi/.test(l);
  }

  function boxInPost(post) {
    if (TH) return null; // Threads: luôn mở khung "Trả lời" của đúng bài
    return [...post.querySelectorAll(BOX_SEL)].find(isCommentBox) || null;
  }

  // ----- Hộp thoại bài viết (Facebook mở bài trong cửa sổ nổi khi bấm "Bình luận" ở trang tìm kiếm) -----
  function postDialogs() {
    // Threads: chỉ tính khung đang HIỆN (Threads giữ sẵn khung ẩn trên trang).
    if (TH) return [...document.querySelectorAll('div[role="dialog"]')].filter((d) => { const r = d.getBoundingClientRect(); return d.isConnected && !d.closest("#fca-panel") && r.width > 0 && r.height > 0; });
    return [...document.querySelectorAll('div[role="dialog"]')]
      .filter((d) => d.isConnected && !d.closest("#fca-panel") && !d.matches(NOT_POST_AREA) && !d.closest(NOT_POST_AREA));
  }

  async function closePostDialogs() {
    for (let i = 0; i < 3; i++) {
      const open = postDialogs();
      if (!open.length) return true;
      for (const d of open) {
        const btn = d.querySelector('[aria-label="Đóng"], [aria-label="Close"], [aria-label="Đóng hộp thoại"]') ||
          [...d.querySelectorAll('[role="button"], button')].find((b) => /^(ok|đóng|close|đã hiểu|got it|xong|done|cancel|hủy|huỷ|discard|bỏ|loại bỏ|bỏ qua)$/i.test((b.textContent || "").trim()));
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
  // Threads: sau khi bấm Trả lời, ô soạn có thể hiện trong khung "Trả lời" (dialog, có khi là khung dùng lại)
  // hoặc ngay dưới bài; ô có thể không có role="textbox". Nhận ô soạn MỚI hiện ra sau khi bấm.
  const TH_EDIT_SEL = '[contenteditable="true"]';
  const thEditables = () => [...document.querySelectorAll(TH_EDIT_SEL)].filter((b) => !b.closest("#fca-panel") && !b.parentElement?.closest(TH_EDIT_SEL) && visible(b));
  async function findBoxForThreads(post, message) {
    const before = new Set(thEditables());
    const btn = threadsReplyButton(post);
    if (!btn) return { box: null, dialog: null, why: "không thấy nút Trả lời của bài" };
    btn.click();
    const box = await waitFor(() => {
      const eds = thEditables();
      return eds.find((b) => !before.has(b) && b.closest('[role="dialog"]')) || eds.find((b) => !before.has(b))
        || eds.find((b) => b.closest('[role="dialog"]') && (b.innerText || "").trim() === "") || null;
    }, 7000);
    if (!box) return { box: null, dialog: null, why: `bấm Trả lời rồi nhưng không thấy ô soạn (ô soạn trên trang: ${thEditables().length})` };
    const dialog = box.closest('[role="dialog"]');
    if (dialog && !dialogMatchesPost(dialog, message)) return { box: null, dialog, mismatch: true };
    return { box, dialog };
  }
  async function findBoxFor(post, message) {
    if (TH) return findBoxForThreads(post, message);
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

  // Nút gửi trả lời trên Threads: nút có chữ "Đăng/Post", hoặc nút tròn chỉ có biểu tượng mũi tên (nhãn nằm trên
  // nút hoặc trên biểu tượng). Không nhận được nhãn thì lấy nút-chỉ-có-biểu-tượng nằm bên phải ô soạn, xa nhất.
  const RE_TH_SEND = /^(post|đăng|reply|trả lời|gửi|send|đăng trả lời|post reply)$/i;
  const RE_TH_NOT_SEND = /mở rộng|expand|phóng to|thêm|add|đính kèm|attach|gif|emoji|biểu tượng|ảnh|photo|image|video|thăm dò|poll|vị trí|location|hashtag|chủ đề|topic|hủy|cancel|đóng|close/i;
  // Tìm nút gửi trả lời. Trả về { btn, how } (how: mô tả để báo lỗi).
  function findThreadsSend(box) {
    const labelOfBtn = (b) => {
      const svg = b.querySelector("svg[aria-label]");
      return ((b.textContent || "").trim() || (b.getAttribute("aria-label") || "").trim() || (svg ? svg.getAttribute("aria-label").trim() : ""));
    };
    const enabled = (b) => b.getAttribute("aria-disabled") !== "true" && !b.disabled && !b.closest("#fca-panel") && !box.contains(b) && !b.contains(box);
    const dlg = box.closest('[role="dialog"]');
    const br = box.getBoundingClientRect();
    const sameRowRight = (b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= br.right - 40 && r.top < br.bottom + 30 && r.bottom > br.top - 30; };
    for (let n = box.parentElement, i = 0; n && i < 10; n = n.parentElement, i++) {
      const cands = [...n.querySelectorAll('[role="button"], button, [tabindex], a')].filter(enabled);
      const byLabel = cands.find((b) => RE_TH_SEND.test(labelOfBtn(b)));
      if (byLabel) return { btn: byLabel, how: `"${labelOfBtn(byLabel)}"` };
      // nút chỉ có biểu tượng (kể cả khung không có role), cùng hàng với ô soạn, bên phải
      const iconHolders = [...n.querySelectorAll("svg")].map((v) => v.closest('[role="button"], button, [tabindex], a') || v.parentElement)
        .filter((b) => b && enabled(b) && !(b.textContent || "").trim() && !RE_TH_NOT_SEND.test(labelOfBtn(b)) && sameRowRight(b));
      const icons = [...new Set(iconHolders)].sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right);
      if (icons[0]) return { btn: icons[0], how: `nút biểu tượng ${labelOfBtn(icons[0]) ? '"' + labelOfBtn(icons[0]) + '"' : "không nhãn"}` };
      if (n === dlg) break;
    }
    return { btn: null, how: "không thấy nút gửi" };
  }
  // Bấm như chuột thật (một số nút chỉ phản hồi pointerdown / mousedown, không chỉ click).
  function realClick(el) {
    const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    try { el.dispatchEvent(new PointerEvent("pointerdown", { ...o, pointerId: 1, isPrimary: true })); } catch (_) {}
    el.dispatchEvent(new MouseEvent("mousedown", o));
    try { el.dispatchEvent(new PointerEvent("pointerup", { ...o, pointerId: 1, isPrimary: true })); } catch (_) {}
    el.dispatchEvent(new MouseEvent("mouseup", o));
    el.click();
  }
  let lastSendHow = "";
  async function clickThreadsPost(box0) {
    // Chỉ coi là ĐÃ GỬI khi: không còn ô soạn nào chứa câu vừa điền, HOẶC câu đó hiện thành trả lời trên trang
    // (ngoài ô soạn và khung tiện ích). Threads có thể vẽ lại ô soạn (phần tử cũ biến mất nhưng chữ vẫn còn) —
    // khi đó tìm lại ô soạn đang chứa câu đó và gửi tiếp bằng ô mới.
    const snip = (box0.innerText || "").replace(/\s+/g, " ").trim().slice(0, 30);
    const occ = (el) => (el && el.isConnected ? (el.innerText || "").replace(/\s+/g, " ").split(snip).length - 1 : 0);
    const editors = () => [...document.querySelectorAll('[contenteditable="true"]')].filter((e) => !e.parentElement?.closest('[contenteditable="true"]') && !e.closest("#fca-panel"));
    const inEditors = () => editors().reduce((n, e) => n + occ(e), 0);
    const outside = () => occ(document.body) - occ(document.getElementById("fca-panel")) - inEditors();
    const live = () => (box0.isConnected && occ(box0) ? box0 : editors().find((e) => occ(e)) || null);
    if (!snip) return false;
    const base = outside();
    const sent = () => inEditors() === 0 || outside() > base;
    lastSendHow = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const box = live();
      if (!box) return sent();
      const { btn, how } = findThreadsSend(box);
      lastSendHow += (lastSendHow ? "; " : "") + how;
      if (btn) {
        btn.click();
        if (await waitFor(() => sent() || null, 4000)) return true;
        if (btn.isConnected && btn.getAttribute("aria-disabled") !== "true" && live() === box) {
          realClick(btn); lastSendHow += ", đã bấm lại";
          if (await waitFor(() => sent() || null, 4000)) return true;
        }
      }
      const b2 = live();
      if (!b2) return sent();
      if (b2 !== box) { lastSendHow += ", ô soạn được vẽ lại"; continue; } // thử lại với ô soạn mới
      // Phím tắt đăng: Ctrl/⌘ + Enter trong ô soạn.
      b2.focus();
      for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
        b2.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true, ...mod }));
        if (await waitFor(() => sent() || null, 2500)) { lastSendHow += ", gửi bằng Ctrl+Enter"; return true; }
      }
      break;
    }
    return false;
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

  // ---------- Trạng thái bình luận sau khi gửi: chờ duyệt / bị ẩn / không đăng được ----------
  const RE_PENDING = /(chờ (quản trị viên |admin )?(phê |xét |kiểm )?duyệt|đang chờ (phê |xét )?duyệt|pending( approval)?$|awaiting approval|needs? (admin )?approval|will be visible once approved)/i;
  const RE_HIDDEN = /(bình luận.{0,20}(bị ẩn|đã ẩn|bị gỡ|bị xoá|bị xóa)|đã bị ẩn|chỉ (bạn|mình bạn) (mới )?(có thể )?(nhìn|xem) thấy|only you can see|comment.{0,20}(hidden|removed)|hidden from others|không thể đăng|không đăng được|couldn'?t post|can'?t post|unable to post|vi phạm tiêu chuẩn cộng đồng|goes against our community standards|bị chặn tạm thời|temporarily blocked)/i;
  // Theo dõi chữ MỚI xuất hiện quanh bài vừa bình luận (nhãn dưới bình luận, thông báo, hộp thoại).
  function watchCommentStatus(post, dialog, sentText) {
    const hits = [];
    const relevant = (e) => {
      if (!e || e.closest("#fca-panel")) return false;
      if (post.contains(e) || (dialog && dialog.contains(e))) return true;
      const main = e.closest('[role="main"]');
      return !main || !!e.closest('[role="dialog"], [role="alert"], [role="status"]'); // thông báo nổi, không phải bài khác
    };
    const test = (txt, e) => {
      const t = (txt || "").replace(/\s+/g, " ").trim();
      if (!t || t.length > 200 || (sentText && t.includes(sentText.slice(0, 20)))) return;
      if (!relevant(e)) return;
      if (RE_HIDDEN.test(t)) hits.push("hidden");
      else if (RE_PENDING.test(t)) hits.push("pending");
    };
    const obs = new MutationObserver((muts) => {
      for (const mu of muts) {
        if (mu.type === "characterData") { test(mu.target.data, mu.target.parentElement); continue; }
        for (const n of mu.addedNodes) {
          if (n.nodeType === 3) { test(n.data, n.parentElement); continue; }
          if (n.nodeType !== 1) continue;
          const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
          let x, k = 0;
          while ((x = w.nextNode()) && k++ < 400) test(x.data, x.parentElement);
          const al = n.getAttribute && n.getAttribute("aria-label"); if (al) test(al, n);
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    return {
      status: () => hits.includes("hidden") ? "hidden" : hits.includes("pending") ? "pending" : null,
      stop: () => obs.disconnect()
    };
  }
  // Bài không bình luận được: ghi lý do để hiện trong danh sách.
  function skipPost(m, why) {
    m.done = true; m.status = "skip"; m.why = why;
    setStatus("Bỏ qua bài: " + why + ".");
    return false;
  }
  const STATUS_LABEL = { before: "↩ đã bình luận trước đó", failed: "⚠ chưa gửi được", pending: "⏳ đang chờ duyệt", hidden: "🚫 bị ẩn / không đăng được", ok: "✓ đã bình luận" };

  // Gửi một bình luận vào bài `id`. Trả về true nếu gửi được, false nếu bỏ qua, "abort" nếu phải dừng cả đợt.
  async function sendOne(id) {
    const m = matches.get(id);
    if (!m || m.done) return false;
    if (reelCards.has(m.el)) {
      revealLinks(m.el); await sleep(400);
      if (!boxInPost(m.el) && !commentButton(m.el)) {
        if (mediaLink(m.el)) return "reel"; // không bình luận tại chỗ được: mở trang reel / video (xem runBatch)
        return skipPost(m, "không có nút bình luận và không lấy được link của video");
      }
    }
    if (!document.contains(m.el)) return skipPost(m, "bài đã bị cuộn mất khỏi trang");

    // Bài này đã bình luận (kể cả ở lần trước)? -> bỏ qua.
    const st0 = await getState();
    if (alreadyCommented(st0, m.keys || [id])) { m.done = true; m.status = "before"; return false; }

    // Đóng mọi hộp thoại bài viết còn mở từ bài trước, để không gửi nhầm vào bài cũ.
    if (!(await closePostDialogs())) { setStatus("Không đóng được cửa sổ bài viết đang mở. Dừng để tránh bình luận nhầm."); return "abort"; }

    markCurrent(m.el);
    setStatus("Đang kéo tới bài…");
    await scrollToPost(m.el);
    await sleep(rand(400, 800));

    const message = postMessage(m.el);
    const found = await findBoxFor(m.el, message);
    const { box, dialog, mismatch } = found;
    if (mismatch) { await closePostDialogs(); return skipPost(m, "cửa sổ bài viết mở ra không khớp với bài này"); }
    if (!box) { await closePostDialogs(); return skipPost(m, "không tìm thấy ô bình luận — " + (found.why || "bài tắt bình luận, hoặc phải mở bài mới bình luận được")); }
    if (!TH && usedBoxes.has(box)) { // Threads có thể dùng lại cùng một ô soạn cho mọi lần trả lời
      // Ô này đã được gửi rồi -> đây là bài vừa bình luận (trùng). Bỏ qua, ghi nhớ, đi tiếp.
      await closePostDialogs(); m.done = true;
      const st = await getState(); const keys = (m.keys || [id]).filter((k) => k !== "t:");
      st.commentedIds = [...st.commentedIds.filter((k) => !keys.includes(k)).slice(-2999), ...keys]; addTabDone(keys); await saveState(st);
      m.status = "before"; setStatus("Bỏ qua bài đã bình luận (trùng)."); return false;
    }

    const pick = tplSel && +tplSel.value >= 0 && settings.templates[+tplSel.value];
    const text = spin(pick || settings.templates[Math.floor(Math.random() * settings.templates.length)]);
    box.focus({ preventScroll: true }); // không để trình duyệt tự nhảy trang
    if (!dialog) keepVisible(box);
    await sleep(rand(300, 700));
    await fillBox(box, text);
    setStatus("Đã điền, đang gửi…");
    await sleep(rand(1200, 2500));

    usedBoxes.add(box);
    m.done = true; // đánh dấu trước khi gửi: dù kết quả thế nào cũng không thử lại bài này
    const before = box.innerText.trim();
    const watch = watchCommentStatus(m.el, dialog, text);
    let thSent = false;
    if (TH) {
      thSent = await clickThreadsPost(box); // Threads: Enter chỉ xuống dòng, phải bấm "Đăng"
    } else {
      pressEnter(box);
      await sleep(1200);
      if (document.contains(box) && box.innerText.trim() === before && before) {
        clickSubmitNear(box);
        await sleep(1200);
      }
    }
    const sent = TH ? thSent : !document.contains(box) || box.innerText.trim() === "";
    // Đợi tối đa ~10 giây xem Facebook báo bình luận "chờ duyệt" / "bị ẩn" không, rồi đi tiếp.
    if (sent) {
      setStatus("Đã gửi, đang kiểm tra trạng thái bình luận…");
      await waitFor(() => watch.status(), 10000);
    }
    watch.stop();
    m.status = sent ? (watch.status() || "ok") : "failed";

    // Lưu ngay là "đã bình luận" để không bao giờ bình luận lại bài này.
    const state = await getState();
    const keys = [...new Set([...(m.keys || [id]), ...(dialog && postMessage(dialog) ? [authorKey(dialog, postMessage(dialog))] : [])])].filter((k) => k && k !== "t:" && !k.endsWith("|") && !k.startsWith("a:|")); // bỏ khoá thiếu tên người đăng
    addTabDone(keys); // trong tab này không thử lại bài này
    if (sent) {
      // Chỉ ghi nhớ lâu dài bài ĐÃ GỬI được; bài gửi lỗi lần sau vẫn được thử lại.
      state.commentedIds = [...state.commentedIds.filter((k) => !keys.includes(k)).slice(-2999), ...keys];
      state.lastCommentAt = Date.now(); state.countToday += 1;
      if (m.status === "pending") state.pendingToday = (state.pendingToday || 0) + 1;
      if (m.status === "hidden") state.hiddenToday = (state.hiddenToday || 0) + 1;
    }
    await saveState(state);

    if (dialog) { await sleep(rand(800, 1500)); await closePostDialogs(); }
    await scrollToPost(m.el, 3000); // sau khi gửi (và đóng cửa sổ bài), kéo trang về lại đúng bài đó
    if (!dialog) keepVisible(box);
    if (!sent) return skipPost(m, `đã điền nhưng ${TH ? "Threads" : "Facebook"} không nhận lệnh gửi` + (TH ? ` (${lastSendHow})` : ""));
    setStatus(m.status === "pending" ? `Đã gửi nhưng bình luận đang CHỜ DUYỆT — bỏ qua bài này, chuyển bài khác sau ${PENDING_SKIP_S}s.`
      : m.status === "hidden" ? "Đã gửi nhưng bình luận BỊ ẨN / không đăng được."
      : `Đã gửi: "${text.slice(0, 60)}"`);
    return true;
  }

  // Thời gian nghỉ giữa 2 lần chạy (chỉ khi lần trước đã chạy ĐỦ số bài).
  function runRestLeft(state) {
    if (state.batchRemaining > 0) return 0;
    return Math.max(0, (state.lastBatchAt || 0) + settings.minIntervalMinutes * 60000 - Date.now());
  }

  async function preflight() {
    if (sending) return false;
    if (threadsPostPage()) { setStatus("Đang ở trang của MỘT bài (các bài bên dưới là trả lời). Quay lại trang tìm kiếm / bảng tin rồi bấm ▶."); return false; }
    const state = await getState();
    if (state.countToday >= settings.maxPerDay) { setStatus(`Đã đạt giới hạn ${settings.maxPerDay} bình luận hôm nay.`); return false; }
    const rest = runRestLeft(state);
    if (rest > 0) { setStatus(`Đang nghỉ giữa 2 lần chạy, chạy lại được sau ${fmt(rest)}.`); return false; }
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
        setStatus(`Đang cuộn tìm bài… đã xem ${scanStats.posts} bài, ${matches.size} bài khớp`);
        const h0 = document.documentElement.scrollHeight, y0 = window.scrollY;
        await smoothScrollBy(window.innerHeight * 0.9);
        await waitFor(() => document.documentElement.scrollHeight > h0 || null, 2500);
        await sleep(TH ? 1500 : 400); // Threads tải bài chậm hơn: chờ lâu hơn để đọc kịp từng bài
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

  // Đợt: bình luận lần lượt `batchSize` bài, mỗi bài cách nhau `batchDelaySeconds` giây.
  let batch = null; // { done, total, nextAt, stop }
  // ===== NÚT CHẠY: tìm bài -> dừng ở bài -> bình luận -> (ở lại ~15s) -> tìm bài mới, dừng ở đó
  //       -> chờ đủ thời gian giữa 2 bình luận -> bình luận -> lặp lại, đến khi đủ số bài / bấm Dừng.
  async function waitUntil(t, phase) {
    batch.phase = phase; batch.nextAt = t;
    while (Date.now() < t && !batch.stop) { render(); await sleep(500); await refreshLock(); }
    batch.nextAt = 0;
  }

  // Tìm bài kế tiếp; nếu chưa có thì tự cuộn cho Facebook tải thêm.
  async function findNextPost() {
    batch.phase = "find"; render();
    let id = pickNext();
    for (let tries = 0; !id && !batch.stop && tries < 8; tries++) {
      await loadMore(1);
      id = pickNext();
      if (!id && lastLoad.exhausted) break;
    }
    return id;
  }

  // ----- Tự chuyển sang từ khoá tiếp theo khi trang tìm kiếm này hết bài khớp (cùng một lần chạy) -----
  const RESUME_KEY = "fca-resume";
  let resumeCtx = null; // { searched: [...] } khi lần chạy được tiếp tục sau khi chuyển trang
  function nextSearch(searched) {
    if (!settings.autoNextKeyword) return null;
    const cur = urlQuery();
    if (!cur) return null; // chỉ tự chuyển khi đang ở trang tìm kiếm
    const kws = settings.keywords || [];
    const i = kws.findIndex((k) => norm(k) === norm(cur));
    for (let j = 1; j <= kws.length; j++) {
      const k = kws[(i + j + kws.length) % kws.length];
      if (k && !searched.includes(norm(k)) && norm(k) !== norm(cur))
        return { kw: k, url: searchUrlFor(SITE, k, settings.sortRecent && settings.sortBy !== "engagement", settings.quoteSearch, reelsSearch() ? "reels" : "posts") };
    }
    return null;
  }

  // Ô bình luận trên trang reel (khung bình luận bên cạnh video). Không bao giờ là ô nhắn tin.
  const CHAT_AREA = '[aria-label*="Messenger"], [aria-label*="chat" i], [aria-label*="tin nhắn" i], [aria-label*="nhắn tin" i], [data-pagelet*="Chat"]';
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
  const REEL_BOX_SEL = '[contenteditable="true"]:not([contenteditable="false"] *)';
  const labelOf = (e) => ((e.getAttribute("aria-label") || "") + " " + (e.getAttribute("aria-placeholder") || "") + " " + (e.getAttribute("data-placeholder") || "")).toLowerCase();
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height > 0 || e.isContentEditable); };
  function findReelBox() {
    const all = [...document.querySelectorAll(REEL_BOX_SEL)].filter((b) => !b.closest(CHAT_AREA) && !b.closest("#fca-panel") && visible(b));
    // Ưu tiên ô có nhãn "bình luận / comment"; không có nhãn thì nhận ô soạn thảo nằm cạnh / trong khung bình luận.
    const labelled = all.filter((b) => /bình luận|comment|trả lời|reply/.test(labelOf(b) + " " + ((b.closest("form, [role='dialog'], [role='complementary']") || b.parentElement || b).innerText || "").slice(0, 200).toLowerCase()));
    const ok = labelled.length ? labelled : all.filter((b) => !/tìm kiếm|search|tin nhắn|message/.test(labelOf(b)));
    const box = ok.find(inView) || ok[0] || null;
    if (box && !inView(box)) box.scrollIntoView({ block: "center" });
    return box;
  }
  const nearVideo = (e) => {
    const v = currentVideo(); if (!v) return 0;
    const a = e.getBoundingClientRect(), b = v.getBoundingClientRect();
    return Math.hypot(a.left + a.width / 2 - (b.left + b.width / 2), a.top + a.height / 2 - (b.top + b.height / 2));
  };
  // Nút bình luận của reel: thường nằm ở THANH DỌC bên phải video (Thích / Bình luận / Chia sẻ, kiểu điện thoại),
  // nhãn có thể ở aria-label của khung, của biểu tượng bên trong, hoặc chỉ là chữ hiện ra.
  const RE_CMT_LABEL = /(^|\s|:)(bình luận|comments?|xem bình luận)(\s|:|$)/i;
  function reelCommentButton() {
    const seen = new Set(), btns = [];
    for (const e of document.querySelectorAll('[aria-label], [role="button"], button')) {
      if (e.closest(CHAT_AREA) || e.closest("#fca-panel") || !inView(e)) continue;
      const l = (e.getAttribute("aria-label") || "").trim(), t = e.matches('[role="button"], button') ? (e.innerText || "").trim() : "";
      const lab = l || t;
      if (!lab || lab.length > 60 || !RE_CMT_LABEL.test(lab) || /viết bình luận|write a comment|chia sẻ|share/i.test(lab)) continue;
      const btn = e.closest('[role="button"], button, a, [tabindex]') || e; // nhãn nằm trên biểu tượng: bấm vào nút chứa nó
      if (btn.closest("#fca-panel") || seen.has(btn)) continue;
      seen.add(btn); btns.push(btn);
    }
    // reel đang xem: nút gần video đang phát nhất (thanh bên phải được ưu tiên tự nhiên vì sát video)
    btns.sort((a, b) => nearVideo(a) - nearVideo(b));
    return btns[0] || null;
  }
  // Khung bình luận đã mở nhưng ô soạn chỉ là dòng chữ "Viết bình luận…": bấm vào để ô soạn hiện ra.
  function reelComposerPlaceholder() {
    const hits = [...document.querySelectorAll('[role="button"], [tabindex], span, div')].filter((e) =>
      e.children.length <= 2 && /^(viết bình luận|write a comment|bình luận dưới tên|comment as)/i.test((e.getAttribute("aria-label") || e.innerText || "").trim())
      && !e.closest(CHAT_AREA) && !e.closest("#fca-panel") && inView(e));
    // phần tử trong cùng (khung bao ngoài cũng chứa cùng dòng chữ, bấm vào khung ngoài không mở ô soạn)
    return hits.find((e) => !hits.some((o) => o !== e && e.contains(o))) || null;
  }
  function reelDiag() {
    const eds = [...document.querySelectorAll('[contenteditable="true"]')];
    const btn = reelCommentButton();
    return `chẩn đoán: nút bình luận ${btn ? '"' + ((btn.getAttribute("aria-label") || btn.innerText || "").trim().slice(0, 20)) + '"' : "không thấy"}; ô soạn ${eds.length} (` +
      eds.slice(0, 3).map((e) => (labelOf(e).trim() || "không nhãn").slice(0, 25) + (e.closest(CHAT_AREA) ? "/chat" : "") + (visible(e) ? "" : "/ẩn")).join(", ") + ")";
  }
  async function commentOnReelPage(r) {
    const reel = r.reel;
    setStatus("Đang bình luận reel / video…");
    await sleep(3000); // chờ trang reel tải
    const finish = async (ok, status, msg) => {
      const st = await getState();
      st.commentedIds = [...st.commentedIds.filter((k) => !reel.keys.includes(k)).slice(-2999), ...reel.keys]; addTabDone(reel.keys); // đã thử: không thử lại
      if (ok) {
        st.lastCommentAt = Date.now(); st.countToday += 1;
        if (status === "pending") st.pendingToday = (st.pendingToday || 0) + 1;
        if (status === "hidden") st.hiddenToday = (st.hiddenToday || 0) + 1;
        st.batchRemaining = Math.max(0, (st.batchRemaining || 0) - 1);
        if (!st.batchRemaining) st.lastBatchAt = Date.now();
      }
      await saveState(st);
      const hiddenStreak = status === "hidden" ? (r.hiddenStreak || 0) + 1 : 0;
      const more = st.batchRemaining > 0 && hiddenStreak < 2 && st.countToday < settings.maxPerDay;
      setStatus(msg + (more ? " Quay lại trang kết quả để chạy tiếp…" : " Quay lại trang kết quả."));
      await sleep(4000); // ở lại reel một chút cho bạn thấy
      try {
        sessionStorage.setItem(RESUME_KEY, JSON.stringify({ at: Date.now(), searched: r.searched, hiddenStreak,
          shortUntil: status === "pending" ? Date.now() + PENDING_SKIP_S * 1000 : 0, stopped: !more,
          note: hiddenStreak >= 2 ? "2 bình luận liên tiếp bị ẩn / không đăng được — dừng để an toàn." : msg }));
      } catch (_) {}
      location.assign(reel.returnUrl);
    };
    if (!(await acquireLock())) return finish(false, "failed", "Một tab Facebook khác đang chạy — bỏ qua reel này.");
    try {
      const res = await reelCommentCore();
      return await finish(res.sent, res.status, res.msg);
    } finally { await releaseLock(); }
  }

  // Reel bị chặn xem ("Bạn hiện không xem được nội dung này")?
  const RE_UNAVAILABLE = /(không xem được nội dung này|nội dung này hiện không (khả dụng|có sẵn)|this content isn'?t available|content isn'?t available right now|you can'?t see this content|liên kết (này )?(có thể )?đã (bị )?hỏng)/i;
  const reelUnavailable = () => RE_UNAVAILABLE.test(((document.querySelector('[role="main"]') || document.body).innerText || "").slice(0, 3000));

  // Bình luận reel đang mở trên trang. Trả về { sent, status, msg }.
  async function reelCommentCore() {
    await waitFor(() => findReelBox() || reelCommentButton() || (reelUnavailable() ? true : null), 8000);
    if (reelUnavailable()) return { sent: false, status: "failed", msg: "Reel này không xem được (người đăng giới hạn người xem hoặc đã xoá) — bỏ qua." };
    let box = findReelBox();
    if (!box) { const b = reelCommentButton(); if (b) b.click(); box = await waitFor(() => findReelBox() || reelComposerPlaceholder(), 6000); }
    if (box && !box.isContentEditable) { box.click(); box = await waitFor(findReelBox, 4000); }
    if (!box) { const ph = reelComposerPlaceholder(); if (ph) { ph.click(); box = await waitFor(findReelBox, 4000); } }
    if (!box) return { sent: false, status: "failed", msg: "Không tìm thấy ô bình luận của reel (" + reelDiag() + ") — bỏ qua." };
    const text = spin(settings.templates[Math.floor(Math.random() * settings.templates.length)]);
    box.focus({ preventScroll: true });
    await sleep(rand(300, 700));
    await fillBox(box, text);
    setStatus("Đã điền, đang gửi…");
    await sleep(rand(1200, 2500));
    const before = box.innerText.trim();
    const watch = watchCommentStatus(box.closest('[role="dialog"], [role="complementary"]') || document.body, null, text);
    pressEnter(box);
    await sleep(1200);
    if (document.contains(box) && box.innerText.trim() === before && before) { clickSubmitNear(box); await sleep(1200); }
    const sent = !document.contains(box) || box.innerText.trim() === "";
    if (sent) await waitFor(() => watch.status(), 10000);
    watch.stop();
    const status = sent ? (watch.status() || "ok") : "failed";
    return { sent, status, msg: !sent ? "Đã điền nhưng có vẻ chưa gửi được reel này."
      : status === "pending" ? "Đã gửi, bình luận reel đang CHỜ DUYỆT." : status === "hidden" ? "Đã gửi nhưng bình luận reel BỊ ẨN." : `Đã bình luận reel / video: "${text.slice(0, 50)}"` };
  }

  // Mở reel bằng cách BẤM vào nó trên trang kết quả (như người dùng), bình luận, rồi quay lại.
  // Trả về true / false như sendOne, hoặc "nav" nếu trang đã được tải lại (lần chạy tiếp tục ở trang mới).
  async function openAndCommentReel(id, m, searched, total) {
    const a = mediaLink(m.el);
    const returnUrl = location.href;
    const keys = (m.keys || [id]).filter((k) => !k.startsWith("a:|")); // reel: nhớ theo mã reel (không có tên người đăng)
    m.done = true;
    // Lưu tiến độ + thông tin để tiếp tục nếu Facebook tải lại cả trang khi mở reel.
    const st = await getState();
    st.batchRemaining = total - batch.done; await saveState(st);
    try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ at: Date.now(), searched, shortUntil: batch.shortUntil, hiddenStreak: batch.hiddenStreak,
      reel: { id, keys, url: mediaUrl(id), returnUrl } })); } catch (_) {}
    setStatus("Mở reel / video để bình luận…");
    await releaseLock(); // trang có thể tải lại: nhả khoá để trang mới nhận
    a.click();
    const opened = await waitFor(() => onReelPage() || null, 8000);
    if (!opened) {
      // Bấm không mở được: mở thẳng địa chỉ gọn của reel (bỏ tham số theo dõi).
      location.assign(mediaUrl(id));
      return "nav";
    }
    try { sessionStorage.removeItem(RESUME_KEY); } catch (_) {}
    if (!(await acquireLock())) return "nav";
    setStatus("Đang bình luận reel / video…");
    await sleep(2500);
    const res = await reelCommentCore();
    m.status = res.sent ? res.status : "skip"; if (!res.sent) m.why = res.msg.replace(/ — bỏ qua\.?$/, "");
    const s2 = await getState();
    s2.commentedIds = [...s2.commentedIds.filter((k) => !keys.includes(k)).slice(-2999), ...keys]; addTabDone(keys); // đã thử: không thử lại
    if (res.sent) {
      s2.lastCommentAt = Date.now(); s2.countToday += 1;
      if (res.status === "pending") s2.pendingToday = (s2.pendingToday || 0) + 1;
      if (res.status === "hidden") s2.hiddenToday = (s2.hiddenToday || 0) + 1;
    }
    await saveState(s2);
    setStatus(res.msg + " Quay lại trang kết quả…");
    await sleep(res.sent ? 4000 : 1500);
    history.back();
    const back = await waitFor(() => reelsSearch() || null, 8000);
    if (!back) {
      try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ at: Date.now(), searched, hiddenStreak: batch.hiddenStreak + (res.status === "hidden" ? 1 : 0),
        shortUntil: res.status === "pending" ? Date.now() + PENDING_SKIP_S * 1000 : 0 })); } catch (_) {}
      const s3 = await getState(); s3.batchRemaining = total - batch.done - (res.sent ? 1 : 0); await saveState(s3);
      location.assign(returnUrl);
      return "nav";
    }
    await sleep(2500); // chờ lưới kết quả hiện lại
    scan();
    return res.sent;
  }

  // ----- Bảng tin Reels (facebook.com/reel/…): bình luận reel đang xem rồi chuyển sang reel kế tiếp -----
  const reelFeed = () => !TH && /^\/reel\//.test(location.pathname);
  const reelIdNow = () => { const mm = location.pathname.match(/^\/reel\/(\d+)/); return mm ? "/reel/" + mm[1] : ""; };
  function currentVideo() {
    const vs = [...document.querySelectorAll("video")].filter(inView);
    vs.sort((a, b) => { const c = (e) => { const r = e.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - innerHeight / 2); }; return c(a) - c(b); });
    return vs[0] || null;
  }
  // Mô tả của reel đang xem: chữ trong khung bao quanh video (khung lớn nhất chỉ chứa 1 video), không lấy bình luận.
  function reelFeedCaption() {
    const v = currentVideo();
    if (!v) return "";
    let box = v.parentElement, best = null;
    for (let i = 0; box && i < 14; i++, box = box.parentElement) {
      if (box.querySelectorAll("video").length > 1 || box === document.body || box.getAttribute("role") === "main") break;
      best = box;
    }
    if (!best) return "";
    const parts = [...best.querySelectorAll('[dir="auto"]')]
      .filter((e) => !e.closest('[role="article"], [role="button"], #fca-panel') && !e.querySelector('[dir="auto"]'))
      .map((e) => (e.innerText || "").replace(/(…|\.\.\.)?\s*(Xem thêm|See more|Ẩn bớt|See less)\s*$/i, "").trim()).filter((t) => t.length > 1);
    return [...new Set(parts)].join(" \n ");
  }
  async function nextReel() {
    const before = location.pathname;
    const btn = [...document.querySelectorAll('[role="button"][aria-label], div[aria-label][tabindex]')].find((b) =>
      /^(thẻ tiếp theo|next card|reel tiếp theo|next reel|tiếp theo|next)$/i.test((b.getAttribute("aria-label") || "").trim()) && !b.closest(CHAT_AREA) && !b.closest("#fca-panel"));
    const key = () => {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // con trỏ đang ở ô bình luận thì phím mũi tên không chuyển reel
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true }));
    };
    if (btn) btn.click(); else key();
    let ok = await waitFor(() => (location.pathname !== before ? true : null), 6000);
    if (!ok && btn) { key(); ok = await waitFor(() => (location.pathname !== before ? true : null), 5000); }
    await sleep(2000); // chờ reel mới tải
    return !!ok;
  }
  async function reelFeedLoop() {
    let skippedRow = 0, failRow = 0;
    while (batch.done < batch.total && !batch.stop) {
      const state = await getState();
      if (state.countToday >= settings.maxPerDay) { batch.reason = `Đã đạt giới hạn ${settings.maxPerDay} bình luận hôm nay.`; break; }
      batch.phase = "find"; render();
      setStatus("Đang xem reel…");
      await waitFor(() => currentVideo(), 6000);
      await sleep(1200);
      if (batch.stop) break;
      const id = reelIdNow();
      const cap = reelFeedCaption();
      const kw = settings.requireKeyword === false ? (matchKeyword(cap) || (cap ? null : "tất cả")) : cap ? matchKeyword(cap) : null;
      let why = "";
      if (reelUnavailable()) why = "không xem được";
      else if (!kw) why = cap ? (settings.requireKeyword === false ? "chứa từ loại trừ" : "mô tả không khớp từ khoá") : "reel không có mô tả";
      else if (id && alreadyCommented(state, [id])) why = "đã bình luận reel này";
      if (why) {
        if (++skippedRow >= 30) { batch.reason = `Đã lướt ${skippedRow} reel liên tiếp không phù hợp.`; break; }
        setStatus(`Bỏ qua reel (${why}) — sang reel tiếp…`);
        if (!(await nextReel())) { batch.reason = "Không chuyển được sang reel tiếp theo."; break; }
        continue;
      }
      skippedRow = 0;
      // Chờ đủ thời gian kể từ bình luận trước.
      const last = state.lastCommentAt || 0;
      let due = last + settings.batchDelaySeconds * 1000 + (last ? rand(0, 8000) : 0);
      if (batch.shortUntil) { due = Math.min(due, batch.shortUntil); batch.shortUntil = 0; }
      if (due > Date.now()) {
        setStatus(`Reel này khớp${kw !== "tất cả" ? ` "${kw}"` : ""}. Chờ tới lượt bình luận…`);
        await waitUntil(due, "wait");
        if (batch.stop) break;
      }
      if (reelIdNow() !== id) continue; // bạn đã lướt sang reel khác trong lúc chờ: xét lại reel đang xem
      batch.phase = "send"; render();
      await refreshLock();
      const res = await reelCommentCore();
      const st = await getState();
      if (id) { st.commentedIds = [...st.commentedIds.filter((k) => k !== id).slice(-2999), id]; addTabDone([id]); }
      if (res.sent) {
        st.lastCommentAt = Date.now(); st.countToday += 1;
        if (res.status === "pending") st.pendingToday = (st.pendingToday || 0) + 1;
        if (res.status === "hidden") st.hiddenToday = (st.hiddenToday || 0) + 1;
      }
      await saveState(st);
      setStatus(res.msg);
      failRow = res.sent ? 0 : failRow + 1;
      if (failRow >= 3) { batch.reason = "3 reel liên tiếp không bình luận được: " + res.msg; break; }
      if (res.sent) {
        batch.done += 1;
        batch.hiddenStreak = res.status === "hidden" ? batch.hiddenStreak + 1 : 0;
        if (res.status === "pending") batch.shortUntil = Date.now() + PENDING_SKIP_S * 1000;
        if (batch.hiddenStreak >= 2) { batch.stop = true; batch.reason = "2 bình luận liên tiếp bị ẩn / không đăng được — Facebook có thể đang hạn chế tài khoản. Dừng để an toàn."; break; }
      }
      if (batch.done >= batch.total || batch.stop) break;
      if (res.sent) { await waitUntil(Date.now() + (batch.shortUntil ? 5000 : 15000), "stay"); if (batch.stop) break; }
      if (!(await nextReel())) { batch.reason = "Không chuyển được sang reel tiếp theo."; break; }
    }
  }

  const PENDING_SKIP_S = 60; // bình luận chờ duyệt: sau 60 giây chuyển sang bài tiếp, không chờ hết thời gian giãn cách

  async function runBatch() {
    if (batch) { batch.stop = true; if (loading) loading.stop = true; setStatus("Đang dừng…"); return; }
    if (loading) { loading.stop = true; await waitFor(() => (!loading ? true : null), 5000); }
    if (!(await preflight())) return;
    if (!(await acquireLock())) {
      const l = await getLock();
      const sec = l ? Math.max(1, Math.ceil((l.until - Date.now()) / 1000)) : 0;
      setStatus((TH ? "Một tab Threads khác" : "Một tab Facebook khác") + ` đang chạy. Dừng tab đó, hoặc nếu đã đóng tab đó thì chờ ${sec}s rồi bấm lại.`);
      return;
    }
    const st0 = await getState();
    const resume = st0.batchRemaining > 0;
    const total = resume ? Math.min(st0.batchRemaining, settings.batchSize) : Math.max(1, settings.batchSize);
    batch = { done: 0, total, nextAt: 0, stop: false, phase: "find", shortUntil: 0, hiddenStreak: 0, next: null };
    const searched = resumeCtx ? resumeCtx.searched : (urlQuery() ? [norm(urlQuery())] : []);
    if (resumeCtx) { batch.shortUntil = resumeCtx.shortUntil || 0; batch.hiddenStreak = resumeCtx.hiddenStreak || 0; }
    resumeCtx = null;
    sending = true; render();
    try {
      if (reelFeed()) await reelFeedLoop();
      else while (batch.done < total && !batch.stop) {
        const state = await getState();
        if (state.countToday >= settings.maxPerDay) { batch.reason = `Đã đạt giới hạn ${settings.maxPerDay} bình luận hôm nay.`; break; }

        // Vừa bình luận xong: ở lại bài đó một lúc cho bạn thấy.
        if (batch.done > 0) await waitUntil(Date.now() + (batch.shortUntil ? 5000 : 15000), "stay");
        if (batch.stop) break;

        // 1) Tìm bài mới và dừng ở đó.
        setStatus("Đang tìm bài…");
        const id = await findNextPost();
        if (batch.stop) break;
        if (!id) {
          const nx = nextSearch(searched);
          if (nx) { batch.next = nx; break; }
          batch.reason = searched.length > 1
            ? `Đã tìm hết ${searched.length} từ khoá, không còn bài phù hợp.`
            : "Không còn bài phù hợp trên trang (mở tab tìm kiếm khác hoặc đổi từ khoá).";
          break;
        }
        const m = matches.get(id);
        markCurrent(m.el);
        await scrollToPost(m.el);

        // 2) Chờ đủ thời gian kể từ bình luận trước (tìm bài đã nằm trong thời gian này).
        const last = (await getState()).lastCommentAt || 0;
        let due = last + settings.batchDelaySeconds * 1000 + (last ? rand(0, 8000) : 0);
        if (batch.shortUntil) { due = Math.min(due, batch.shortUntil); batch.shortUntil = 0; } // bình luận trước đang chờ duyệt: không đợi hết
        if (due > Date.now()) {
          setStatus("Đã tìm thấy bài. Chờ tới lượt bình luận…");
          await waitUntil(due, "wait");
          if (batch.stop) break;
        }

        // 3) Bình luận.
        batch.phase = "send"; render();
        await refreshLock();
        const hrefBefore = location.href;
        let r = await sendOne(id);
        if (TH && location.href !== hrefBefore) {
          // Bấm Trả lời đã mở trang bài viết: quay lại danh sách rồi tìm bài tiếp.
          await sleep(1500);
          history.back();
          const back = await waitFor(() => (location.href === hrefBefore ? true : null), 6000);
          if (!back) { batch.stop = true; batch.reason = "Không quay lại được trang danh sách sau khi trả lời."; break; }
          await sleep(2000); scan();
        }
        if (r === "abort") { batch.stop = true; batch.reason = statusEl ? statusEl.textContent : ""; break; }
        if (r === "reel") {
          const rr = await openAndCommentReel(id, m, searched, total);
          if (rr === "nav") { batch.navigating = true; return; } // trang đã/đang tải lại: lần chạy tiếp tục ở trang mới
          r = rr;
        }
        if (r === true) {
          batch.done += 1;
          batch.hiddenStreak = m.status === "hidden" ? batch.hiddenStreak + 1 : 0;
          if (m.status === "pending") batch.shortUntil = Date.now() + PENDING_SKIP_S * 1000;
          if (batch.hiddenStreak >= 2) {
            batch.stop = true;
            batch.reason = "2 bình luận liên tiếp bị ẩn / không đăng được — " + (TH ? "Threads" : "Facebook") + " có thể đang hạn chế tài khoản. Dừng để an toàn; nên nghỉ một thời gian.";
            break;
          }
        }
      }
      // Lưu tiến độ: đủ -> bắt đầu nghỉ; chưa đủ -> lần bấm sau chạy tiếp phần còn lại ngay.
      const st = await getState();
      if (batch.done >= total) { st.batchRemaining = 0; st.lastBatchAt = Date.now(); }
      else st.batchRemaining = total - batch.done;
      await saveState(st);
      const tail = st.batchRemaining > 0 ? ` Bấm ▶ để chạy tiếp ${st.batchRemaining} bài còn lại.` : "";
      setStatus(`${batch.stop ? "Đã dừng" : "Xong"}: đã bình luận ${batch.done}/${total} bài.` + (batch.reason ? " — " + batch.reason : "") + tail);
    } finally {
      if (batch && batch.navigating) { batch = null; sending = false; return; }
      const nx = batch && !batch.stop ? batch.next : null;
      batch = null; sending = false; await releaseLock(); render();
      if (nx) {
        // Chuyển trang tìm kiếm rồi tự chạy tiếp phần còn lại của lần chạy này.
        try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ at: Date.now(), searched: [...searched, norm(nx.kw)] })); } catch (_) {}
        setStatus(`Hết bài khớp ở từ khoá này — chuyển sang tìm "${nx.kw}"…`);
        setTimeout(() => location.assign(nx.url), 1500);
        return;
      }
      if (needRescan) rescanAll();
    }
  }

  // ----- Khoá dùng chung giữa các tab: mỗi lúc chỉ MỘT tab chạy đợt bình luận -----
  // Mã của TAB (giữ nguyên khi tab chuyển trang, ví dụ mở reel rồi quay lại) -> tab tự nhận lại khoá của mình.
  const TAB_TOKEN = (() => {
    try {
      let t = sessionStorage.getItem("fca-tab");
      if (!t) { t = Math.random().toString(36).slice(2); sessionStorage.setItem("fca-tab", t); }
      return t;
    } catch (_) { return Math.random().toString(36).slice(2); }
  })();
  const LOCK_TTL = 90000;
  const getLock = () => new Promise((r) => chrome.storage.local.get({ ["fcaLock" + STATE_NS]: null }, (o) => r(o["fcaLock" + STATE_NS])));
  const setLock = (v) => new Promise((r) => chrome.storage.local.set({ ["fcaLock" + STATE_NS]: v }, r));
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
        <b>💬 Comment Assistant${TH ? " · Threads" : ""} <small style="font-weight:400;color:#888">v${chrome.runtime.getManifest().version}</small></b>
        <span><span class="fca-btn-ico fca-toggle" title="Thu nhỏ">–</span></span>
      </div>
      <div class="fca-body">
        <div class="fca-info"></div>
        <div class="fca-kwrow">
          <input class="fca-kw-input" placeholder="Từ khoá khớp, cách nhau dấu phẩy" title="Bài chứa chính xác một trong các từ khoá này sẽ được bình luận. Enter để lưu.">
          ${TH ? "" : `<select class="fca-stype" title="Tìm bài viết hay Reels"><option value="posts">📝 Bài viết</option><option value="reels">🎬 Reels</option></select>`}
          <button class="fca-kw-search" title="Mở mỗi từ khoá một tab tìm kiếm">🔎 Tìm tất cả</button>
        </div>
        <div class="fca-kwrow">
          <input class="fca-exact-input" placeholder="Bắt buộc chứa chính xác (để trống = dùng ô trên)" title="Bài phải chứa NGUYÊN VĂN một trong các cụm này (cách nhau dấu phẩy) mới được bình luận. Enter để lưu.">
          <label class="fca-req" title="Tắt: không lọc từ khoá — bình luận mọi bài / reel (vẫn tránh từ loại trừ)"><input type="checkbox" class="fca-req-cb"> Bắt buộc khớp</label>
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
          <label title="Số bài mỗi lần bấm">· <input type="number" min="1" max="200" class="fca-bsize"> bài/lần</label>
        </div>
        <label class="fca-again" title="Bỏ chọn: không bình luận lại bài đã bình luận ở các lần trước"><input type="checkbox" class="fca-again-cb"> Bình luận cả bài đã bình luận trước đó</label>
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
      const n = Math.min(200, Math.max(1, parseInt(bsizeIn.value, 10) || 5));
      saveSettings({ batchSize: n });
      // Đổi số bài/lần: bỏ phần "còn lại" của lần chạy cũ, lần bấm tới chạy đủ số mới.
      getState().then(async (st) => {
        if (st.batchRemaining > 0) { st.batchRemaining = 0; await saveState(st); }
        setStatus(`Mỗi lần bấm bình luận ${n} bài.`); render();
      });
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
    const reqCb = panel.querySelector(".fca-req-cb");
    reqCb.checked = settings.requireKeyword !== false;
    reqCb.onchange = async () => {
      settings.requireKeyword = reqCb.checked;
      await saveSettings({ requireKeyword: reqCb.checked });
      setStatus(reqCb.checked ? "Chỉ bình luận bài / reel khớp từ khoá." : "Đã tắt lọc từ khoá: bình luận mọi bài / reel (trừ bài chứa từ loại trừ).");
      if (!batch) rescanAll(); else needRescan = true;
    };
    const againCb = panel.querySelector(".fca-again-cb");
    againCb.checked = !!settings.recommentOld;
    againCb.onchange = async () => {
      settings.recommentOld = againCb.checked;
      await saveSettings({ recommentOld: againCb.checked });
      // Bài vừa bị coi là "đã bình luận trước đó" được đưa lại vào danh sách.
      for (const m of matches.values()) if (m.status === "before") { m.done = false; delete m.status; }
      document.querySelectorAll(".fca-commented").forEach((e) => e.classList.remove("fca-commented"));
      setStatus(againCb.checked ? "Sẽ bình luận cả bài đã bình luận ở lần trước (mỗi bài 1 lần trong tab này)." : "Bỏ qua bài đã bình luận ở lần trước.");
      scan();
    };
    const stSel = panel.querySelector(".fca-stype");
    if (stSel) {
      stSel.value = settings.searchType || "posts";
      stSel.onchange = () => { settings.searchType = stSel.value; saveSettings({ searchType: stSel.value }); };
    }
    panel.querySelector(".fca-kw-search").onclick = async () => {
      await saveKw();
      const kws = settings.keywords.length ? settings.keywords : parseKeywords(kwIn.value);
      if (!kws.length) return setStatus("Nhập ít nhất một từ khoá.");
      chrome.runtime.sendMessage({ type: "fca-search", site: SITE, searchType: settings.searchType, quote: settings.quoteSearch, keywords: kws, recent: settings.sortRecent && settings.sortBy !== "engagement" }, (r) => {
        void chrome.runtime.lastError;
        setStatus(r ? `Đã mở ${r.opened} tab tìm kiếm.` + (kws.length > 10 ? " (tối đa 10)" : "") : "Không mở được tab — hãy tải lại plugin.");
      });
    };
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
    const ss = panel && panel.querySelector(".fca-stype");
    if (ss) ss.value = settings.searchType || "posts";
    const rq = panel && panel.querySelector(".fca-req-cb");
    if (rq) rq.checked = settings.requireKeyword !== false;
    const ag = panel && panel.querySelector(".fca-again-cb");
    if (ag) ag.checked = !!settings.recommentOld;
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
    const extra = [state.pendingToday ? `⏳${state.pendingToday} chờ duyệt` : "", state.hiddenToday ? `🚫${state.hiddenToday} bị ẩn` : ""].filter(Boolean).join(" ");
    infoEl.textContent = `Hôm nay ${state.countToday}/${settings.maxPerDay}${extra ? " (" + extra + ")" : ""} · ${pending} bài chờ`;
    panel.querySelector(".fca-bubble").textContent = pending ? `💬 ${pending}` : "💬";

    const q = searchKeyword();
    const ex = settings.exactKeywords || [];
    panel.querySelector(".fca-kw-note").textContent = settings.requireKeyword === false
      ? "Không lọc từ khoá: bình luận mọi bài / reel (trừ bài chứa từ loại trừ)."
      : reelFeed() ? (ex.length ? `Bảng tin Reels: chỉ bình luận reel có mô tả chứa: ${ex.join(", ")}` : `Bảng tin Reels: chỉ bình luận reel có mô tả chứa từ khoá ở ô trên.`)
      : ex.length
      ? `Chỉ bình luận bài chứa chính xác: ${ex.join(", ")}`
      : (q ? `Trang đang tìm "${q}" — cũng được tính là từ khoá. ` : "") + (settings.exactMatch ? "Khớp chính xác cụm từ." : "Khớp gần đúng.");
    panel.querySelector(".fca-kw-input").disabled = !!batch;
    panel.querySelector(".fca-exact-input").disabled = !!batch || settings.requireKeyword === false;
    panel.querySelector(".fca-req-cb").disabled = !!batch;
    for (const sel of [".fca-sort", ".fca-min-r", ".fca-min-c", ".fca-delay", ".fca-bsize"]) panel.querySelector(sel).disabled = !!batch;
    bigBtn.classList.toggle("fca-stop", !!batch);
    if (batch) {
      bigBtn.disabled = false;
      const ph = batch.phase === "find" ? "đang tìm bài…"
        : batch.phase === "wait" ? `bình luận bài này sau ${fmtLeft(batch.nextAt - Date.now())}`
        : batch.phase === "stay" ? "vừa bình luận xong"
        : "đang gửi…";
      bigBtn.textContent = `■ Dừng · ${batch.done}/${batch.total} · ${ph}`;
    } else {
      const rest = runRestLeft(state);
      bigBtn.disabled = state.countToday >= settings.maxPerDay || rest > 0;
      bigBtn.textContent = state.countToday >= settings.maxPerDay ? `Đã đạt ${settings.maxPerDay} bình luận hôm nay`
        : rest > 0 ? `⏱ Chạy lại được sau ${fmt(rest)}`
        : state.batchRemaining > 0 ? `▶ Chạy tiếp (${Math.min(state.batchRemaining, n)} bài còn lại)`
        : `▶ Chạy (${n} bài, cách ${fmtDelay(settings.batchDelaySeconds)})`;
    }

    const items = [...matches.entries()].filter(([, m]) => document.contains(m.el) || m.done).sort(orderFn()).slice(0, 30);
    const skips = skipped.filter((x) => document.contains(x.el));
    if (!items.length) {
      const why = whyEmpty(), sig = why.join("|") + "#" + skips.length + skippedOpen;
      if (listEl.dataset.sig === sig) return; // không vẽ lại mỗi giây (để bấm nút được)
      listEl.dataset.sig = sig;
      listEl.innerHTML = `<div class="fca-empty"><b>Chưa có bài phù hợp.</b><div class="fca-why"></div><button class="fca-diag">📋 Chép thông tin chẩn đoán</button></div>`;
      listEl.querySelector(".fca-why").innerHTML = why.map(() => `<div></div>`).join("");
      [...listEl.querySelectorAll(".fca-why > div")].forEach((d, i) => (d.textContent = why[i]));
      listEl.querySelector(".fca-diag").onclick = copyDiagnostics;
      renderSkipped(skips);
      return;
    }
    listEl.innerHTML = ""; listEl.dataset.sig = "";
    for (const [id, m] of items) {
      const row = document.createElement("div");
      row.className = "fca-item" + (m.done ? " fca-done" : "");
      row.innerHTML = `<div class="fca-snip"></div><div class="fca-actions">
        <button class="fca-go">Xem</button><span class="fca-state"></span></div>`;
      row.querySelector(".fca-snip").textContent = `[${m.kw}] ${m.snippet}`;
      const et = engText(m.eng);
      if (et) { const eb = document.createElement("div"); eb.className = "fca-eng"; eb.textContent = et; row.querySelector(".fca-snip").after(eb); }
      row.querySelector(".fca-state").textContent = m.done ? (m.status === "skip" ? "⚠ không bình luận: " + (m.why || "") : STATUS_LABEL[m.status] || "✓ đã bình luận") : m.el === currentEl && batch ? "◀ bài đang chọn" : "";
      row.querySelector(".fca-go").onclick = () => { markCurrent(m.el); scrollToPost(m.el); };
      listEl.appendChild(row);
    }
    renderSkipped(skips);
  }

  // Bài có từ khoá (hoặc gần giống) nhưng bị bỏ qua — kèm lý do, bấm để xem.
  function renderSkipped(skips) {
    if (!skips.length) return;
    const box = document.createElement("details");
    box.className = "fca-skipped"; box.open = skippedOpen;
    box.ontoggle = () => { skippedOpen = box.open; };
    box.innerHTML = `<summary></summary>`;
    box.querySelector("summary").textContent = `Bài bị bỏ qua (${skips.length}) — xem lý do`;
    for (const x of skips) {
      const row = document.createElement("div");
      row.className = "fca-item fca-skip";
      row.innerHTML = `<div class="fca-snip"></div><div class="fca-reason"></div><div class="fca-actions"><button class="fca-go">Xem</button></div>`;
      row.querySelector(".fca-snip").textContent = x.snippet;
      row.querySelector(".fca-reason").textContent = "↳ " + x.reason;
      row.querySelector(".fca-go").onclick = () => { markCurrent(x.el); scrollToPost(x.el); };
      if (x.saved) {
        // Nhận nhầm là đã bình luận: admin gỡ khoá trùng, bài được đưa lại vào danh sách.
        const b = document.createElement("button");
        b.className = "fca-go"; b.textContent = "Chưa bình luận bài này";
        b.title = "Gỡ đánh dấu trùng để bài này được bình luận";
        b.onclick = async () => {
          const st = await getState();
          st.commentedIds = st.commentedIds.filter((k) => k !== x.saved);
          await saveState(st);
          x.el.classList.remove("fca-commented");
          setStatus("Đã gỡ đánh dấu trùng. Bài sẽ được đưa lại vào danh sách.");
          scan();
        };
        row.querySelector(".fca-actions").appendChild(b);
      }
      box.appendChild(row);
    }
    listEl.appendChild(box);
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
    // Threads: KHÔNG tự tải lại trang (Threads đổi địa chỉ ngay khi gõ ô tìm kiếm -> tải lại liên tục).
    // Tab do nút "Tìm tất cả" mở đã có sẵn bộ lọc "Gần đây".
    if (TH) return false;
    if (/^\/search\/posts\/?$/.test(u.pathname) && u.searchParams.get("q") && !u.searchParams.get("filters")) {
      u.searchParams.set("filters", RECENT_FILTER); target = u.toString();
    } else if (/^\/groups\/[^/]+\/?$/.test(u.pathname) && !u.searchParams.get("sorting_setting")) {
      u.searchParams.set("sorting_setting", "CHRONOLOGICAL"); target = u.toString();
    }
    if (!target) return false;
    const flag = "fca-sorted:" + location.pathname + location.search;
    try {
      if (sessionStorage.getItem(flag)) return false;
      // Chốt an toàn: không tự chuyển trang quá 2 lần trong 1 phút (tránh tải lại liên tục).
      const hist = JSON.parse(sessionStorage.getItem("fca-redirects") || "[]").filter((t) => Date.now() - t < 60000);
      if (hist.length >= 2) return false;
      sessionStorage.setItem("fca-redirects", JSON.stringify([...hist, Date.now()]));
      sessionStorage.setItem(flag, "1");
    } catch (_) { return false; }
    setStatus("Đang chuyển sang bài mới nhất…");
    location.replace(target);
    return true;
  }

  let skipped = [], skippedOpen = false;
  const scanStats = { frames: 0, outside: 0, posts: 0, noText: 0, noKw: 0, commented: 0, lowEng: 0, samples: [] };

  // Giải thích vì sao chưa có bài nào trong danh sách (bài bị loại ở bước nào).
  function whyEmpty() {
    const st = scanStats, lines = [];
    const kwDesc = (settings.exactKeywords && settings.exactKeywords.length)
      ? `chứa chính xác "${settings.exactKeywords.join('", "')}" (ô viền cam)`
      : `chứa ${settings.exactMatch ? "chính xác " : ""}"${activeKeywords().join('", "') || "(chưa có từ khoá)"}"`;
    lines.push(`Tìm thấy ${st.posts} bài trên trang.` + (loading ? " Đang cuộn tìm thêm…" : " Bấm ▶ Chạy để tự cuộn tìm bài."));
    if (location.pathname.startsWith("/search") && reelUnavailable())
      lines.push("→ Facebook báo trang tìm kiếm này không xem được. Bấm lại 🔎 Tìm tất cả (bản mới dùng trang tìm Video cho Reels).");
    if (!st.posts && reelsSearch()) lines.push("→ Trang kết quả chưa có reel nào (chỉ lấy kết quả là reel, bỏ video thường). Cuộn xuống hoặc đổi từ khoá.");
    else if (!st.posts) lines.push("→ Không nhận ra bài nào: hãy cuộn xuống cho trang tải bài, hoặc bấm 📋 bên dưới và gửi cho người hỗ trợ.");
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
      version: chrome.runtime.getManifest().version, site: SITE, page, sortParam: !!new URL(location.href).searchParams.get("filters"),
      counts: { ...scanStats, samples: undefined }, samples: scanStats.samples,
      dom: {
        main: document.querySelectorAll('[role="main"]').length, feed: document.querySelectorAll('[role="feed"]').length,
        posinset: document.querySelectorAll("[aria-posinset]").length, article: document.querySelectorAll('[role="article"]').length,
        feedUnit: document.querySelectorAll('[data-pagelet^="FeedUnit"]').length, thPressable: document.querySelectorAll(TH_POST_SEL).length, thPostLinks: document.querySelectorAll('a[href*="/post/"]').length, dialogs: document.querySelectorAll('[role="dialog"]').length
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
    skipped = [];
    const skip = (el, message, reason, saved) => { if (skipped.length < 40) skipped.push({ el, reason, saved, snippet: (postAuthor(el) ? postAuthor(el) + ": " : "") + message.slice(0, 90) }); };
    for (const el of posts) {
      const message = postMessage(el);
      if (scanStats.samples.length < 5) scanStats.samples.push({ len: message.length, tag: el.getAttribute("role") || (el.hasAttribute("aria-posinset") ? "posinset" : "div"), eng: engagement(el).known });
      if (message.length < 2) { expandSeeMore(el); scanStats.noText++; if (TH) skip(el, "(chỉ có ảnh / video, hoặc chưa đọc được chữ)", "không đọc được nội dung bài"); continue; } // đang tải / chỉ có ảnh: chờ lần quét sau
      const author = postAuthor(el);
      const kw = matchKeyword(message); // chỉ xét nội dung bài, không xét tên người đăng
      if (!kw) {
        // Bài bị rút gọn "… Xem thêm": mở ra rồi đọc lại ở lần quét sau (từ khoá có thể ở phần bị ẩn).
        if (expandSeeMore(el)) scanStats.expanding++;
        else {
          const ex = settings.excludeKeywords.find((k) => k && norm(message).includes(norm(k)));
          const near = nearKeyword(message);
          if (ex && near) skip(el, message, `chứa từ loại trừ "${ex}"`);
          else if (near) skip(el, message, `có các chữ của "${near}" nhưng không đúng nguyên cụm (sai dấu / đảo chữ / dính liền)`);
        }
        scanStats.noKw++; continue;
      }
      if (matchedEls.has(el)) continue; // khung này đã có trong danh sách (dù nội dung đổi)
      // Bỏ khung lồng trong / bao ngoài một bài đã có (cùng một bài).
      if ([...matches.values()].some((m) => document.contains(m.el) && (m.el.contains(el) || el.contains(m.el)))) continue;
      const id = postId(el);
      if (matches.has(id)) {
        const mm = matches.get(id);
        if (!document.contains(mm.el) || mm.done) { mm.el = el; mm.eng = engagement(el); matchedEls.add(el); continue; } // cùng bài, Facebook vẽ lại
        skip(el, message, "trùng hệt (cùng người đăng, cùng nội dung) với một bài đã có trong danh sách"); continue;
      }
      const keys = postKeys(el, id);
      const saved = commentedMatch(doneState(state), keys);
      if (saved) { markSkipped(el); scanStats.commented++; skip(el, message, "đã bình luận rồi — " + dupReason(saved), saved); continue; }
      const eng = engagement(el);
      if (!passesEngagement(eng)) { scanStats.lowEng++; skip(el, message, `chưa đủ tương tác (${engText(eng) || "chưa đọc được số"})`); continue; } // chưa đủ tương tác (hoặc số chưa tải): xét lại ở lần quét sau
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
    scan();
    // Lần chạy vừa chuyển sang trang tìm từ khoá mới (cùng tab, trong 2 phút) -> chạy tiếp.
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem(RESUME_KEY) || "null"); sessionStorage.removeItem(RESUME_KEY); } catch (_) {}
    if (r && Date.now() - r.at < 120000 && settings.enabled && r.reel && onReelPage()) {
      commentOnReelPage(r);
    } else if (r && Date.now() - r.at < 120000 && r.stopped) {
      setStatus((r.note || "") + " Kết thúc lần chạy.");
    } else if (r && Date.now() - r.at < 120000 && settings.enabled && Array.isArray(r.searched)) {
      resumeCtx = { searched: r.searched, shortUntil: r.shortUntil, hiddenStreak: r.hiddenStreak };
      if (r.note) setStatus(r.note);
      setStatus(`Tiếp tục lần chạy với từ khoá "${urlQuery() || ""}"…`);
      setTimeout(() => { if (!batch) runBatch(); }, 4000);
    }
  }

  init();
})();
