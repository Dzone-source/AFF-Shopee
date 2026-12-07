// Sau khi cài / bấm Tải lại plugin: nạp lại script vào các tab Facebook đang mở,
// để không phải nhấn F5 từng tab.
async function reinjectFacebookTabs() {
  const tabs = await chrome.tabs.query({ url: "https://*.facebook.com/*" });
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
