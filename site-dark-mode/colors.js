// Site Dark Mode — colour parsing and dark-theme mapping.
// Works in OKLCH (perceptual lightness), so hues stay true and contrast is predictable.
// Four mappings:
//   bg  backgrounds   light -> dark, hue kept, chroma softened
//   fg  text          dark -> light, hue kept
//   bd  borders       towards a quiet mid-dark
//   ic  icon fills    greys/blacks become light; real colours are left alone
(() => {
  'use strict';
  if (globalThis.__sdmColors) return;

  // ------------------------------------------------------------------ parsing
  const NAMED = {
    aliceblue: 'f0f8ff', antiquewhite: 'faebd7', aqua: '00ffff', aquamarine: '7fffd4', azure: 'f0ffff',
    beige: 'f5f5dc', bisque: 'ffe4c4', black: '000000', blanchedalmond: 'ffebcd', blue: '0000ff',
    blueviolet: '8a2be2', brown: 'a52a2a', burlywood: 'deb887', cadetblue: '5f9ea0', chartreuse: '7fff00',
    chocolate: 'd2691e', coral: 'ff7f50', cornflowerblue: '6495ed', cornsilk: 'fff8dc', crimson: 'dc143c',
    cyan: '00ffff', darkblue: '00008b', darkcyan: '008b8b', darkgoldenrod: 'b8860b', darkgray: 'a9a9a9',
    darkgreen: '006400', darkgrey: 'a9a9a9', darkkhaki: 'bdb76b', darkmagenta: '8b008b', darkolivegreen: '556b2f',
    darkorange: 'ff8c00', darkorchid: '9932cc', darkred: '8b0000', darksalmon: 'e9967a', darkseagreen: '8fbc8f',
    darkslateblue: '483d8b', darkslategray: '2f4f4f', darkslategrey: '2f4f4f', darkturquoise: '00ced1',
    darkviolet: '9400d3', deeppink: 'ff1493', deepskyblue: '00bfff', dimgray: '696969', dimgrey: '696969',
    dodgerblue: '1e90ff', firebrick: 'b22222', floralwhite: 'fffaf0', forestgreen: '228b22', fuchsia: 'ff00ff',
    gainsboro: 'dcdcdc', ghostwhite: 'f8f8ff', gold: 'ffd700', goldenrod: 'daa520', gray: '808080', green: '008000',
    greenyellow: 'adff2f', grey: '808080', honeydew: 'f0fff0', hotpink: 'ff69b4', indianred: 'cd5c5c', indigo: '4b0082',
    ivory: 'fffff0', khaki: 'f0e68c', lavender: 'e6e6fa', lavenderblush: 'fff0f5', lawngreen: '7cfc00',
    lemonchiffon: 'fffacd', lightblue: 'add8e6', lightcoral: 'f08080', lightcyan: 'e0ffff',
    lightgoldenrodyellow: 'fafad2', lightgray: 'd3d3d3', lightgreen: '90ee90', lightgrey: 'd3d3d3',
    lightpink: 'ffb6c1', lightsalmon: 'ffa07a', lightseagreen: '20b2aa', lightskyblue: '87cefa',
    lightslategray: '778899', lightslategrey: '778899', lightsteelblue: 'b0c4de', lightyellow: 'ffffe0',
    lime: '00ff00', limegreen: '32cd32', linen: 'faf0e6', magenta: 'ff00ff', maroon: '800000',
    mediumaquamarine: '66cdaa', mediumblue: '0000cd', mediumorchid: 'ba55d3', mediumpurple: '9370db',
    mediumseagreen: '3cb371', mediumslateblue: '7b68ee', mediumspringgreen: '00fa9a', mediumturquoise: '48d1cc',
    mediumvioletred: 'c71585', midnightblue: '191970', mintcream: 'f5fffa', mistyrose: 'ffe4e1', moccasin: 'ffe4b5',
    navajowhite: 'ffdead', navy: '000080', oldlace: 'fdf5e6', olive: '808000', olivedrab: '6b8e23', orange: 'ffa500',
    orangered: 'ff4500', orchid: 'da70d6', palegoldenrod: 'eee8aa', palegreen: '98fb98', paleturquoise: 'afeeee',
    palevioletred: 'db7093', papayawhip: 'ffefd5', peachpuff: 'ffdab9', peru: 'cd853f', pink: 'ffc0cb',
    plum: 'dda0dd', powderblue: 'b0e0e6', purple: '800080', rebeccapurple: '663399', red: 'ff0000',
    rosybrown: 'bc8f8f', royalblue: '4169e1', saddlebrown: '8b4513', salmon: 'fa8072', sandybrown: 'f4a460',
    seagreen: '2e8b57', seashell: 'fff5ee', sienna: 'a0522d', silver: 'c0c0c0', skyblue: '87ceeb',
    slateblue: '6a5acd', slategray: '708090', slategrey: '708090', snow: 'fffafa', springgreen: '00ff7f',
    steelblue: '4682b4', tan: 'd2b48c', teal: '008080', thistle: 'd8bfd8', tomato: 'ff6347', turquoise: '40e0d0',
    violet: 'ee82ee', wheat: 'f5deb3', white: 'ffffff', whitesmoke: 'f5f5f5', yellow: 'ffff00', yellowgreen: '9acd32',
  };
  const COLOR_FUNCS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix']);

  function hexToRgb(h) {
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = parseInt(h, 16);
    if (Number.isNaN(n)) return null;
    return h.length === 6
      ? { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 }
      : { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: parseInt(h.slice(6, 8), 16) / 255 };
  }
  function num(s, scale) {
    s = s.trim();
    if (s === 'none') return 0;
    if (s.endsWith('%')) return (parseFloat(s) / 100) * scale;
    return parseFloat(s);
  }
  function hslToRgb(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
  }
  function hue(s) {
    s = s.trim();
    let v = parseFloat(s);
    if (s.endsWith('turn')) v *= 360;
    else if (s.endsWith('rad')) v = (v * 180) / Math.PI;
    else if (s.endsWith('grad')) v *= 0.9;
    return ((v % 360) + 360) % 360;
  }

  let probe = null;
  const parseCache = new Map();
  function parseColor(str) {
    const key = str.trim().toLowerCase();
    if (parseCache.has(key)) return parseCache.get(key);
    let c = null;
    try {
      if (key[0] === '#') c = hexToRgb(key.slice(1));
      else if (NAMED[key]) c = hexToRgb(NAMED[key]);
      else if (key === 'transparent') c = { r: 0, g: 0, b: 0, a: 0 };
      else {
        const m = /^(rgba?|hsla?)\(\s*([^)]*)\)$/.exec(key);
        if (m) {
          const parts = m[2].replace(/\//g, ' / ').split(/[\s,]+/).filter(Boolean);
          const slash = parts.indexOf('/');
          let alpha = 1;
          let vals = parts;
          if (slash >= 0) { alpha = num(parts[slash + 1], 1); vals = parts.slice(0, slash); }
          else if (parts.length === 4) { alpha = num(parts[3], 1); vals = parts.slice(0, 3); }
          if (vals.length === 3 && !vals.some((v) => v.startsWith('var'))) {
            if (m[1].startsWith('rgb')) c = { r: num(vals[0], 255), g: num(vals[1], 255), b: num(vals[2], 255), a: alpha };
            else c = { ...hslToRgb(hue(vals[0]), parseFloat(vals[1]), parseFloat(vals[2])), a: alpha };
          }
        } else if (!key.includes('var(') && !key.includes('currentcolor')) {
          // anything else the browser understands (lab, oklch, color(), color-mix...)
          probe = probe || new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
          probe.clearRect(0, 0, 1, 1);
          probe.fillStyle = '#010203';
          probe.fillStyle = key;
          if (probe.fillStyle !== '#010203' || key === '#010203') {
            probe.fillRect(0, 0, 1, 1);
            const d = probe.getImageData(0, 0, 1, 1).data;
            c = d[3] ? { r: (d[0] * 255) / d[3], g: (d[1] * 255) / d[3], b: (d[2] * 255) / d[3], a: d[3] / 255 } : { r: 0, g: 0, b: 0, a: 0 };
          }
        }
      }
    } catch (e) { c = null; }
    if (c && [c.r, c.g, c.b, c.a].some((v) => !Number.isFinite(v))) c = null;
    if (parseCache.size > 20000) parseCache.clear();
    parseCache.set(key, c);
    return c;
  }

  // ------------------------------------------------------------------ OKLab
  const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  function rgbToOklch({ r, g, b }) {
    const R = toLin(r), G = toLin(g), B = toLin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { L, C: Math.hypot(A, Bb), h: Math.atan2(Bb, A) };
  }
  function oklchToLinRgb(L, C, h) {
    const A = C * Math.cos(h), B = C * Math.sin(h);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  }
  const inGamut = (v) => v.every((x) => x >= -0.0005 && x <= 1.0005);
  function oklchToRgb(L, C, h) {
    let v = oklchToLinRgb(L, C, h);
    if (!inGamut(v)) {
      let lo = 0, hi = C;
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(oklchToLinRgb(L, mid, h))) lo = mid; else hi = mid;
      }
      v = oklchToLinRgb(L, lo, h);
    }
    return v.map((x) => Math.round(Math.min(1, Math.max(0, toGam(Math.max(0, x)))) * 255));
  }

  // ------------------------------------------------------------------ theme
  // Base colours of the dark theme.
  const BG_L = 0.215; // page background  (~#1a1c1e)
  const FG_L = 0.925; // body text        (~#e6e6e6)
  const TINT = { C: 0.006, h: (250 * Math.PI) / 180 }; // faint cool tint for greys

  const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));

  function mapLch(type, L, C, h) {
    const grey = C < 0.012;
    let nL, nC = C;
    if (type === 'bg') {
      // light -> dark (white becomes the page background), dark stays dark
      // near-white surfaces keep their differences (white vs pale grey: unread vs read
      // mail, selected rows), then the rest of the light range is compressed as before
      const t = 1 - L;
      nL = L >= 0.5 ? BG_L + Math.min(t, 0.06) * 1.5 + Math.max(0, t - 0.06) * ((0.40 - BG_L - 0.09) / 0.44)
        : lerp(0.16, 0.40, L / 0.5);
      nC = Math.min(C, C * 0.85 + 0.005);
      // very light tints keep a visible hue on dark
      if (L > 0.88 && C > 0.012) nC = Math.max(nC, 0.02);
    } else if (type === 'fg') {
      // dark -> light (black text becomes the body text colour), light stays light
      nL = L <= 0.62 ? lerp(FG_L, 0.74, L / 0.62) : Math.max(L, 0.74);
      if (C > 0.04) nL = Math.min(nL, 0.84); // coloured text: keep it a colour, not near-white
    } else if (type === 'bd') {
      nL = L >= 0.5 ? lerp(0.30, 0.46, (1 - L) / 0.5) : lerp(0.36, 0.46, L / 0.5);
      nC = C * 0.8;
    } else { // 'ic'
      if (!grey && C > 0.035) return null; // a real colour: leave as it is
      nL = L <= 0.62 ? lerp(FG_L - 0.03, 0.72, L / 0.62) : Math.max(L, 0.72);
    }
    if (grey) { nC = TINT.C; h = TINT.h; }
    return oklchToRgb(nL, nC, h);
  }

  const outCache = new Map();
  function mapColor(str, type) {
    const k = type + '|' + str;
    const hit = outCache.get(k);
    if (hit !== undefined) return hit;
    const c = parseColor(str);
    let out = null;
    if (c) {
      if (c.a === 0) out = str;
      else {
        const { L, C, h } = rgbToOklch(c);
        let rgb;
        if (type === 'sh') {
          // shadows: dark shadows already work on a dark page; light ones (emboss) go dark
          rgb = L > 0.6 ? oklchToRgb(0.12, Math.min(C, 0.02), h) : null;
        } else if (c.a <= 0.15 && L < 0.5 && type === 'bg') {
          // faint dark tints mark states on light surfaces (read mail, hover, selection):
          // on a dark surface the same faint tint has to be light to show
          rgb = oklchToRgb(Math.min(0.97, 1 - L), C, h);
        } else if (c.a < 0.65 && type === 'bg') {
          // see-through backgrounds: dark ones (badges and play buttons over thumbnails,
          // shadows, dimming layers) stay exactly as they are; light ones turn dark
          rgb = L < 0.5 ? null : oklchToRgb(Math.max(0.12, 1 - L), C, h);
        } else if (c.a < 0.65 && type === 'bd') {
          // see-through dividers: a black hairline becomes a white hairline
          rgb = oklchToRgb(Math.min(0.97, Math.max(0.12, 1 - L)), C, h);
        } else rgb = mapLch(type, L, C, h);
        if (!rgb) out = str;
        else {
          let a = c.a;
          // frosted light panels over a photo (Gmail themes): a dark panel needs to be more
          // solid than a white one to stay readable, so most of the see-through is taken out
          if (type === 'bg' && a >= 0.65 && a < 1 && L >= 0.6) a = 1 - (1 - a) * 0.4;
          a = Math.round(a * 1000) / 1000;
          out = a >= 1
            ? '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
            : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
        }
      }
    }
    if (outCache.size > 20000) outCache.clear();
    outCache.set(k, out);
    return out;
  }

  // ------------------------------------------------------------------ runtime-resolved colours
  // Colours built from variables (hsl(var(--h) var(--s) var(--l)), rgb(var(--rgb) / .5),
  // var(--brand)) can't be read from the stylesheet. The same dark mapping is written as a
  // CSS relative colour, so the browser applies it to whatever the variables resolve to.
  const f4 = (x) => +x.toFixed(4);
  const REL = {
    bg: () => {
      // same curve as mapLch: steeper for near-white, then the compressed light range
      const s = (0.40 - BG_L - 0.09) / 0.44;
      const n = `min(${f4(0.16)} + ${f4(0.48)} * l, ${f4(BG_L + 1.5)} - 1.5 * l, ${f4(BG_L + 0.09 + 0.94 * s)} - ${f4(s)} * l)`;
      const w = 'clamp(0, (0.65 - alpha) * 20, 1)'; // see-through: dark stays, light turns dark
      const f = 'clamp(0, (0.16 - alpha) * 100, 1)'; // faint tints: dark ones turn light
      const see = `(min(l, max(0.12, 1 - l)) * (1 - ${f}) + min(0.97, 1 - l) * ${f})`;
      return [`calc(${n} * (1 - ${w}) + ${see} * ${w})`, `calc(min(c, c * 0.85 + 0.005) * (1 - ${w}) + c * ${w})`];
    },
    fg: () => [`max(${f4(FG_L)} - 0.2984 * l, l, 0.74)`, 'c'],
    bd: () => {
      const n = 'min(0.36 + 0.2 * l, 0.62 - 0.32 * l)';
      const w = 'clamp(0, (0.65 - alpha) * 20, 1)';
      return [`calc(${n} * (1 - ${w}) + clamp(0.12, 1 - l, 0.97) * ${w})`, 'c * 0.8'];
    },
    ic: () => {
      const w = 'clamp(0, (0.04 - c) * 50, 1)'; // only greys/blacks
      return [`calc(l + (max(${f4(FG_L - 0.03)} - 0.2984 * l, l, 0.72) - l) * ${w})`, 'c'];
    },
  };
  function relExpr(expr, type) {
    if (type === 'sh' || !REL[type]) return expr;
    const [L, Cc] = REL[type]();
    return `oklch(from ${expr} calc(${L}) calc(${Cc}) h / alpha)`;
  }

  // SVG pictures embedded in CSS (data: URLs: arrows, checkmarks, close buttons):
  // greys/blacks inside them turn light like icons.
  function rewriteSvgUrl(inner) {
    const m = /^\s*(['"]?)data:image\/svg\+xml(;base64)?,(.*?)\1\s*$/is.exec(inner);
    if (!m) return null;
    let svg;
    try { svg = m[2] ? atob(m[3]) : decodeURIComponent(m[3]); } catch (e) { return null; }
    let changed = false;
    const out = svg.replace(/((?:fill|stroke|stop-color|color)\s*[=:]\s*['"]?)(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|[a-zA-Z]+)/g, (all, pre, col) => {
      if (/^(none|currentcolor|inherit|transparent|url)$/i.test(col)) return all;
      const nv = mapColor(col, 'ic');
      if (!nv || nv === col) return all;
      changed = true;
      return pre + nv;
    });
    if (!changed) return null;
    const q = m[1] || '"';
    return m[2]
      ? `${q}data:image/svg+xml;base64,${btoa(out)}${q}`
      : `${q}data:image/svg+xml,${encodeURIComponent(out).replace(/'/g, '%27')}${q}`;
  }

  // ------------------------------------------------------------------ value rewriting
  // Replaces every colour inside a CSS value (gradients, shadows, shorthands) and
  // redirects var(--x) to its dark variant var(--sdm-<type>-x, var(--x)).
  const isIdentChar = (ch) => /[a-zA-Z0-9_\-]/.test(ch);
  function closeParen(s, i) { // s[i] === '('
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      const ch = s[j];
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (!depth) return j; }
      else if (ch === '"' || ch === "'") { const e = s.indexOf(ch, j + 1); if (e < 0) return -1; j = e; }
    }
    return -1;
  }
  const varName = (t, name) => `--sdm-${t}-${name.slice(2)}`;

  function rewrite(value, type, info, longhand) {
    // a colour property whose whole value is one var(): resolve it at runtime
    if (longhand && /^\s*var\(/i.test(value)) {
      const t = value.trim();
      if (closeParen(t, t.indexOf('(')) === t.length - 1) {
        if (info) { info.changed = true; info.vars = true; }
        return relExpr(t, type);
      }
    }
    let out = '';
    let i = 0;
    const n = value.length;
    while (i < n) {
      const ch = value[i];
      if (ch === '"' || ch === "'") {
        const e = value.indexOf(ch, i + 1);
        const end = e < 0 ? n : e + 1;
        out += value.slice(i, end); i = end; continue;
      }
      if (ch === '#') {
        let j = i + 1;
        while (j < n && /[0-9a-fA-F]/.test(value[j])) j++;
        const tok = value.slice(i, j);
        const m = j - i - 1 >= 3 && !isIdentChar(value[j] || ' ') ? mapColor(tok, type) : null;
        if (m) { out += m; if (info) info.changed = true; } else out += tok;
        i = j; continue;
      }
      if (/[a-zA-Z\-_]/.test(ch) && (i === 0 || !isIdentChar(value[i - 1]))) {
        let j = i;
        while (j < n && isIdentChar(value[j])) j++;
        const word = value.slice(i, j);
        const lw = word.toLowerCase();
        if (value[j] === '(') {
          const e = closeParen(value, j);
          if (e < 0) { out += value.slice(i); break; }
          const inner = value.slice(j + 1, e);
          if (lw === 'url') {
            const svg = type !== 'sh' ? rewriteSvgUrl(inner) : null;
            if (svg) { out += `url(${svg})`; if (info) info.changed = true; } else out += value.slice(i, e + 1);
          } else if (lw === 'image-set' || lw === 'attr' || lw === 'env' || lw === 'counter' || lw === 'counters') {
            out += value.slice(i, e + 1);
          } else if (lw === 'var') {
            const comma = inner.indexOf(',');
            const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
            const fb = comma < 0 ? null : inner.slice(comma + 1);
            const fbOut = fb === null ? '' : ',' + rewrite(fb, type, info);
            out += `var(${varName(type, name)}, var(${name}${fbOut}))`;
            if (info) { info.changed = true; info.vars = true; }
          } else if (COLOR_FUNCS.has(lw) && !/var\(/i.test(inner)) {
            const m = mapColor(value.slice(i, e + 1), type);
            if (m) { out += m; if (info) info.changed = true; } else out += value.slice(i, e + 1);
          } else if (COLOR_FUNCS.has(lw) && !/^\s*from\b/i.test(inner)) {
            // colour assembled from variables: map it at runtime
            out += relExpr(value.slice(i, e + 1), type);
            if (info) { info.changed = true; info.vars = true; }
          } else {
            out += word + '(' + rewrite(inner, type, info) + ')';
          }
          i = e + 1; continue;
        }
        if (NAMED[lw] || lw === 'transparent') {
          const m = lw === 'transparent' ? null : mapColor(lw, type);
          if (m) { out += m; if (info) info.changed = true; } else out += word;
        } else out += word;
        i = j; continue;
      }
      out += ch; i++;
    }
    return out;
  }

  globalThis.__sdmColors = { parseColor, mapColor, rewrite, relExpr, varName, rgbToOklch, BG_L, FG_L };
})();
