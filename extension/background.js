// Sau khi cài / bấm Tải lại plugin: nạp lại script vào các tab Facebook đang mở,
// để không phải nhấn F5 từng tab.
async function reinjectFacebookTabs() {
  const tabs = await chrome.tabs.query({ url: ["https://*.facebook.com/*", "https://*.threads.com/*", "https://*.threads.net/*"] });
  let n = 0;
  for (const tab of tabs) {
    try {
      await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["content.css"] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["shared.js", "content.js"] });
      n++;
    } catch (e) { /* tab đang tải hoặc bị chặn: bỏ qua */ }
  }
  return n;
}
chrome.runtime.onInstalled.addListener(() => { reinjectFacebookTabs(); });

// Mở mỗi từ khoá một tab tìm kiếm (Facebook chỉ tìm được 1 từ khoá mỗi lần).
importScripts("shared.js");
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.type !== "fca-search") return;
  const kws = (msg.keywords || []).slice(0, 10);
  kws.forEach((k, i) => chrome.tabs.create({ url: searchUrlFor(msg.site, k, msg.recent !== false, !!msg.quote, msg.searchType), active: i === 0 }));
  reply({ opened: kws.length });
});
