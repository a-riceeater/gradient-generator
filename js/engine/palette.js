/* Palette generation in OKLCH using color harmony rules and aesthetic moods. */
(function (GS) {
  'use strict';
  const C = GS.color;

  const STYLES = {
    analogous: { label: 'Analogous', anchors: [0, 28, -28, 52, -52, 14, -14] },
    complementary: { label: 'Complementary', anchors: [0, 180, 18, 198, -18, 162] },
    split: { label: 'Split-complementary', anchors: [0, 150, 210, 20, 170, 230] },
    triadic: { label: 'Triadic', anchors: [0, 120, 240, 20, 140, 260] },
    tetradic: { label: 'Tetradic', anchors: [0, 90, 180, 270, 20, 200] },
    monochromatic: { label: 'Monochromatic', anchors: [0, 6, -6, 12, -12] },
  };

  /* L/C ranges per mood, optional preferred hue windows for the base hue. */
  const MOODS = {
    vibrant: { label: 'Vibrant', L: [0.6, 0.84], C: [0.16, 0.27] },
    retro: { label: 'Retro', L: [0.55, 0.86], C: [0.08, 0.16], hues: [[25, 95], [175, 215], [340, 375]] },
    pastel: { label: 'Pastel', L: [0.84, 0.94], C: [0.05, 0.11] },
    muted: { label: 'Muted', L: [0.46, 0.74], C: [0.03, 0.08] },
    warm: { label: 'Warm', L: [0.58, 0.86], C: [0.13, 0.23], hues: [[-30, 95]], fit: true },
    cool: { label: 'Cool', L: [0.48, 0.86], C: [0.1, 0.2], hues: [[150, 300]], fit: true },
    dark: { label: 'Dark', L: [0.22, 0.46], C: [0.06, 0.16] },
    neon: { label: 'Neon', L: [0.72, 0.9], C: [0.22, 0.34] },
  };

  const briShift = (b) => (b || 0) * 0.25;

  /* Apply the global saturation (chroma multiplier) and brightness (L offset). */
  function adjustLch(lch, sat, bri) {
    return [C.clamp01(lch[0] + briShift(bri)), Math.max(0, lch[1] * (sat == null ? 1 : sat)), lch[2]];
  }

  function unadjustLch(lch, sat, bri) {
    const s = sat == null || sat <= 0.001 ? 1 : sat;
    return [lch[0] - briShift(bri), lch[1] / s, lch[2]];
  }

  function adjustHex(hex, fromSat, fromBri, toSat, toBri) {
    const raw = unadjustLch(C.hexToOklch(hex), fromSat, fromBri);
    return C.oklchToHex(adjustLch(raw, toSat, toBri));
  }

  function pickBaseHue(r, mood) {
    if (mood.hues) {
      const win = r.pick(mood.hues);
      return r.range(win[0], win[1]);
    }
    return r.range(0, 360);
  }

  /* Greedy nearest-neighbour ordering so neighbouring stops blend gracefully. */
  function orderForGradient(hexes, r) {
    if (hexes.length < 3) return hexes.slice();
    const labs = hexes.map(C.hexToOklab);
    const left = hexes.map((_, i) => i);
    const start = r ? r.int(0, left.length - 1) : 0;
    const order = [left.splice(start, 1)[0]];
    while (left.length) {
      const last = labs[order[order.length - 1]];
      let bi = 0;
      let bd = Infinity;
      left.forEach((idx, i) => {
        const l = labs[idx];
        const d = Math.hypot(l[0] - last[0], l[1] - last[1], l[2] - last[2]);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      order.push(left.splice(bi, 1)[0]);
    }
    return order.map((i) => hexes[i]);
  }

  /*
   * Generate `count` colors. opts: { style, mood, saturation, brightness, seed, baseHue,
   * lRange, cRange } (lRange/cRange override the mood, used by image harmonization).
   */
  function generate(opts) {
    const r = GS.random.rng(opts.seed || GS.random.newSeed());
    const count = Math.max(1, opts.count || 4);
    let styleKey = opts.style || 'analogous';
    if (styleKey === 'auto' || !STYLES[styleKey]) styleKey = r.pick(Object.keys(STYLES));
    const style = STYLES[styleKey];
    const mood = MOODS[opts.mood] || MOODS.vibrant;
    const Lr = opts.lRange || mood.L;
    const Cr = opts.cRange || mood.C;
    const base = opts.baseHue != null ? opts.baseHue : pickBaseHue(r, mood);

    let anchors = style.anchors.slice();
    if (mood.fit && mood.hues && opts.baseHue == null) {
      /* Keep warm/cool palettes inside their hue window by compressing the harmony. */
      const win = mood.hues[0];
      const width = win[1] - win[0];
      anchors = anchors.map((a) => {
        const signed = a > 180 ? a - 360 : a;
        return (signed * width) / 360;
      });
    }

    /* Evenly spread lightness values, shuffled, so every palette has contrast. */
    const mono = styleKey === 'monochromatic';
    const lLo = mono ? Math.max(0.15, Lr[0] - 0.15) : Lr[0];
    const lHi = mono ? Math.min(0.97, Lr[1] + 0.08) : Lr[1];
    const Ls = [];
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      Ls.push(lLo + (lHi - lLo) * (0.1 + 0.8 * t) + r.range(-0.03, 0.03));
    }
    const lOrder = r.shuffle(Ls);

    const out = [];
    for (let i = 0; i < count; i++) {
      const anchor = anchors[i % anchors.length];
      const hue = base + anchor + r.range(-7, 7);
      const chroma = mono ? r.range(Cr[0] * 0.6, Cr[1]) : r.range(Cr[0], Cr[1]);
      const lch = adjustLch([lOrder[i], chroma, ((hue % 360) + 360) % 360], opts.saturation, opts.brightness);
      out.push(C.oklchToHex(lch));
    }
    return { colors: orderForGradient(out, r), style: styleKey, baseHue: base };
  }

  /* Chroma-weighted circular mean hue of a set of colors. */
  function meanHue(hexes) {
    let x = 0;
    let y = 0;
    hexes.forEach((h) => {
      const lab = C.hexToOklab(h);
      x += lab[1];
      y += lab[2];
    });
    let deg = (Math.atan2(y, x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    return deg;
  }

  /*
   * Pick an accent (splatter) color that stands out against the palette, like cyan
   * spray over pink/orange or yellow over green/blue. bgHex is the color under the spray.
   */
  function accentFor(paletteHexes, seed, bgHex) {
    const r = GS.random.rng(seed || 1);
    const base = meanHue(paletteHexes.length ? paletteHexes : ['#808080']);
    const bgL = C.hexToOklch(bgHex || paletteHexes[0] || '#808080')[0];
    const offsets = [180, 150, 210, 120, 240, 100, 260];
    const cands = offsets.map((off) => {
      const L = bgL > 0.88 ? r.range(0.42, 0.6) : r.range(0.8, 0.92);
      const hex = C.oklchToHex([L, r.range(0.15, 0.22), (base + off + r.range(-10, 10)) % 360]);
      const score = Math.min.apply(null, paletteHexes.map((p) => C.deltaE(p, hex)).concat([1]));
      return { hex, score: score + r.range(0, 0.04) };
    });
    cands.sort((a, b) => b.score - a.score);
    return cands[r.int(0, 1)].hex;
  }

  GS.palette = { STYLES, MOODS, generate, adjustLch, unadjustLch, adjustHex, orderForGradient, meanHue, accentFor };
})(window.GS = window.GS || {});
