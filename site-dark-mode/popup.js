'use strict';
const $ = (id) => document.getElementById(id);
const BROWSER = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';

const hostOf = (url) => {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'file';
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.hostname.replace(/^www\./, '');
  } catch (e) { return null; }
};
const label = (h) => (h === 'file' ? 'Files on this computer' : h);

$('version').textContent = 'v' + chrome.runtime.getManifest().version;
$('shortcuts').onclick = () => chrome.tabs.create({ url: `${BROWSER}://extensions/shortcuts` });
chrome.commands?.getAll?.((cmds) => {
  const c = cmds.find((x) => x.name === 'toggle-site');
  if (c) $('shortcut').textContent = c.shortcut || 'Not set';
});

let tab = null;
let host = null;

async function render() {
  const { enabled = true, excluded = [] } = await chrome.storage.sync.get(['enabled', 'excluded']);
  const { forced = [] } = await chrome.storage.local.get({ forced: [] });
  $('enabled').checked = enabled;
  $('enabledSub').textContent = enabled ? 'On for all sites' : 'Paused everywhere';

  // current site
  const card = $('siteCard');
  if (!host) {
    card.classList.add('disabled');
    $('site').disabled = true;
    $('host').textContent = 'This page';
    $('siteSub').textContent = "Browser pages can't be changed";
    $('faviconFallback').textContent = '';
    $('nativeNote').hidden = true;
  } else {
    const on = !excluded.includes(host);
    let live = null;
    try { live = await chrome.tabs.sendMessage(tab.id, { type: 'sdm-state' }, { frameId: 0 }); } catch (e) { live = null; }
    const native = enabled && on && !forced.includes(host) && !!(live && live.nativeDark);
    $('site').checked = on && !native;
    $('site').disabled = !enabled;
    card.classList.toggle('disabled', !enabled);
    $('host').textContent = label(host);
    $('siteSub').textContent = !enabled ? 'Paused' : native ? 'Already dark' : on ? 'Dark' : 'Kept light';
    $('nativeNote').hidden = !native;
    if (tab?.favIconUrl && /^(https?|data):/.test(tab.favIconUrl)) {
      $('favicon').src = tab.favIconUrl;
      $('favicon').hidden = false;
      $('faviconFallback').hidden = true;
    } else {
      $('faviconFallback').textContent = (host[0] || '?').toUpperCase();
    }
  }

  // sites turned off
  const list = $('list');
  list.textContent = '';
  const sorted = [...excluded].sort((a, b) => (a === host ? -1 : b === host ? 1 : a.localeCompare(b)));
  for (const h of sorted) {
    const li = document.createElement('li');
    if (h === host) li.className = 'current';
    const ic = document.createElement('i');
    ic.className = 'dot';
    ic.textContent = h === 'file' ? '' : h[0].toUpperCase();
    const name = document.createElement('span');
    name.textContent = label(h);
    name.title = label(h);
    const rm = document.createElement('button');
    rm.className = 'remove';
    rm.title = `Make ${label(h)} dark again`;
    rm.setAttribute('aria-label', `Make ${label(h)} dark again`);
    rm.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    rm.onclick = async () => {
      await chrome.runtime.sendMessage({ type: 'sdm-set-site', host: h, on: true });
      render();
    };
    li.append(ic, name, rm);
    list.append(li);
  }
  $('count').textContent = excluded.length ? excluded.length : '';
  $('empty').hidden = excluded.length > 0;
}

async function main() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  host = hostOf(tab?.url || '');
  if (host && /^https:\/\/(chromewebstore\.google\.com|microsoftedge\.microsoft\.com\/addons)/.test(tab.url)) host = null;
  await render();
  $('enabled').onchange = async (e) => {
    $('enabledSub').textContent = e.target.checked ? 'On for all sites' : 'Paused everywhere';
    await chrome.runtime.sendMessage({ type: 'sdm-set-enabled', on: e.target.checked });
    setTimeout(render, 300);
  };
  $('site').onchange = async (e) => {
    $('siteSub').textContent = e.target.checked ? 'Dark' : 'Kept light';
    await chrome.runtime.sendMessage({ type: 'sdm-set-site', host, on: e.target.checked });
    setTimeout(render, 300);
  };
  $('force').onclick = async () => {
    await chrome.runtime.sendMessage({ type: 'sdm-set-site', host, on: true, forced: true });
    render();
  };
}
main();
