// Site Dark Mode — runs in the page itself. Lets the extension know when the page
// changes its CSS without touching the DOM (CSS-in-JS libraries use insertRule), and
// marks elements that get a shadow root so their styles can be darkened too.
(() => {
  if (window.__sdmHook) return;
  window.__sdmHook = true;
  let queued = false;
  const ping = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; document.dispatchEvent(new CustomEvent('__sdm-css')); });
  };
  const P = CSSStyleSheet.prototype;
  for (const name of ['insertRule', 'deleteRule', 'addRule', 'removeRule', 'replaceSync']) {
    const orig = P[name];
    if (typeof orig !== 'function') continue;
    P[name] = function () { const r = orig.apply(this, arguments); ping(); return r; };
  }
  const origReplace = P.replace;
  if (origReplace) P.replace = function () { return origReplace.apply(this, arguments).then((r) => { ping(); return r; }); };
  const adopted = Object.getOwnPropertyDescriptor(Document.prototype, 'adoptedStyleSheets');
  if (adopted && adopted.set) {
    Object.defineProperty(Document.prototype, 'adoptedStyleSheets', {
      configurable: true, enumerable: adopted.enumerable,
      get() { return adopted.get.call(this); },
      set(v) { adopted.set.call(this, v); ping(); },
    });
  }
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = attach.call(this, init);
    if (init && init.mode === 'open') {
      const host = this;
      queueMicrotask(() => host.setAttribute('data-sdm-shadow', ''));
    }
    return root;
  };
})();
