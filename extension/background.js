// Guardrail service worker. Its one job: when the on-page "check before you
// pay" pill is clicked, open the popup on that tab and have it run the check.

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== "guardrail:open-check" || !sender.tab) return false;
  const tab = sender.tab;
  (async () => {
    await chrome.storage.session.set({ pendingCheck: { tabId: tab.id, at: Date.now() } });
    try {
      // Chrome 127+: opens the popup for the window the pill was clicked in.
      await chrome.action.openPopup({ windowId: tab.windowId });
      sendResponse({ opened: true });
    } catch {
      // Older Chrome, or the window isn't focused: point at the toolbar icon.
      await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#0b7a5f" }).catch(() => {});
      await chrome.action.setBadgeText({ tabId: tab.id, text: "1" }).catch(() => {});
      sendResponse({ opened: false });
    }
  })();
  return true; // async sendResponse
});

// Open the settings page once, right after install, so the server address is set.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});
