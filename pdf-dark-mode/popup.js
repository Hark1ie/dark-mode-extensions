'use strict';
const $ = (id) => document.getElementById(id);
const BROWSER = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';
const LOCAL_DEFAULTS = { disabledPdfs: [], forcedOnPdfs: [], autoDarkPdfs: [] };

$('version').textContent = 'v' + chrome.runtime.getManifest().version;
$('shortcuts').onclick = () => chrome.tabs.create({ url: `${BROWSER}://extensions/shortcuts` });

function note(text, action) {
  $('note').hidden = false;
  $('noteText').textContent = text;
  const b = $('noteAction');
  b.hidden = !action;
  if (action) {
    b.textContent = action.label;
    b.onclick = action.run;
  }
}

const openDetails = () => chrome.tabs.create({ url: `${BROWSER}://extensions/?id=${chrome.runtime.id}` });

async function main() {
  // PDFs saved on the computer (file://) need "Allow access to file URLs", a switch only
  // the user can turn on: point straight at it while it's off.
  chrome.extension.isAllowedFileSchemeAccess((allowed) => {
    $('fileCard').hidden = allowed;
    $('fileAllow').onclick = () => { openDetails(); window.close(); };
  });

  const { enabled = true } = await chrome.storage.sync.get('enabled');
  $('enabled').checked = enabled;
  const setEnabledSub = (on) => ($('enabledSub').textContent = on ? 'On for all PDFs' : 'Off everywhere');
  setEnabledSub(enabled);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let info = null;
  try {
    info = await chrome.tabs.sendMessage(tab.id, { type: 'pdfdm-state' }, { frameId: 0 });
  } catch (e) { /* no content script in this tab */ }

  const url = tab?.url || '';
  const looksPdf = /\.pdf($|[?#])/i.test(url);
  if (!info && looksPdf && !url.startsWith('file:')) {
    note('Reload this tab to darken it.', { label: 'Reload', run: () => { chrome.tabs.reload(tab.id); window.close(); } });
  }

  const showPdf = (st, globalOn) => {
    $('pdf').checked = st === 'on' || st === 'auto';
    $('pdf').disabled = !globalOn;
    $('pdfSub').textContent = !globalOn
      ? 'Dark mode is off'
      : st === 'auto-off'
        ? 'Already dark, so left as it is'
        : st === 'off' ? 'Shown in original colours' : 'Dark';
  };

  if (info?.isPdf) {
    $('pdfCard').hidden = false;
    let state = info.state;
    showPdf(state, enabled);
    $('pdf').onchange = async (e) => {
      const l = await chrome.storage.local.get(LOCAL_DEFAULTS);
      const off = l.disabledPdfs.filter((k) => k !== info.key);
      const on = l.forcedOnPdfs.filter((k) => k !== info.key);
      (e.target.checked ? on : off).push(info.key);
      await chrome.storage.local.set({ disabledPdfs: off.slice(-500), forcedOnPdfs: on.slice(-500) });
      state = e.target.checked ? 'on' : 'off';
      showPdf(state, $('enabled').checked);
    };
    $('enabled').addEventListener('change', () => showPdf(state, $('enabled').checked));
  }

  $('enabled').addEventListener('change', (e) => {
    chrome.storage.sync.set({ enabled: e.target.checked });
    setEnabledSub(e.target.checked);
  });

  chrome.commands?.getAll?.((cmds) => {
    const c = cmds.find((x) => x.name === 'toggle-dark');
    if (c) $('shortcut').textContent = c.shortcut || 'Not set';
  });
}
main();
