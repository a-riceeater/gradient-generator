/* Randomization (palette vs composition) and built-in composition presets. */
(function (GS) {
  'use strict';
  const S = GS.state;
  const P = GS.palette;
  const C = GS.color;

  /* Pleasing anchor spots (thirds, golden-ish offsets) for splatter placement. */
  const ANCHORS = [[0.33, 0.36], [0.67, 0.36], [0.33, 0.66], [0.67, 0.66], [0.22, 0.5], [0.78, 0.5], [0.5, 0.3], [0.5, 0.72]];

  function placeSplatter(r, taken) {
    let best = null;
    let bestD = -1;
    for (let i = 0; i < 10; i++) {
      const a = r.pick(ANCHORS);
      const p = { x: a[0] + r.range(-0.1, 0.1), y: a[1] + r.range(-0.1, 0.1) };
      let d = 1;
      taken.forEach((t) => (d = Math.min(d, Math.hypot(p.x - t.x, p.y - t.y))));
      d += r.range(0, 0.05);
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /* Reshuffle the arrangement but keep every color. */
  function randomizeComposition(comp, seed, opts) {
    const o = opts || {};
    const r = GS.random.rng(seed || GS.random.newSeed());
    const g = comp.gradient;
    g.angle = Math.round(r.range(-180, 180));
    g.cx = r.range(0.35, 0.65);
    g.cy = r.range(0.35, 0.65);
    g.warpSeed = r.seed();
    if (g.type === 'radial') {
      g.cx = r.range(0.15, 0.85);
      g.cy = r.range(0.15, 0.85);
      g.scale = r.range(0.7, 1.4);
    } else if (g.type === 'linear') {
      g.scale = r.range(0.85, 1.2);
    }
    /* Reorder colors along the gradient (smooth order, random start). */
    const order = P.orderForGradient(g.stops.map((s) => s.color), r);
    const byColor = g.stops.slice();
    const reordered = order.map((hex) => byColor.splice(byColor.findIndex((s) => s.color === hex), 1)[0]);
    const n = reordered.length;
    reordered.forEach((s, i) => {
      const even = n === 1 ? 0 : i / (n - 1);
      s.pos = n <= 2 ? even : C.clamp01(even + (i > 0 && i < n - 1 ? r.range(-0.4, 0.4) / n : 0));
    });
    const pts = GS.random.spreadPoints(r, n, 0.06, 16);
    r.shuffle(reordered).forEach((s, i) => {
      s.x = pts[i].x;
      s.y = pts[i].y;
    });
    g.stops = reordered;

    const taken = comp.splatters.filter((s) => s.locked);
    comp.splatters.forEach((s) => {
      if (s.locked) return;
      const p = placeSplatter(r, taken);
      s.x = p.x;
      s.y = p.y;
      s.rotation = Math.round(r.range(-180, 180));
      s.seed = r.seed();
      if (o.varySize !== false) s.size = S.clamp(s.size * r.range(0.85, 1.15), 0.05, 0.8);
      taken.push(s);
    });
    comp.grain.seed = r.seed();
    return comp;
  }

  /* New harmonious colors for unlocked stops; locked stops anchor the harmony. */
  function randomizePalette(comp, seed, opts) {
    const o = opts || {};
    const r = GS.random.rng(seed || GS.random.newSeed());
    const pal = comp.palette;
    const stops = comp.gradient.stops;
    const locked = stops.filter((s) => s.locked);
    if (locked.length === stops.length && !o.accentsOnly) return comp;
    const baseHue = locked.length ? C.hexToOklch(locked[0].color)[2] : undefined;
    /* opts.mood / opts.style / opts.intensity override the palette settings (batch). */
    const mood = o.mood || pal.mood;
    const gen = P.generate({
      count: stops.length, style: o.style || pal.style, mood, saturation: pal.saturation,
      brightness: pal.brightness, seed: r.seed(), baseHue, intensity: o.intensity,
      reference: stops.map((s) => s.color),
    }).colors;
    locked.forEach((s) => {
      let bi = 0;
      let bd = Infinity;
      gen.forEach((h, i) => {
        const d = C.deltaE(h, s.color);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      gen.splice(bi, 1);
    });
    stops.forEach((s) => {
      if (!s.locked) s.color = gen.shift() || s.color;
    });
    if (pal.autoAccent) applyAccents(comp, r.seed(), o.sampleBg, { mood, intensity: o.intensity });
    return comp;
  }

  function applyAccents(comp, seed, sampleBg, opts) {
    const r = GS.random.rng(seed);
    const hexes = comp.gradient.stops.map((s) => s.color);
    const pal = comp.palette;
    const accentOpts = Object.assign({ mood: pal.mood, saturation: pal.saturation, brightness: pal.brightness }, opts);
    const first = GS.random.rng(seed).seed();
    comp.splatters.forEach((s, i) => {
      if (s.locked) return;
      const bg = sampleBg ? sampleBg(s.x, s.y) : null;
      /* Share one accent across layers most of the time for a cohesive look. */
      s.color = P.accentFor(hexes, i === 0 || r.chance(0.6) ? first : r.seed(), bg, accentOpts);
    });
  }

  function randomizeAll(comp, seed, opts) {
    const r = GS.random.rng(seed || GS.random.newSeed());
    randomizeComposition(comp, r.seed(), opts);
    randomizePalette(comp, r.seed(), opts);
    return comp;
  }

  function stops(colors, pts) {
    const s = S.defaultStops(colors);
    if (pts) s.forEach((st, i) => Object.assign(st, { x: pts[i][0], y: pts[i][1] }));
    return s;
  }

  function spl(preset, o) {
    return Object.assign(S.defaultSplatter(preset), o);
  }

  /* Built-in starting points. Values not listed fall back to defaults via normalize(). */
  const BUILTIN = [
    {
      name: 'Pink Orange · Cyan Spray',
      comp: {
        palette: { style: 'analogous', mood: 'vibrant', saturation: 1, brightness: 0, autoAccent: true },
        gradient: { type: 'mesh', softness: 0.75, warp: 0.25, warpSeed: 11, stops: stops(['#e5135f', '#f47b37', '#d5306f', '#f7a64a', '#ef4f4d'], [[0.08, 0.2], [0.62, 0.35], [0.2, 0.9], [0.95, 0.85], [0.45, 0.72]]) },
        splatters: [spl('soft', { name: 'Spray paint 1', color: '#17d6c9', x: 0.3, y: 0.48, size: 0.3, seed: 101, stretchY: 1.15 })],
        grain: { type: 'film', intensity: 0.5, opacity: 0.5, mono: true },
      },
    },
    {
      name: 'Lagoon · Yellow Aerosol',
      comp: {
        palette: { style: 'analogous', mood: 'cool', saturation: 1, brightness: 0, autoAccent: true },
        gradient: { type: 'mesh', softness: 0.8, warp: 0.3, warpSeed: 23, stops: stops(['#18b26b', '#1b8fd8', '#2ec79c', '#1e5fc4'], [[0.1, 0.15], [0.85, 0.2], [0.25, 0.85], [0.8, 0.85]]) },
        splatters: [
          spl('dense', { name: 'Spray paint 1', color: '#ffe23a', x: 0.68, y: 0.4, size: 0.24, seed: 202, rotation: 25 }),
          spl('fine', { name: 'Spray paint 2', color: '#fff27a', x: 0.28, y: 0.7, size: 0.16, seed: 203, opacity: 0.85 }),
        ],
        grain: { type: 'film', intensity: 0.45, opacity: 0.5, mono: true },
      },
    },
    {
      name: 'Retro Sunset',
      comp: {
        palette: { style: 'analogous', mood: 'retro', saturation: 1, brightness: 0, autoAccent: true },
        gradient: { type: 'linear', angle: 90, softness: 0.85, warp: 0.12, stops: stops(['#3b1a5a', '#c43a7d', '#ef7f50', '#ffd27a']) },
        splatters: [spl('rough', { name: 'Splatter 1', color: '#38c6e8', x: 0.72, y: 0.3, size: 0.18, seed: 303 })],
        grain: { type: 'paper', intensity: 0.5, opacity: 0.6, mono: true },
      },
    },
    {
      name: 'Pastel Haze',
      comp: {
        palette: { style: 'triadic', mood: 'pastel', saturation: 1, brightness: 0, autoAccent: true },
        gradient: { type: 'mesh', softness: 0.9, warp: 0.35, warpSeed: 7, stops: stops(['#f7c6d9', '#c9d8ff', '#fde3b0', '#c6f0e0', '#e2c9f7']) },
        splatters: [],
        grain: { type: 'film', intensity: 0.35, opacity: 0.45, mono: true },
      },
    },
    {
      name: 'Scrapbook Drips',
      comp: {
        palette: { style: 'complementary', mood: 'retro', saturation: 1, brightness: 0, autoAccent: true },
        gradient: { type: 'radial', cx: 0.4, cy: 0.45, scale: 1.1, softness: 0.8, warp: 0.18, stops: stops(['#f3e2c4', '#e9b872', '#c9643f']) },
        splatters: [spl('drips', { name: 'Drips 1', color: '#1f6f8b', x: 0.62, y: 0.32, size: 0.2, seed: 505 })],
        grain: { type: 'paper', intensity: 0.6, opacity: 0.7, mono: true },
      },
    },
    {
      name: 'Night Neon',
      comp: {
        palette: { style: 'split', mood: 'dark', saturation: 1, brightness: 0, autoAccent: true },
        gradient: { type: 'mesh', softness: 0.7, warp: 0.25, stops: stops(['#120a2e', '#2b1466', '#0a3a5c', '#3c0f4f']) },
        splatters: [
          spl('soft', { name: 'Spray paint 1', color: '#ff3fb4', x: 0.35, y: 0.55, size: 0.28, seed: 606 }),
          spl('fine', { name: 'Spray paint 2', color: '#3df5ff', x: 0.7, y: 0.35, size: 0.2, seed: 607 }),
        ],
        grain: { type: 'color', intensity: 0.4, opacity: 0.5, mono: false },
      },
    },
  ];

  GS.randomize = { randomizeComposition, randomizePalette, randomizeAll, applyAccents, placeSplatter, BUILTIN };
})(window.GS = window.GS || {});
