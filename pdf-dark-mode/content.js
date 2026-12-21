// PDF Dark Mode — content script.
// Runs in every frame at document_start. It acts only on PDFs: a whole-tab PDF in the
// browser's own viewer (Edge or Chrome) gets a click-through overlay that recolours
// what is behind it; a PDF embedded in a normal page gets a CSS filter.
(() => {
  'use strict';
  // one copy per page (the background worker also loads this into tabs already open when
  // the extension is installed or updated)
  if (globalThis.__pdfdmLoaded) return;
  globalThis.__pdfdmLoaded = true;
  const IS_PDF = document.contentType === 'application/pdf';
  const IS_TOP = window === window.top;
  const IS_EDGE = navigator.userAgent.includes('Edg/');
  const PDF_KEY = location.href.split('#')[0];
  const NS = 'http://www.w3.org/2000/svg';
  const FILTER_ID = 'pdfdm2-filter';
  const OVERLAY_ID = 'pdfdm2-overlay';
  const STRIP_ID = 'pdfdm2-overlay-top';
  const STYLE_ID = 'pdfdm2-style';
  // Elements of versions before 3.2.2, which a copy of such a version (left running in a
  // tab during an update) may have added. Removed once, so it has nothing left to do.
  const OLD_IDS = ['pdfdm-filter', 'pdfdm-overlay', 'pdfdm-overlay-top', 'pdfdm-style', 'pdfdm-catcher', 'pdfdm2-catcher'];
  function removeOld() {
    for (const id of OLD_IDS) {
      const e = document.getElementById(id);
      if (e) (id === 'pdfdm-filter' ? e.closest('svg') || e : e).remove();
    }
  }
  removeOld();
  const TOOLBAR = IS_EDGE ? 40 : 56; // height of the viewer's own toolbar (CSS px)
  const STRIP = 4; // px under the toolbar with their own filter (page shadow only)

  const SYNC_DEFAULTS = { enabled: true };
  const LOCAL_DEFAULTS = { disabledPdfs: [], forcedOnPdfs: [], autoDarkPdfs: [] };
  let settings = { ...SYNC_DEFAULTS };

  // After the extension is reloaded or updated, a page that was already open keeps this
  // old copy of the script, cut off from the extension: every call to it then throws
  // "Extension context invalidated". Calls go through these guards; once cut off, this
  // copy stops talking to the extension (dark mode stays as it is; a refresh loads the
  // new version).
  let retired = false;
  function alive() {
    if (retired) return false;
    try { if (chrome.runtime?.id) return true; } catch (e) { /* cut off */ }
    retire();
    return false;
  }
  function retire() {
    retired = true;
  }
  function send(msg, cb) {
    if (!alive()) return;
    try {
      chrome.runtime.sendMessage(msg, (res) => {
        let err = null;
        try { err = chrome.runtime.lastError; } catch (e) { err = e; }
        cb(err ? null : res);
      });
    } catch (e) { retire(); }
  }
  function storageGet(area, defs, cb) {
    if (!alive()) return;
    try { chrome.storage[area].get(defs, cb); } catch (e) { retire(); }
  }
  let local = { ...LOCAL_DEFAULTS };
  let ready = false; // settings loaded
  let gen = 0; // bumped on every change, so a snapshot taken mid-change is ignored
  let shownAt = 0; // when the overlay last became fully visible

  // ------------------------------------------------------------------ filter
  // Lightness inversion that keeps hue: paper -> #141414, ink -> #f0f0f0, colours keep
  // their hue. The viewer's own background and page shadows are left untouched.
  function ensureFilter() {
    if (document.getElementById(FILTER_ID)) return;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none';

    const table = (fn) => Array.from({ length: 256 }, (_, i) => (fn(i) ? 1 : 0)).join(' ');
    const rgbTables = (r, g, b) =>
      '<feComponentTransfer in="SourceGraphic">' +
      `<feFuncR type="table" tableValues="${r}"/><feFuncG type="table" tableValues="${g}"/><feFuncB type="table" tableValues="${b}"/>` +
      '</feComponentTransfer>' +
      // alpha = 1 only where all three channels matched
      '<feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 1 1 0 -2"';
    // Edge's background grey is matched exactly: dark code-editor screenshots in slides
    // often use #323232-#343434, and treating those as viewer background left speckled
    // patches in them. Chrome's #282828 keeps a 1-step tolerance.
    const around = (levels) => table((i) => levels.some((l) => (l === 51 ? i === 51 : Math.abs(i - l) <= 1)));

    // 1) The recolouring itself. Paper becomes #141414 and ink #f0f0f0 (linear tone
    //    curve, so the soft edges of letters keep their full weight).
    const tone = (name) =>
      `<feComponentTransfer result="${name}">` +
      '<feFuncR type="linear" slope="0.862" intercept="0.078"/>' +
      '<feFuncG type="linear" slope="0.862" intercept="0.078"/>' +
      '<feFuncB type="linear" slope="0.862" intercept="0.078"/>' +
      '</feComponentTransfer>';
    //    "hp": lightness inversion that keeps hue, with colour boosted by SAT so that
    //    coloured text and lines stay vivid:  out = 1 - Y + SAT * (c - Y)
    const SAT = 1.5;
    const LUMA = [0.2126, 0.7152, 0.0722];
    const hpRow = (ch) => LUMA.map((l, i) => ((i === ch ? SAT : 0) - (1 + SAT) * l).toFixed(4)).join(' ') + ' 0 1 ';
    const hp =
      `<feColorMatrix in="SourceGraphic" type="matrix" values="${hpRow(0)}${hpRow(1)}${hpRow(2)}0 0 0 1 0"/>` + tone('hp');
    // colour part of each pixel (c - Y), stored around 0.5, blurred a little sideways.
    // Real colour survives the blur; the two opposite sub-pixel edge colours of a letter
    // stroke (Chrome draws text with orange/blue edges) cancel out.
    const colourPart =
      '<feColorMatrix in="SourceGraphic" type="matrix" values="' +
      '0.3937 -0.3576 -0.0361 0 0.5 ' +
      '-0.1063 0.1424 -0.0361 0 0.5 ' +
      '-0.1063 -0.3576 0.4639 0 0.5 ' +
      '0 0 0 1 0"/>' +
      '<feGaussianBlur stdDeviation="6 2" result="cblur"/>';
    const absTable = (fn) =>
      Array.from({ length: 256 }, (_, i) => Math.max(0, Math.min(1, fn(Math.abs(i / 255 - 0.5)))).toFixed(3)).join(' ');
    const gateFrom = (tv, name) =>
      '<feComponentTransfer in="cblur">' +
      `<feFuncR type="table" tableValues="${tv}"/><feFuncG type="table" tableValues="${tv}"/><feFuncB type="table" tableValues="${tv}"/>` +
      '</feComponentTransfer>' +
      `<feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 1 1 0 0" result="${name}"/>`;
    let recolour = hp;
    let layers = ['hp'];
    if (!IS_EDGE) {
      // Chrome: plain per-channel inversion ("inv", exact for sub-pixel text edges)
      // everywhere, and the hue-keeping version only where the colour is real.
      recolour +=
        colourPart +
        '<feColorMatrix in="SourceGraphic" type="matrix" values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"/>' +
        tone('inv') +
        gateFrom(absTable((d) => 100 * d - 1), 'gate') +
        '<feComposite in="hp" in2="gate" operator="in" result="hpc"/>';
      layers = ['inv', 'hpc'];
    }

    const dark = recolour;
    const mergeOf = (names) => '<feMerge>' + names.map((n) => `<feMergeNode in="${n}"/>`).join('') + '</feMerge>';

    // 2) Pixels of the viewer's own background colour (Edge dark theme #333333,
    //    Chrome #282828).
    const key = rgbTables(around([51, 40]), around([51, 40, 41]), around([51, 40, 42])) + ' result="key"/>';

    // 3) Text can contain those colours too (dark grey text, soft edges of small
    //    letters). Only long solid runs count as real background: wide and a few px
    //    tall (the gap between pages) or tall and a few px wide (the side margins).
    //    Letter strokes never qualify. Then spread a few px to cover the page shadow.
    const near =
      '<feGaussianBlur in="key" stdDeviation="40 0.5" result="runH"/>' +
      '<feGaussianBlur in="key" stdDeviation="0.5 40" result="runV"/>' +
      '<feComposite in="runH" in2="runV" operator="arithmetic" k1="0" k2="30" k3="30" k4="-18"/>' +
      '<feGaussianBlur stdDeviation="6" result="near"/>';

    // 4) What may be left untouched there: the background itself and the page shadow,
    //    i.e. dark neutral greys. Pure black (text) is excluded, so text is never kept.
    const dn = table((i) => i >= 16 && i < 56);
    const shade = rgbTables(dn, dn, dn) + ' result="shade"/>';

    const finish =
      '<feComposite in="SourceGraphic" in2="mask" operator="in" result="keep"/>' + mergeOf([...layers, 'keep']);
    const open = (id) => `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">`;

    if (IS_EDGE) {
      // Edge: the same result in fewer full-screen steps, so drawing and scrolling stay
      // smooth: the tone curve is folded into the colour matrix, the masks are joined in
      // one step, and page-gap bands are looked for across only (pages stack vertically).
      const hpTone = (ch) => LUMA.map((l, i) => (0.862 * ((i === ch ? SAT : 0) - (1 + SAT) * l)).toFixed(4)).join(' ') + ' 0 0.94 ';
      const hpOne = `<feColorMatrix in="SourceGraphic" type="matrix" values="${hpTone(0)}${hpTone(1)}${hpTone(2)}0 0 0 1 0" result="hp"/>`;
      const edgeFilter = (id) =>
        open(id) + hpOne + key +
        '<feGaussianBlur in="key" stdDeviation="40 0.5" result="runH"/>' +
        '<feGaussianBlur in="key" stdDeviation="0.5 40" result="runV"/>' +
        '<feComposite in="runH" in2="runV" operator="arithmetic" k1="0" k2="30" k3="30" k4="-18"/>' +
        '<feGaussianBlur stdDeviation="6" result="near"/>' +
        shade +
        // gaps between pages: rows that are dark grey right across the window, up to ~60px
        // tall. Taller dark areas are page content.
        '<feGaussianBlur in="shade" stdDeviation="160 0.6" result="bandH"/>' +
        '<feGaussianBlur in="bandH" stdDeviation="0 60" result="areaH"/>' +
        '<feComposite in="bandH" in2="areaH" operator="arithmetic" k1="0" k2="50" k3="-25" k4="-39" result="thinH"/>' +
        '<feMerge result="near2"><feMergeNode in="near"/><feMergeNode in="thinH"/></feMerge>' +
        '<feComposite in="shade" in2="near2" operator="arithmetic" k1="400" k2="0" k3="0" k4="-0.4" result="mask"/>' +
        '<feComposite in="SourceGraphic" in2="mask" operator="in" result="keep"/>' + mergeOf(['hp', 'keep']) + '</filter>';
      svg.innerHTML = edgeFilter(FILTER_ID) +
        // light version for tabs out of sight (see "tabs out of sight" below): the colour
        // change, with only the viewer's exact background grey kept; no full-screen blurs
        open(FILTER_ID + '-lite') + hpOne + key.replace('result="key"', 'result="mask"') + finish + '</filter>' +
        open(FILTER_ID + '-top') + hpOne + rgbTables(dn, dn, dn) + ' result="mask"/>' + finish + '</filter>';
    } else {
      // Chrome: the same steps trimmed the same way (tone folded into the matrices, masks
      // joined, gap bands across only, gaps up to ~60px).
      const hpTone = (ch) => LUMA.map((l, i) => (0.862 * ((i === ch ? SAT : 0) - (1 + SAT) * l)).toFixed(4)).join(' ') + ' 0 0.94 ';
      const darkFast =
        `<feColorMatrix in="SourceGraphic" type="matrix" values="${hpTone(0)}${hpTone(1)}${hpTone(2)}0 0 0 1 0" result="hp"/>` +
        colourPart +
        '<feColorMatrix in="SourceGraphic" type="matrix" values="-0.862 0 0 0 0.94  0 -0.862 0 0 0.94  0 0 -0.862 0 0.94  0 0 0 1 0" result="inv"/>' +
        gateFrom(absTable((d) => 100 * d - 1), 'gate') +
        '<feComposite in="hp" in2="gate" operator="in" result="hpc"/>';
      svg.innerHTML =
        open(FILTER_ID) + darkFast + key + near + shade +
        // gaps between pages: rows dark grey right across the window, up to ~60px tall
        '<feGaussianBlur in="shade" stdDeviation="160 0.6" result="bandH"/>' +
        '<feGaussianBlur in="bandH" stdDeviation="0 60" result="areaH"/>' +
        '<feComposite in="bandH" in2="areaH" operator="arithmetic" k1="0" k2="50" k3="-25" k4="-39" result="thinH"/>' +
        '<feMerge result="near2"><feMergeNode in="near"/><feMergeNode in="thinH"/></feMerge>' +
        '<feComposite in="shade" in2="near2" operator="arithmetic" k1="400" k2="0" k3="0" k4="-0.4" result="mask"/>' +
        finish + '</filter>' +
        // the few px right under the toolbar: the page shadow there has no background
        // next to it, so every dark neutral grey is kept
        open(FILTER_ID + '-top') + darkFast + rgbTables(dn, dn, dn) + ' result="mask"/>' + finish + '</filter>' +
        open(FILTER_ID + '-lite') + darkFast + key.replace('result="key"', 'result="mask"') + finish + '</filter>';
    }
    document.documentElement.appendChild(svg);
  }


  // ------------------------------------------------------------------ state
  // Per-PDF choice wins; otherwise PDFs detected as already dark are left alone.
  function pdfState() {
    if (local.disabledPdfs.includes(PDF_KEY)) return 'off';
    if (local.forcedOnPdfs.includes(PDF_KEY)) return 'on';
    if (local.autoDarkPdfs.includes(PDF_KEY)) return 'auto-off';
    return 'auto';
  }
  function isOn() {
    if (!settings.enabled) return false;
    const st = pdfState();
    return st === 'on' || st === 'auto';
  }

  // ------------------------------------------------------------------ whole-tab PDFs
  const BASE = 'position:fixed;left:0;right:0;pointer-events:none;z-index:2147483647;';
  function layer(id) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.setAttribute('aria-hidden', 'true');
      document.documentElement.appendChild(el);
    }
    return el;
  }
  function applyOverlay(animate) {
    if (retired) return; // cut off from the extension: a newer copy looks after the page
    const on = isOn();
    const el = document.getElementById(OVERLAY_ID);
    const strip = document.getElementById(STRIP_ID);
    if (!on) {
      for (const e of [el, strip]) {
        if (!e) continue;
        if (animate) {
          e.style.opacity = '0';
          setTimeout(() => e.style.opacity === '0' && e.remove(), 200);
        } else e.remove();
      }
      return;
    }
    ensureFilter();
    const top = document.fullscreenElement ? 0 : TOOLBAR;
    const fade = animate ? 'transition:opacity .18s ease;' : '';
    const main = layer(OVERLAY_ID);
    const f = `url(#${FILTER_ID}${lite ? '-lite' : ''})`;
    main.style.cssText = BASE + fade + `bottom:0;top:${top + (top ? STRIP : 0)}px;backdrop-filter:${f};opacity:${animate && !el ? 0 : 1};`;
    if (top) {
      const s = layer(STRIP_ID);
      const ft = `url(#${FILTER_ID}-top)`;
      s.style.cssText = BASE + fade + `top:${top}px;height:${STRIP}px;backdrop-filter:${ft};opacity:${animate && !strip ? 0 : 1};`;
    } else if (strip) strip.remove();
    if (animate) requestAnimationFrame(() => requestAnimationFrame(() => {
      for (const id of [OVERLAY_ID, STRIP_ID]) { const e = document.getElementById(id); if (e) e.style.opacity = '1'; }
    }));
    if (!el) shownAt = performance.now() + (animate ? 250 : 0);
  }

  // ------------------------------------------------------------------ tabs out of sight
  // Switching to a PDF tab, or hovering over it for a tab preview, makes the browser draw
  // the whole page through the filter from scratch. The full filter (with its full-screen
  // blurs that keep the viewer's background and page shadows untouched) makes that slow.
  // So while the tab is out of sight it carries the light version, which draws quickly
  // (tab previews use it too); right after the tab has appeared, the full version takes
  // over. Until then page shadows may show as light edges, for about as long as the full
  // filter takes to draw: the moment the browser used to spend before showing the tab.
  let lite = document.visibilityState === 'hidden';
  if (IS_PDF && IS_TOP) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (!lite) { lite = true; applyOverlay(false); }
      } else if (lite) {
        // the tab appears with the light version; the full one follows on the next frames
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (document.visibilityState !== 'visible' || !lite) return;
          lite = false;
          applyOverlay(false);
        }));
      }
    });
  }

  // ------------------------------------------------------------------ embedded PDFs
  const EMBED_SEL =
    'embed[type="application/pdf"],object[type="application/pdf"],embed[src$=".pdf" i],object[data$=".pdf" i],iframe[src$=".pdf" i]';
  function applyEmbeds() {
    let style = document.getElementById(STYLE_ID);
    const found = !!document.querySelector(EMBED_SEL);
    // ordinary pages: settings are only read once a PDF actually shows up on the page
    if (found && !settingsAsked) { loadSettings(); return; }
    if (!ready) return;
    if (!settings.enabled || !found) {
      if (style) style.remove();
      return;
    }
    ensureFilter();
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      document.documentElement.appendChild(style);
    }
    style.textContent = `${EMBED_SEL}{filter:url(#${FILTER_ID}) !important}`;
  }

  const apply = (animate) => (IS_PDF ? applyOverlay(animate) : applyEmbeds());

  if (IS_PDF) {
    applyOverlay(false); // at once, before settings arrive: no white flash
    document.addEventListener('fullscreenchange', () => applyOverlay(false));
  } else {
    document.addEventListener('DOMContentLoaded', () => apply(false));
    window.addEventListener('load', () => {
      apply(false);
      setTimeout(() => apply(false), 2000); // viewers inserted late
    });
  }

  let pending = 2;
  let settingsAsked = false;
  const loaded = () => {
    if (--pending) return;
    ready = true;
    apply(false);
    if (IS_PDF && IS_TOP) scheduleDarkCheck();
  };
  function loadSettings() {
    if (settingsAsked) return;
    settingsAsked = true;
    storageGet('sync', SYNC_DEFAULTS, (s) => { settings = { ...SYNC_DEFAULTS, ...s }; loaded(); });
    storageGet('local', LOCAL_DEFAULTS, (s) => { local = { ...LOCAL_DEFAULTS, ...s }; loaded(); });
  }
  if (IS_PDF) loadSettings();
  if (alive()) chrome.storage.onChanged.addListener((changes, area) => {
    const src = area === 'sync' ? settings : area === 'local' ? local : null;
    if (!src) return;
    const defs = area === 'sync' ? SYNC_DEFAULTS : LOCAL_DEFAULTS;
    let touched = false;
    for (const k of Object.keys(defs)) {
      if (changes[k]) { src[k] = changes[k].newValue ?? defs[k]; touched = true; }
    }
    if (touched) gen++;
    if (touched && ready) apply(true);
  });

  // ------------------------------------------------------------------ already-dark PDFs
  // The page can't be read from here, so the background worker takes one snapshot of the
  // tab, once. With dark mode applied, a normal PDF looks dark; one that was dark to begin
  // with now looks light grey. Such PDFs are switched off and remembered.
  function scheduleDarkCheck() {
    let done = false, tries = 0;
    const settled = () => isOn() && pdfState() === 'auto' && document.visibilityState === 'visible' &&
      !!document.getElementById(OVERLAY_ID) && performance.now() - shownAt > 400;
    const finish = () => { done = true; document.removeEventListener('visibilitychange', onShow); };
    const check = (confirming) => {
      if (done) return;
      if (!settled()) { if (++tries < 4 && document.visibilityState === 'visible') setTimeout(() => check(confirming), 800); return; }
      const g = gen;
      send({ type: 'pdfdm-analyze', top: TOOLBAR / Math.max(1, innerHeight) }, (res) => {
        if (done || !res || g !== gen) return;
        if (res.light <= 0.5) return finish(); // a normal PDF: nothing more to do
        if (!confirming) { setTimeout(() => check(true), 500); return; } // confirm once
        finish();
        storageGet('local', LOCAL_DEFAULTS, (st) => {
          const list = st.autoDarkPdfs.filter((x) => x !== PDF_KEY);
          list.push(PDF_KEY);
          try { chrome.storage.local.set({ autoDarkPdfs: list.slice(-500) }); } catch (e) { retire(); }
        });
      });
    };
    // once, the first time the PDF is on screen (now, or when its tab is first opened)
    const onShow = () => { if (document.visibilityState === 'visible') setTimeout(() => check(false), 900); };
    if (document.visibilityState === 'visible') setTimeout(() => check(false), 900);
    else document.addEventListener('visibilitychange', onShow);
  }

  // ------------------------------------------------------------------ popup queries
  if (alive()) chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'pdfdm-state' && IS_TOP) {
      sendResponse({ isPdf: IS_PDF, key: PDF_KEY, state: pdfState(), on: isOn() });
    }
  });
})();
