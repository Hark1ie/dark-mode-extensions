// Site Dark Mode — background worker.
// Dark mode runs on every site except the ones you turn off (stored in `excluded`). The
// content scripts are registered with those sites excluded, so they start before the page
// paints (no white flash) and nothing runs on the excluded sites.
'use strict';
importScripts('imgan.js');
const SCRIPT_IDS = ['sdm-hook', 'sdm-main'];

const hostOf = (url) => {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'file';
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.hostname.replace(/^www\./, '');
  } catch (e) { return null; }
};
const patternsFor = (host) =>
  host === 'file' ? ['file:///*'] : /^[\d.]+$|^localhost$|^\[/.test(host) ? [`*://${host}/*`] : [`*://${host}/*`, `*://www.${host}/*`];

// Dark mode is on for every site except the ones in `excluded` (and nowhere while `enabled`
// is false).
async function getState() {
  const { enabled = true, excluded = [] } = await chrome.storage.sync.get(['enabled', 'excluded']);
  return { enabled, excluded };
}

async function syncScripts() {
  const { enabled, excluded } = await getState();
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: SCRIPT_IDS }).catch(() => []);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
  if (!enabled) return;
  const matches = ['http://*/*', 'https://*/*', 'file:///*'];
  const excludeMatches = excluded.flatMap(patternsFor);
  const common = { matches, runAt: 'document_start', allFrames: true, matchOriginAsFallback: true };
  if (excludeMatches.length) common.excludeMatches = excludeMatches;
  await chrome.scripting.registerContentScripts([
    { ...common, id: 'sdm-hook', js: ['hook.js'], world: 'MAIN' },
    { ...common, id: 'sdm-main', css: ['early.css'], js: ['colors.js', 'dark.js'] },
  ]);
}

// Apply to tabs already open on that site right away.
async function applyToOpenTabs(host, on, forced) {
  const tabs = await chrome.tabs.query({});
  const { excluded } = await getState();
  for (const tab of tabs) {
    const h = hostOf(tab.url || '');
    if (!h || (host ? h !== host : excluded.includes(h))) continue;
    if (on) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['hook.js'], world: 'MAIN' });
        await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['colors.js', 'dark.js'] });
      } catch (e) { /* page we can't script */ }
    }
    chrome.tabs.sendMessage(tab.id, { type: 'sdm-set', on, forced }).catch(() => {});
  }
}

async function setSite(host, on, { forced = false } = {}) {
  if (!host) return;
  const { excluded } = await getState();
  const next = on ? excluded.filter((h) => h !== host) : [...new Set([...excluded, host])];
  await chrome.storage.sync.set({ excluded: next });
  const { forced: f = [] } = await chrome.storage.local.get({ forced: [] });
  await chrome.storage.local.set({ forced: forced ? [...new Set([...f, host])] : f.filter((h) => h !== host) });
  await syncScripts();
  await applyToOpenTabs(host, on, forced);
  refreshBadge();
}

async function setEnabled(on) {
  await chrome.storage.sync.set({ enabled: on });
  await syncScripts();
  await applyToOpenTabs(null, on, false);
  refreshBadge();
}

// Badge: "OFF" where dark mode is not applied (site turned off, or paused everywhere).
async function refreshBadge(tabId) {
  const tabs = tabId ? [await chrome.tabs.get(tabId).catch(() => null)] : await chrome.tabs.query({ active: true });
  const { enabled, excluded } = await getState();
  for (const t of tabs) {
    if (!t) continue;
    const h = hostOf(t.url || '');
    const off = h && (!enabled || excluded.includes(h));
    chrome.action.setBadgeText({ tabId: t.id, text: off ? 'OFF' : '' }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.action.setBadgeBackgroundColor({ color: '#5b5b5b' });
  await chrome.storage.sync.remove('sites'); // 1.0 kept a list of chosen sites; now it's all sites
  // icons are looked at again after an update (the old single-block cache goes too)
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(['imgCache', ...Object.keys(all).filter((k) => /^i[0-9a-z]+$/.test(k))]);
  mem.clear();
  chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  await syncScripts();
  // after an update, swap the new code into pages already open on your sites
  // and to tabs that were open before it was installed
  if ((await getState()).enabled) await applyToOpenTabs(null, true, false);
});

chrome.runtime.onStartup.addListener(syncScripts);
chrome.tabs.onActivated.addListener(({ tabId }) => refreshBadge(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.url || info.status === 'complete') refreshBadge(tabId); });

// Alt+Shift+W: switch the current site on or off.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-site') return;
  tab = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const host = hostOf(tab?.url || '');
  if (!host) return;
  const { excluded } = await getState();
  await setSite(host, excluded.includes(host));
});


