// Utilitare de culoare: parsare, HSL, luminanță și contrast WCAG.

export function isHex(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value.trim());
}

export function toHex6(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (/^#[\da-f]{6}$/.test(raw)) return raw;
  if (/^#[\da-f]{3}$/.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  return null;
}

export function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Number(n) || 0));
  return `#${[r, g, b].map((n) => clamp(n).toString(16).padStart(2, '0')).join('')}`;
}

export function hexToRgb(hex) {
  const h = toHex6(hex);
  if (!h) return null;
  return {
    r: Number.parseInt(h.slice(1, 3), 16),
    g: Number.parseInt(h.slice(3, 5), 16),
    b: Number.parseInt(h.slice(5, 7), 16),
  };
}

export function hexToHsl(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const channel = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function readableOn(background, light = '#ffffff', dark = '#111111') {
  return contrastRatio(background, light) >= contrastRatio(background, dark) ? light : dark;
}

// Distanța de nuanță (0–180). Culorile aproape gri sunt tratate ca nepotrivite față de culorile saturate.
export function hueDistance(a, b) {
  const ha = hexToHsl(a);
  const hb = hexToHsl(b);
  if (!ha || !hb) return 180;
  if (ha.s < 0.2 || hb.s < 0.2) return ha.s < 0.2 && hb.s < 0.2 ? 0 : 180;
  const diff = Math.abs(ha.h - hb.h) % 360;
  return diff > 180 ? 360 - diff : diff;
}

// Extrage culorile de brand (saturate, nici aproape albe, nici aproape negre), ordonate după frecvență.
export function extractBrandPalette(texts, max = 5) {
  const counts = new Map();
  const add = (hex, weight = 1) => {
    const h = toHex6(hex);
    if (!h) return;
    const hsl = hexToHsl(h);
    if (!hsl || hsl.s < 0.3 || hsl.l < 0.12 || hsl.l > 0.92) return;
    counts.set(h, (counts.get(h) || 0) + weight);
  };
  for (const raw of texts) {
    const source = String(raw || '');
    for (const m of source.matchAll(/#([\da-f]{6}|[\da-f]{3})\b/gi)) add(`#${m[1]}`);
    for (const m of source.matchAll(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/gi)) {
      add(rgbToHex(m[1], m[2], m[3]));
    }
  }
  // Grupăm nuanțele foarte apropiate ca să nu returnăm 5 variante ale aceluiași roșu.
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
  const palette = [];
  for (const hex of ranked) {
    if (palette.every((existing) => hueDistance(existing, hex) > 18)) palette.push(hex);
    if (palette.length >= max) break;
  }
  return palette;
}
