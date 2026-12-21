'use strict';
const BROWSER = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';

document.getElementById('openDetails').onclick = () =>
  chrome.tabs.create({ url: `${BROWSER}://extensions/?id=${chrome.runtime.id}` });

// Show whether file access is on, and check again whenever the page comes back into view.

function check() {
  chrome.extension.isAllowedFileSchemeAccess((allowed) => {
    const s = document.getElementById('fileStatus');
    s.textContent = allowed ? 'Done: PDFs on this computer will be dark too.' : 'Not on yet.';
    s.classList.toggle('ok', allowed);
    document.getElementById('stepFiles').classList.toggle('done', allowed);
    document.getElementById('openDetails').hidden = allowed;
  });
}
check();
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
