// Site Dark Mode — content script (isolated world).
// Registered by the background worker only for the sites you chose. It reads each of the
// page's stylesheets and adds one override sheet with the same rules in dark colours, so
// the page keeps its own design, and photos, videos and logos keep their real colours.
(() => {
  'use strict';
  const BUILD = chrome.runtime.getManifest().version;
  // A page left open while the extension is reloaded keeps this old copy, cut off from
  // the extension: calls to it then throw "Extension context invalidated". All calls go
  // through here and are simply dropped once that happens.
  function send(msg, cb) {
    try {
      if (!chrome.runtime?.id) return;
      chrome.runtime.sendMessage(msg, (res) => {
        let err = null;
        try { err = chrome.runtime.lastError; } catch (e) { err = e; }
        if (cb) cb(err ? null : res);
      });
    } catch (e) { /* cut off from the extension */ }
  }
  if (window.__sdm) {
    if (window.__sdm.build === BUILD) { window.__sdm.enable(); return; }
    try { window.__sdm.disable(); } catch (e) { /* older copy */ }
  }
  // remove what an older copy of the extension left in the page
  try { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => !s.__sdm); } catch (e) { /* */ }

  // only web pages: PDFs, images and plain text files opened in a tab are left alone
  if (!/html|xml/i.test(document.contentType || 'text/html')) {
    document.documentElement && document.documentElement.setAttribute('data-sdm-off', '');
    return;
  }
  const C = globalThis.__sdmColors;
  const HOST = location.protocol === 'file:' ? 'file' : location.hostname.replace(/^www\./, '');
  const IS_TOP = window === window.top;

  // property -> mapping type
  const TYPE = {
    'background-color': 'bg', 'background-image': 'bg',
    color: 'fg', '-webkit-text-fill-color': 'fg', 'caret-color': 'fg', 'text-decoration-color': 'fg',
    'text-emphasis-color': 'fg', '-webkit-text-stroke-color': 'fg', 'accent-color': 'bg',
    'border-top-color': 'bd', 'border-right-color': 'bd', 'border-bottom-color': 'bd', 'border-left-color': 'bd',
    'border-block-start-color': 'bd', 'border-block-end-color': 'bd', 'border-inline-start-color': 'bd',
    'border-inline-end-color': 'bd', 'outline-color': 'bd', 'column-rule-color': 'bd',
    'box-shadow': 'sh', 'text-shadow': 'sh', 'filter': null,
    fill: 'ic', stroke: 'ic', 'stop-color': 'bg', 'flood-color': 'bg', 'lighting-color': 'bg',
    'scrollbar-color': 'bd',
  };
  // shorthands that hide their colour longhands when they use var()
  const SHORT = {
    'background-color': 'background', 'background-image': 'background',
    'border-top-color': ['border-top', 'border-color', 'border'], 'border-right-color': ['border-right', 'border-color', 'border'],
    'border-bottom-color': ['border-bottom', 'border-color', 'border'], 'border-left-color': ['border-left', 'border-color', 'border'],
    'border-block-start-color': ['border-block-start', 'border-block-color', 'border-block'],
    'border-block-end-color': ['border-block-end', 'border-block-color', 'border-block'],
    'border-inline-start-color': ['border-inline-start', 'border-inline-color', 'border-inline'],
    'border-inline-end-color': ['border-inline-end', 'border-inline-color', 'border-inline'],
    'outline-color': 'outline', 'column-rule-color': 'column-rule', 'text-decoration-color': 'text-decoration',
  };
  const SHORT_TYPE = { background: 'bg', border: 'bd', 'border-top': 'bd', 'border-right': 'bd', 'border-bottom': 'bd',
    'border-left': 'bd', 'border-color': 'bd', 'border-block': 'bd', 'border-inline': 'bd', 'border-block-start': 'bd',
    'border-block-end': 'bd', 'border-inline-start': 'bd', 'border-inline-end': 'bd', 'border-block-color': 'bd',
    'border-inline-color': 'bd', outline: 'bd', 'column-rule': 'bd', 'text-decoration': 'fg' };
  const VAR_TYPES = ['bg', 'fg', 'bd', 'ic', 'sh'];
  // properties whose value is a single colour (var() there can be resolved at runtime)
  const COLOR_LONGHAND = new Set(['background-color', 'color', '-webkit-text-fill-color', 'caret-color', 'text-decoration-color',
    'text-emphasis-color', '-webkit-text-stroke-color', 'accent-color', 'border-top-color', 'border-right-color',
    'border-bottom-color', 'border-left-color', 'border-block-start-color', 'border-block-end-color',
    'border-inline-start-color', 'border-inline-end-color', 'outline-color', 'column-rule-color', 'stop-color',
    'flood-color', 'lighting-color']);

  const BG = C.mapColor('#ffffff', 'bg');
  const FG = C.mapColor('#000000', 'fg');
  const LINK = C.mapColor('#0000ee', 'fg');
  const VISITED = C.mapColor('#551a8b', 'fg');

  // ------------------------------------------------------------------ state
  let enabled = true;
  let started = false;
  const override = new CSSStyleSheet(); // goes last in the cascade (adopted)
  override.__sdm = true;
  // light copies of icon pictures, as custom properties on :root. Kept apart from the
  // main sheet so the (large) picture data isn't rebuilt every time the page changes.
  const iconSheet = new CSSStyleSheet();
  iconSheet.__sdm = true;
  const shadowCss = new WeakMap(); // shadow-root sheet -> { sig, css }
  const shadowText = new WeakMap(); // shadow root -> last text given to its sheet
  let hiddenDirty = false;
  const sheetCss = new Map(); // CSSStyleSheet | key -> override css text
  const sheetSig = new WeakMap(); // sheet -> rule count when processed
  const fetched = new Map(); // href -> css text (cross-origin)
  const fetching = new Set();
  let antiFlash = null;
  let rebuildQueued = false;
  let observer = null;
  let pollTimer = 0;
  const shadowSheets = new Map(); // shadowRoot -> CSSStyleSheet
  let curBase = document.baseURI; // address relative url()s in the sheet being read resolve against
  const imgIds = new Map(); // absolute picture url -> number used in its --sdmiN variable
  const imgIcons = new Map(); // number -> light copy (data: url)
  const imgWanted = new Set(); // urls not yet asked about
  let imgAsk = 0;

  // ------------------------------------------------------------------ rule conversion
  function prelude(rule) {
    const t = rule.cssText;
    const i = t.indexOf('{');
    return i < 0 ? '' : t.slice(0, i).trim();
  }

  // background pictures: each one goes through a variable that points at a light copy when
  // the picture turns out to be a dark grey icon, and at the picture itself otherwise
  function iconDecl(v, imp) {
    if (v === 'none') return `background-image:none${imp};`; // keeps the original order of rules
    const m = /^url\(\s*(['"]?)([^'")]*)\1\s*\)$/i.exec(v.trim());
    if (!m || /^data:image\/svg/i.test(m[2])) return '';
    let abs;
    try { abs = new URL(m[2], curBase).href; } catch (e) { return ''; }
    if (!/^(https?:|data:image\/(png|gif|webp))/i.test(abs) || abs.length > 30000) return '';
    let id = imgIds.get(abs);
    if (id === undefined) {
      id = imgIds.size + 1;
      imgIds.set(abs, id);
      if (id <= 1500) imgWanted.add(abs); // enough for any real page's icons
      if (!imgAsk) imgAsk = setTimeout(askIcons, 0);
    }
    return `background-image:var(--sdmi${id},url("${abs.replace(/"/g, '%22')}"))${imp};`;
  }
  function askIcons() {
    imgAsk = 0;
    const urls = [...imgWanted];
    imgWanted.clear();
    if (!urls.length) return;
    // in small batches, so icons already known turn light at once and new ones follow
    for (let i = 0; i < urls.length; i += 60) askBatch(urls.slice(i, i + 60));
  }
  function askBatch(urls) {
    try {
      send({ type: 'sdm-imgs', urls }, (res) => {
        if (!res || !res.icons) return;
        let any = false;
        for (const [u, d] of Object.entries(res.icons)) {
          const id = imgIds.get(u);
          if (id !== undefined && !imgIcons.has(id)) { imgIcons.set(id, d); any = true; }
        }
        if (any) { try { iconSheet.replaceSync(iconVars()); } catch (e) { /* */ } ensureAdopted(document); }
      });
    } catch (e) { /* extension reloaded */ }
  }
  function iconVars() {
    let t = '';
    for (const [id, d] of imgIcons) t += `--sdmi${id}:url("${d}");`;
    return t ? `:root{${t}}` : '';
  }

  function declsFor(style) {
    let out = '';
    const doneShort = new Set();
    for (let i = 0; i < style.length; i++) {
      const prop = style[i];
      const imp = style.getPropertyPriority(prop) ? ' !important' : '';
      if (prop.startsWith('--')) {
        const v = style.getPropertyValue(prop);
        if (!v || v.length > 2000) continue;
        const info = {};
        const variants = VAR_TYPES.map((t) => [t, C.rewrite(v, t, info)]);
        if (!info.changed) continue;
        for (const [t, nv] of variants) out += `${C.varName(t, prop)}:${nv}${imp};`;
        continue;
      }
      const type = TYPE[prop];
      if (!type) continue;
      let v = style.getPropertyValue(prop);
      if (!v) {
        // value pending var() substitution inside a shorthand: override the shorthand
        const shorts = [].concat(SHORT[prop] || []);
        for (const sh of shorts) {
          if (doneShort.has(sh)) break;
          const sv = style.getPropertyValue(sh);
          if (sv && /var\(/i.test(sv)) {
            doneShort.add(sh);
            const info = {};
            const nv = C.rewrite(sv, SHORT_TYPE[sh], info);
            if (info.changed) out += `${sh}:${nv}${style.getPropertyPriority(sh) ? ' !important' : ''};`;
            break;
          }
        }
        continue;
      }
      if (prop === 'background-image' && !/gradient|var\(/i.test(v)) {
        out += iconDecl(v, imp);
        continue;
      }
      const info = {};
      const nv = C.rewrite(v, type, info, COLOR_LONGHAND.has(prop));
      if (info.changed) out += `${prop}:${nv}${imp};`;
    }
    return out;
  }

  function convertRules(rules, depth = 0) {
    let out = '';
    if (!rules || depth > 12) return out;
    for (const rule of rules) {
      try {
        if (rule instanceof CSSStyleRule) {
          const d = declsFor(rule.style);
          const inner = rule.cssRules && rule.cssRules.length ? convertRules(rule.cssRules, depth + 1) : '';
          if (d || inner) out += `${rule.selectorText}{${d}${inner}}`;
        } else if (rule instanceof CSSImportRule) {
          if (rule.styleSheet) {
            const inner = convertSheet(rule.styleSheet, rule.styleSheet.href || rule.href);
            const media = rule.media && rule.media.mediaText;
            const layer = rule.layerName;
            let wrapped = inner;
            if (inner && media && media !== 'all') wrapped = `@media ${media}{${wrapped}}`;
            if (inner && layer) wrapped = `@layer ${layer}{${wrapped}}`;
            out += wrapped;
          }
        } else if (rule instanceof CSSKeyframesRule) {
          let frames = '';
          let any = false;
          for (const kf of rule.cssRules) {
            const d = declsFor(kf.style);
            if (d) any = true;
            frames += `${kf.keyText}{${kf.style.cssText}${d}}`;
          }
          if (any) out += `@keyframes ${rule.name}{${frames}}`;
        } else if (rule.cssRules && (typeof CSSGroupingRule === 'undefined' || rule instanceof CSSGroupingRule || rule instanceof CSSConditionRule)) {
          // @media, @supports, @container, @layer, @scope, @starting-style ...
          const inner = convertRules(rule.cssRules, depth + 1);
          if (inner) out += `${prelude(rule)}{${inner}}`;
        }
      } catch (e) { /* skip a rule we can't read */ }
    }
    return out;
  }

  function convertSheet(sheet, href) {
    let rules = null;
    try { rules = sheet.cssRules; } catch (e) { rules = null; }
    if (rules) {
      const prev = curBase;
      curBase = href || document.baseURI;
      try { return convertRules(rules); } finally { curBase = prev; }
    }
    // cross-origin: fetch the text through the background worker and parse it ourselves
    if (href) {
      if (fetched.has(href)) return fetched.get(href);
      if (!fetching.has(href)) {
        fetching.add(href);
        send({ type: 'sdm-fetch', url: href }, (res) => {
          fetching.delete(href);
          let css = '';
          if (res && res.text) {
            try {
              const tmp = new CSSStyleSheet();
              tmp.replaceSync(res.text.replace(/@import[^;]+;/g, ''));
              const prev = curBase;
              curBase = href;
              try { css = convertRules(tmp.cssRules); } finally { curBase = prev; }
            } catch (e) { css = ''; }
          }
          fetched.set(href, css);
          scheduleScan();
        });
      }
    }
    return '';
  }

  // ------------------------------------------------------------------ sheets in the page
  function pageSheets(root) {
    const list = [];
    try { for (const s of root.styleSheets) list.push(s); } catch (e) { /* */ }
    try { for (const s of root.adoptedStyleSheets || []) if (!s.__sdm) list.push(s); } catch (e) { /* */ }
    return list;
  }
  function sig(sheet) {
    try { return sheet.disabled ? -1 : sheet.cssRules.length; } catch (e) { return -2; }
  }

  function base() {
    return (
      `:root{color-scheme:dark !important}` +
      `html{background-color:${BG};color:${FG}}` +
      `:where(a:link){color:${LINK}}:where(a:visited){color:${VISITED}}` +
      `:where(input,textarea,select,button):not([style*="background"]){color-scheme:dark}` +
      `::placeholder{color:${C.mapColor('#757575', 'fg')}}` +
      INLINE_RULES
    );
  }

  let lastText = '';
  function rebuild() {
    rebuildQueued = false;
    if (!enabled) return;
    let text = base();
    const live = new Set();
    for (const sheet of pageSheets(document)) {
      live.add(sheet);
      let css = sheetCss.get(sheet);
      const s = sig(sheet);
      if (css === undefined || sheetSig.get(sheet) !== s || (s === -2 && fetched.has(sheet.href) && css === '')) {
        css = s === -1 ? '' : convertSheet(sheet, sheet.href);
        sheetCss.set(sheet, css);
        sheetSig.set(sheet, s);
      }
      if (sheet.media && sheet.media.mediaText && sheet.media.mediaText !== 'all' && css) text += `@media ${sheet.media.mediaText}{${css}}`;
      else text += css;
    }
    for (const k of [...sheetCss.keys()]) if (!live.has(k)) sheetCss.delete(k);
    if (text !== lastText) {
      lastText = text;
      try { override.replaceSync(text); } catch (e) { /* invalid bits are dropped by the parser */ }
    }
    ensureAdopted(document);
    for (const [root, sheet] of shadowSheets) rebuildShadow(root, sheet);
  }
  function scheduleScan() {
    if (rebuildQueued || !enabled) return;
    if (document.hidden) { hiddenDirty = true; return; } // nobody sees it: catch up when shown
    rebuildQueued = true;
    (window.requestIdleCallback || setTimeout)(() => rebuild(), { timeout: 120 });
  }
  function ensureAdopted(root) {
    const sheet = root === document ? override : shadowSheets.get(root);
    if (!sheet) return;
    const cur = root.adoptedStyleSheets;
    if (root === document) {
      const n = cur.length;
      if (cur[n - 1] !== sheet || (imgIcons.size && cur[n - 2] !== iconSheet)) {
        root.adoptedStyleSheets = [...cur.filter((s) => s !== sheet && s !== iconSheet), ...(imgIcons.size ? [iconSheet] : []), sheet];
      }
      return;
    }
    if (cur[cur.length - 1] !== sheet) root.adoptedStyleSheets = [...cur.filter((s) => s !== sheet), sheet];
  }

  // ------------------------------------------------------------------ shadow DOM
  function rebuildShadow(root, sheet) {
    let text = INLINE_RULES;
    for (const s of pageSheets(root)) {
      const g = sig(s);
      let c = shadowCss.get(s);
      if (!c || c.sig !== g) { c = { sig: g, css: g === -1 ? '' : convertSheet(s, s.href) }; shadowCss.set(s, c); }
      text += c.css;
    }
    if (shadowText.get(root) !== text) {
      shadowText.set(root, text);
      try { sheet.replaceSync(text); } catch (e) { /* */ }
    }
    ensureAdopted(root);
  }
  function addShadow(host) {
    const root = host.shadowRoot;
    if (!root || shadowSheets.has(root)) return;
    const sheet = new CSSStyleSheet();
    sheet.__sdm = true;
    shadowSheets.set(root, sheet);
    rebuildShadow(root, sheet);
    walkInline(root);
    observer && observer.observe(root, OBS);
  }

  // ------------------------------------------------------------------ inline styles
  // style="..." and old colour attributes. The page's attribute is not rewritten; a dark
  // value is put in a custom property that one of our !important rules uses.
  const INLINE = [
    ['background-color', 'bg'], ['background-image', 'bg'], ['color', 'fg'],
    ['border-top-color', 'bd'], ['border-right-color', 'bd'], ['border-bottom-color', 'bd'], ['border-left-color', 'bd'],
    ['outline-color', 'bd'], ['box-shadow', 'sh'], ['text-shadow', 'sh'], ['fill', 'ic'], ['stroke', 'ic'],
    ['stop-color', 'bg'], ['-webkit-text-fill-color', 'fg'], ['caret-color', 'fg'], ['text-decoration-color', 'fg'],
    // shorthands, used only when they hold var() (their longhands then read as empty)
    ['background', 'bg', true], ['border', 'bd', true], ['border-color', 'bd', true], ['outline', 'bd', true],
  ];
  const INLINE_RULES = INLINE.map(([p], i) => `[data-sdm-i${i}]{${p}:var(--sdm-i${i}) !important}`).join('');
  const ATTR_MAP = { bgcolor: 0, text: 2, color: 2, fill: 10, stroke: 11, 'stop-color': 12 };
  const written = new WeakMap(); // element -> style attribute we last left there
  const touched = new Set(); // elements we changed (for clean-up)

  function processInline(el) {
    if (!(el instanceof Element)) return;
    const styleAttr = el.getAttribute('style');
    if (written.has(el) && written.get(el) === styleAttr && !el.hasAttribute('bgcolor')) return;
    const st = el.style;
    const want = new Map();
    if (st) {
      INLINE.forEach(([prop, type, varOnly], i) => {
        const v = st.getPropertyValue(prop);
        if (!v || (varOnly && !/var\(/i.test(v))) return;
        if (prop === 'background-image' && !/gradient|var\(/i.test(v)) return;
        const info = {};
        const nv = C.rewrite(v, type, info, COLOR_LONGHAND.has(prop));
        if (info.changed) want.set(i, [nv, st.getPropertyPriority(prop) === 'important', prop]);
      });
    }
    for (const [attr, idx] of Object.entries(ATTR_MAP)) {
      if (want.has(idx)) continue;
      const v = el.getAttribute(attr);
      if (!v || (attr === 'color' && el.tagName !== 'FONT') || (attr === 'text' && el.tagName !== 'BODY')) continue;
      if ((attr === 'fill' || attr === 'stroke') && !(el instanceof SVGElement)) continue;
      const nv = C.mapColor(v.trim(), INLINE[idx][1]);
      if (nv && nv !== v) want.set(idx, [nv, false, INLINE[idx][0]]);
    }
    // inline custom properties: their dark variants
    const varDecls = [];
    if (st) for (let i = 0; i < st.length; i++) {
      const p = st[i];
      if (!p.startsWith('--') || p.startsWith('--sdm-')) continue;
      const v = st.getPropertyValue(p);
      const info = {};
      const vs = VAR_TYPES.map((t) => [t, C.rewrite(v, t, info)]);
      if (info.changed) for (const [t, nv] of vs) varDecls.push([C.varName(t, p), nv]);
    }
    let changed = false;
    INLINE.forEach((_, i) => {
      const w = want.get(i);
      const attr = `data-sdm-i${i}`;
      if (w) {
        if (w[1]) { // inline !important beats our rule: has to be set directly
          if (!el.dataset.sdmOrig) el.dataset.sdmOrig = styleAttr || '';
          st.setProperty(w[2], w[0], 'important');
        } else {
          if (st.getPropertyValue(`--sdm-i${i}`) !== w[0]) st.setProperty(`--sdm-i${i}`, w[0]);
          if (!el.hasAttribute(attr)) el.setAttribute(attr, '');
        }
        changed = true;
      } else if (el.hasAttribute(attr)) {
        el.removeAttribute(attr);
        st.removeProperty(`--sdm-i${i}`);
      }
    });
    for (const [n, v] of varDecls) { if (st.getPropertyValue(n) !== v) st.setProperty(n, v); changed = true; }
    if (changed) touched.add(el);
    written.set(el, el.getAttribute('style'));
  }
  function walkInline(root) {
    const sel = '[style],[bgcolor],font[color],body[text],svg [fill],svg [stroke],[stop-color]';
    if (root.querySelectorAll) for (const el of root.querySelectorAll(sel)) processInline(el);
    if (root.nodeType === 1 && root.matches && root.matches(sel)) processInline(root);
    if (root.querySelectorAll) for (const el of root.querySelectorAll('[data-sdm-shadow]')) addShadow(el);
  }

  // ------------------------------------------------------------------ watching the page
  const OBS = { childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['style', 'bgcolor', 'color', 'text', 'fill', 'stroke', 'stop-color', 'media', 'disabled', 'rel', 'href', 'data-sdm-shadow'] };
  function onMutations(muts) {
    if (!enabled) return;
    let sheetsChanged = false;
    for (const m of muts) {
      if (m.type === 'childList') {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) { if (n.parentNode && n.parentNode.nodeName === 'STYLE') sheetsChanged = true; continue; }
          if (n.nodeName === 'STYLE' || (n.nodeName === 'LINK' && /stylesheet/i.test(n.rel))) {
            sheetsChanged = true;
            if (n.nodeName === 'LINK') n.addEventListener('load', scheduleScan, { once: true });
          } else if (n.querySelector && n.querySelector('style,link[rel~="stylesheet"]')) sheetsChanged = true;
          walkInline(n);
        }
        for (const n of m.removedNodes) if (n.nodeName === 'STYLE' || n.nodeName === 'LINK') sheetsChanged = true;
        if (m.target.nodeName === 'STYLE') sheetsChanged = true;
      } else if (m.type === 'characterData') {
        if (m.target.parentNode && m.target.parentNode.nodeName === 'STYLE') sheetsChanged = true;
      } else if (m.type === 'attributes') {
        const el = m.target;
        if (m.attributeName === 'data-sdm-shadow') addShadow(el);
        else if (el.nodeName === 'STYLE' || el.nodeName === 'LINK') sheetsChanged = true;
        else processInline(el);
      }
    }
    if (sheetsChanged) scheduleScan();
  }

  // CSS-in-JS (insertRule etc.) and attachShadow are reported by hook.js in the page
  document.addEventListener('__sdm-css', scheduleScan, true);

  // ------------------------------------------------------------------ already-dark sites
  function luminanceOf(el) {
    const c = C.parseColor(getComputedStyle(el).backgroundColor);
    return c && c.a > 0.5 ? C.rgbToOklch(c).L : null;
  }
  function siteIsDark() {
    const was = override.disabled;
    override.disabled = true;
    if (antiFlash) antiFlash.disabled = true;
    const r = document.documentElement;
    const hadOff = r.hasAttribute('data-sdm-off');
    r.setAttribute('data-sdm-off', '');
    let L = null;
    try {
      L = (document.body && luminanceOf(document.body)) ?? luminanceOf(document.documentElement);
      if (L === null) {
        // body/html transparent: look at the element covering the middle of the screen
        const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        let n = el;
        while (n && n !== document.documentElement && (L = luminanceOf(n)) === null) n = n.parentElement;
      }
    } catch (e) { L = null; }
    override.disabled = was;
    if (antiFlash) antiFlash.disabled = false;
    if (!hadOff) r.removeAttribute('data-sdm-off');
    return L !== null && L < 0.4;
  }

  // ------------------------------------------------------------------ start / stop
  function addAntiFlash() {
    if (antiFlash || !IS_TOP) return;
    antiFlash = new CSSStyleSheet();
    antiFlash.__sdm = true;
    antiFlash.replaceSync(`html,body{background-color:${BG} !important;color:${FG} !important}`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, antiFlash];
  }
  const mark = (name, on) => {
    const r = document.documentElement;
    if (r) on ? r.setAttribute(name, '') : r.removeAttribute(name);
  };
  function removeAntiFlash() {
    mark('data-sdm-ready', true);
    if (!antiFlash) return;
    const s = antiFlash;
    antiFlash = null;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== s);
  }

  let darkChecked = false;
  let forced = false;
  let nativeDark = false;
  function checkNativeDark() {
    if (darkChecked || !IS_TOP || forced) return;
    darkChecked = true;
    if (siteIsDark()) {
      nativeDark = true;
      send({ type: 'sdm-native-dark', host: HOST });
      disable();
    }
  }

  function start() {
    if (started) return;
    started = true;
    enabled = true;
    mark('data-sdm-off', false);
    addAntiFlash();
    override.disabled = false;
    rebuild();
    observer = new MutationObserver(onMutations);
    observer.observe(document, OBS);
    const ready = () => {
      if (!enabled) return;
      walkInline(document);
      rebuild();
      checkNativeDark();
      removeAntiFlash();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
    else ready();
    window.addEventListener('load', () => { if (enabled) { rebuild(); removeAntiFlash(); } }, { once: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && hiddenDirty) { hiddenDirty = false; scheduleScan(); }
    });
    // fallback for sheets changed in ways nothing reports
    pollTimer = setInterval(() => {
      if (!enabled || document.hidden) return;
      for (const s of pageSheets(document)) if (sheetSig.get(s) !== sig(s)) { scheduleScan(); break; }
    }, 1500);
  }

  function disable() {
    enabled = false;
    started = false;
    removeAntiFlash();
    mark('data-sdm-off', true);
    if (observer) { observer.disconnect(); observer = null; }
    clearInterval(pollTimer);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== override && s !== iconSheet);
    for (const [root, sheet] of shadowSheets) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
    shadowSheets.clear();
    for (const el of touched) {
      INLINE.forEach((_, i) => { el.removeAttribute(`data-sdm-i${i}`); el.style.removeProperty(`--sdm-i${i}`); });
      for (let i = el.style.length - 1; i >= 0; i--) if (el.style[i].startsWith('--sdm-')) el.style.removeProperty(el.style[i]);
      if (el.dataset.sdmOrig !== undefined) { el.setAttribute('style', el.dataset.sdmOrig); delete el.dataset.sdmOrig; }
    }
    touched.clear();
    sheetCss.clear();
    lastText = '';
  }

  window.__sdm = {
    build: BUILD,
    enable() { darkChecked = false; forced = true; start(); },
    disable,
  };

  // the background worker tells a running page when its site is switched on or off
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'sdm-set') {
      if (msg.on) { forced = !!msg.forced; darkChecked = !!msg.forced; nativeDark = false; start(); } else { nativeDark = false; disable(); }
      sendResponse({ ok: true });
    } else if (msg?.type === 'sdm-state' && IS_TOP) {
      sendResponse({ host: HOST, on: enabled && started, nativeDark });
    }
  });

  try {
    chrome.storage.local.get({ forced: [] }, (s) => { forced = (s.forced || []).includes(HOST); });
  } catch (e) { /* cut off */ }
  start();
})();
