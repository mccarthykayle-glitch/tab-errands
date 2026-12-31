// Clicking the toolbar icon does two things: it opens the side panel, and the
// browser grants access to that one tab (the "activeTab" permission).
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId });
  // Tells an open panel to refresh its "I can see..." line. No panel, no problem.
  chrome.runtime.sendMessage({ type: "tab-granted" }).catch(() => {});
});