// ------------------------------------------------------------------ icon pictures
// url -> data: URL of a light copy, or '' when the picture is left as it is. Each picture
// is stored under its own small key (a hash of its address), so only the pictures a page
// asks about are read, and only new results are written: never the whole cache at once.
const mem = new Map(); // recent results, while the worker is awake
function keyOf(url) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return 'i' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
let pendingWrites = {};
let writeTimer = 0;
function remember(url, res) {
  mem.set(url, res);
  if (mem.size > 3000) mem.delete(mem.keys().next().value);
  pendingWrites[keyOf(url)] = res;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    const w = pendingWrites;
    pendingWrites = {};
    chrome.storage.local.set(w);
  }, 1500);
}
const imgJobs = new Map();
let imgActive = 0;
const imgQueue = [];
function runQueued() {
  while (imgActive < 4 && imgQueue.length) {
    const [url, done] = imgQueue.shift();
    imgActive++;
    analyseImg(url).then(done, () => done('')).finally(() => { imgActive--; runQueued(); });
  }
}
async function analyseImg(url) {
  // the browser's own cache serves pictures the page has already loaded
  const r = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
  if (!r.ok) return '';
  const type = r.headers.get('content-type') || '';
  if (/jpe?g|svg/i.test(type)) return ''; // photos have no see-through parts: never icons
  const blob = await r.blob();
  if (blob.size > 200000) return '';
  const bmp = await createImageBitmap(blob);
  const { width: w, height: h } = bmp;
  if (!w || !h || w * h > 250000) { bmp.close(); return ''; }
  const cv = new OffscreenCanvas(w, h);
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0);
  bmp.close();
  const data = cx.getImageData(0, 0, w, h);
  if (!globalThis.__sdmLightenIcon(data.data)) return '';
  cx.putImageData(data, 0, 0);
  const out = new Uint8Array(await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let bin = '';
  for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
  return 'data:image/png;base64,' + btoa(bin);
}
// answers for a batch of addresses: from memory, then from disk, then by looking
async function iconsFor(urls) {
  const out = new Map();
  const need = [];
  for (const u of urls) {
    if (mem.has(u)) out.set(u, mem.get(u));
    else if (/\.jpe?g($|[?#])/i.test(u)) out.set(u, '');
    else need.push(u);
  }
  if (need.length) {
    const keys = need.map(keyOf);
    const got = await chrome.storage.local.get(keys);
    const todo = [];
    need.forEach((u, i) => {
      if (keys[i] in got) { mem.set(u, got[keys[i]]); out.set(u, got[keys[i]]); } else todo.push(u);
    });
    await Promise.all(todo.map((u) => {
      if (!imgJobs.has(u)) {
        imgJobs.set(u, new Promise((done) => { imgQueue.push([u, done]); runQueued(); }).then((res) => {
          imgJobs.delete(u);
          remember(u, res);
          return res;
        }));
      }
      return imgJobs.get(u).then((res) => out.set(u, res));
    }));
  }
  return out;
}

const cssCache = new Map();
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'sdm-imgs' && Array.isArray(msg.urls)) {
    iconsFor(msg.urls.slice(0, 200))
      .then((m) => sendResponse({ icons: Object.fromEntries([...m].filter(([, d]) => d)) }))
      .catch(() => sendResponse({ icons: {} }));
    return true;
  }
  if (msg.type === 'sdm-fetch') {
    // cross-origin stylesheet text (the page itself is not allowed to read it)
    const url = msg.url;
    if (cssCache.has(url)) { sendResponse({ text: cssCache.get(url) }); return; }
    fetch(url, { credentials: 'include' })
      .then((r) => (r.ok && /css|text\/plain|octet/i.test(r.headers.get('content-type') || 'text/css') ? r.text() : ''))
      .then((text) => {
        if (cssCache.size > 200) cssCache.delete(cssCache.keys().next().value);
        cssCache.set(url, text);
        sendResponse({ text });
      })
      .catch(() => sendResponse({ text: '' }));
    return true;
  }
  if (msg.type === 'sdm-native-dark' && msg.host) {
    chrome.storage.local.get({ nativeDark: [] }).then(({ nativeDark }) => {
      if (!nativeDark.includes(msg.host)) chrome.storage.local.set({ nativeDark: [...nativeDark, msg.host] });
      refreshBadge(sender.tab?.id);
    });
    return;
  }
  if (msg.type === 'sdm-set-enabled') {
    setEnabled(msg.on).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'sdm-set-site') {
    setSite(msg.host, msg.on, { forced: msg.forced }).then(() => sendResponse({ ok: true }));
    return true;
  }
});
