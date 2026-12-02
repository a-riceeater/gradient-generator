/* Color math: sRGB <-> linear <-> OKLab <-> OKLCH, hex parsing and gamut mapping. */
(function (GS) {
  'use strict';

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linearToSrgb(c) {
    return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  function normalizeHex(input) {
    if (typeof input !== 'string') return null;
    let h = input.trim().replace(/^#/, '').toLowerCase();
    if (/^[0-9a-f]{3}$/.test(h)) h = h.split('').map((c) => c + c).join('');
    if (/^[0-9a-f]{8}$/.test(h)) h = h.slice(0, 6);
    return /^[0-9a-f]{6}$/.test(h) ? '#' + h : null;
  }

  function hexToRgb(hex) {
    const h = normalizeHex(hex) || '#000000';
    const n = parseInt(h.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function rgbToHex(rgb) {
    return '#' + rgb.map((c) => Math.round(clamp01(c) * 255).toString(16).padStart(2, '0')).join('');
  }

  function linearRgbToOklab(r, g, b) {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }

  function oklabToLinearRgb(L, a, b) {
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  }

  function rgbToOklab(rgb) {
    return linearRgbToOklab(srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2]));
  }

  function oklabToRgb(lab) {
    return oklabToLinearRgb(lab[0], lab[1], lab[2]).map(linearToSrgb);
  }

  function oklabToOklch(lab) {
    const C = Math.hypot(lab[1], lab[2]);
    let h = (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
    if (h < 0) h += 360;
    return [lab[0], C, h];
  }

  function oklchToOklab(lch) {
    const hr = (lch[2] * Math.PI) / 180;
    return [lch[0], lch[1] * Math.cos(hr), lch[1] * Math.sin(hr)];
  }

  function inGamut(lab, eps) {
    const e = eps == null ? 1e-4 : eps;
    const lin = oklabToLinearRgb(lab[0], lab[1], lab[2]);
    return lin.every((c) => c >= -e && c <= 1 + e);
  }

  /* Reduce chroma (keeping lightness and hue) until the color fits in sRGB. */
  function oklchToRgb(lch) {
    const L = clamp01(lch[0]);
    const h = ((lch[2] % 360) + 360) % 360;
    let C = Math.max(0, lch[1]);
    if (!inGamut(oklchToOklab([L, C, h]))) {
      let lo = 0;
      let hi = C;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(oklchToOklab([L, mid, h]))) lo = mid;
        else hi = mid;
      }
      C = lo;
    }
    return oklabToRgb(oklchToOklab([L, C, h])).map(clamp01);
  }

  const hexToOklch = (hex) => oklabToOklch(rgbToOklab(hexToRgb(hex)));
  const oklchToHex = (lch) => rgbToHex(oklchToRgb(lch));
  const hexToOklab = (hex) => rgbToOklab(hexToRgb(hex));
  const hexToLinear = (hex) => hexToRgb(hex).map(srgbToLinear);

  function hueDistance(a, b) {
    const d = Math.abs((((a - b) % 360) + 360) % 360);
    return d > 180 ? 360 - d : d;
  }

  function deltaE(hexA, hexB) {
    const a = hexToOklab(hexA);
    const b = hexToOklab(hexB);
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  /* Pull every hex-looking token out of free text ("#ff0066, 00ccff ..."). */
  function parseHexList(text) {
    const out = [];
    const re = /#?\b([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
    let m;
    while ((m = re.exec(text || ''))) {
      const h = normalizeHex(m[1]);
      if (h) out.push(h);
    }
    return out;
  }

  GS.color = {
    clamp01, srgbToLinear, linearToSrgb, normalizeHex, hexToRgb, rgbToHex,
    linearRgbToOklab, oklabToLinearRgb, rgbToOklab, oklabToRgb, oklabToOklch, oklchToOklab,
    inGamut, oklchToRgb, hexToOklch, oklchToHex, hexToOklab, hexToLinear, hueDistance,
    deltaE, parseHexList,
  };
})(window.GS = window.GS || {});
