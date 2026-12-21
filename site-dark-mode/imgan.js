// Site Dark Mode — icon image analysis (used by the background worker).
// Many sites draw their small UI icons as dark-grey PNG/GIF pictures (Gmail's toolbar,
// checkboxes and arrows, for example). On a dark page those vanish, so each background
// picture is looked at once: if it's a mostly see-through image made of dark grey shapes
// (an icon, not a photo or logo), a light-grey copy is made. Colourful parts are kept.
(() => {
  'use strict';
  // pixels: Uint8ClampedArray RGBA. Returns true if the image was changed (in place).
  function lightenIcon(px) {
    let visible = 0, clear = 0, neutralDark = 0;
    const n = px.length / 4;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      if (a < 24) { clear++; continue; }
      visible++;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      if (lum < 0.55 && chroma < 0.22) neutralDark++;
    }
    if (!visible || n < 16) return false;
    // an icon: a good part of it is see-through, and what's drawn is mostly dark grey
    if (clear / n < 0.2 || neutralDark / visible < 0.6) return false;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 8) continue;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      if (lum >= 0.55 || chroma >= 0.22) continue;
      const v = Math.round(255 * (0.92 - lum * 0.5)); // black -> #ebebeb, #444 -> #c6c6c6
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    return true;
  }
  globalThis.__sdmLightenIcon = lightenIcon;
})();
