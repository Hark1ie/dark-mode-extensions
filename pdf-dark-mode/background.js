// PDF Dark Mode — background worker.
'use strict';

// Clean up settings and keys left by older versions, so nothing hidden stays switched on.
chrome.runtime.onInstalled.addListener(async (details) => {
  // first install: a short page with the one switch only the user can turn on
  if (details.reason === 'install') chrome.tabs.create({ url: 'welcome.html' });
  await chrome.storage.sync.remove(['method', 'toolbar', 'disabledSites', 'viewerMode']);
  await chrome.storage.local.remove(['docPrefs', 'toolPrefs']);
  refreshBadge();
});

// Tabs that were already open keep the previous copy of the content script, cut off from
// the extension. Load the new one into them straight away: it takes over the page and
// removes what the old copy left, so no tab has to be refreshed after an update.
// Once per fresh start of the extension (install, update, Reload, switched off and on):
// session storage is emptied whenever the extension restarts like that, but not when the
// worker merely wakes up.
(async () => {
  try {
    const { tookOver } = await chrome.storage.session.get('tookOver');
    if (tookOver) return;
    await chrome.storage.session.set({ tookOver: true });
  } catch (e) { /* no session storage: just do it */ }
  takeOverOpenTabs();
})();
async function takeOverOpenTabs() {
  let tabs = [];
  try { tabs = await chrome.tabs.query({}); } catch (e) { return; }
  for (const tab of tabs) {
    if (!tab.id || tab.discarded) continue;
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content.js'] }).catch(() => {});
  }
}
chrome.runtime.onStartup.addListener(refreshBadge);

// Toolbar icon shows "OFF" while dark mode is switched off everywhere.
async function refreshBadge() {
  const { enabled = true } = await chrome.storage.sync.get('enabled');
  await chrome.action.setBadgeBackgroundColor({ color: '#5b5b5b' });
  await chrome.action.setBadgeText({ text: enabled ? '' : 'OFF' });
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.enabled) refreshBadge();
});

// Alt+Shift+D: switch dark mode on or off everywhere.
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-dark') return;
  const { enabled = true } = await chrome.storage.sync.get('enabled');
  await chrome.storage.sync.set({ enabled: !enabled });
});

// Snapshot of the visible tab: share of the page area that is light grey. A PDF that
// was dark to begin with turns light grey under the overlay; a dark title slide turns
// coloured, so it does not count.
async function lightFraction(windowId, top) {
  const url = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 50 });
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const W = 160;
  const H = Math.max(1, Math.round((bmp.height / bmp.width) * W));
  const ctx = new OffscreenCanvas(W, H).getContext('2d');
  ctx.drawImage(bmp, 0, 0, W, H);
  const x0 = Math.round(W * 0.3), x1 = Math.round(W * 0.7);
  const y0 = Math.round(H * Math.min(0.5, top + 0.08)), y1 = Math.round(H * 0.92);
  const d = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let light = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (0.2126 * r + 0.7152 * g + 0.0722 * b > 140 && Math.max(r, g, b) - Math.min(r, g, b) < 24) light++;
  }
  return light / (d.length / 4);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'pdfdm-analyze' || !sender.tab?.active) return;
  lightFraction(sender.tab.windowId, msg.top || 0)
    .then((light) => sendResponse({ light }))
    .catch(() => sendResponse(null));
  return true;
});
