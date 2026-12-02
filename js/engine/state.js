/* Composition model: defaults, presets, validation and randomization. Pure data, no DOM. */
(function (GS) {
  'use strict';
  const R = GS.random;

  const VERSION = 1;
  const uid = () => Math.random().toString(36).slice(2, 9);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const SIZES = [
    { label: '1920 × 1080 (HD)', w: 1920, h: 1080 },
    { label: '3840 × 2160 (4K UHD)', w: 3840, h: 2160 },
    { label: '1080 × 1920 (Vertical)', w: 1080, h: 1920 },
    { label: '1080 × 1080 (Square)', w: 1080, h: 1080 },
    { label: '2560 × 1440 (QHD)', w: 2560, h: 1440 },
    { label: '4096 × 2160 (DCI 4K)', w: 4096, h: 2160 },
  ];
  const MAX_DIM = 8192;

  /* Parameter specs drive both validation and the UI sliders. */
  const SPLATTER_PARAMS = {
    size: { label: 'Size', min: 0.03, max: 0.8, step: 0.005, def: 0.22 },
    opacity: { label: 'Opacity', min: 0, max: 1, step: 0.01, def: 1, pct: true },
    density: { label: 'Particle density', min: 0, max: 1, step: 0.01, def: 0.6, pct: true },
    particleSize: { label: 'Particle size', min: 0.3, max: 6, step: 0.05, def: 1.2 },
    softness: { label: 'Edge softness', min: 0, max: 1, step: 0.01, def: 0.7, pct: true },
    scatter: { label: 'Scatter radius', min: 0, max: 1, step: 0.01, def: 0.45, pct: true },
    irregularity: { label: 'Irregularity', min: 0, max: 1, step: 0.01, def: 0.4, pct: true },
    rotation: { label: 'Rotation', min: -180, max: 180, step: 1, def: 0, unit: '°' },
    stretchX: { label: 'Stretch X', min: 0.3, max: 3, step: 0.01, def: 1 },
    stretchY: { label: 'Stretch Y', min: 0.3, max: 3, step: 0.01, def: 1 },
    drips: { label: 'Drips', min: 0, max: 1, step: 0.01, def: 0, pct: true },
    blobs: { label: 'Splatter blobs', min: 0, max: 1, step: 0.01, def: 0, pct: true },
  };

  const SPLATTER_PRESETS = {
    soft: { label: 'Soft aerosol spray', density: 0.55, particleSize: 1, softness: 0.85, scatter: 0.5, irregularity: 0.35, drips: 0, blobs: 0 },
    dense: { label: 'Dense spray paint', density: 0.92, particleSize: 1.3, softness: 0.4, scatter: 0.3, irregularity: 0.5, drips: 0, blobs: 0.05 },
    rough: { label: 'Rough paint splatter', density: 0.75, particleSize: 2.4, softness: 0.25, scatter: 0.85, irregularity: 0.8, drips: 0, blobs: 0.85 },
    fine: { label: 'Fine scattered particles', density: 0.3, particleSize: 0.8, softness: 0.95, scatter: 1, irregularity: 0.5, drips: 0, blobs: 0 },
    drips: { label: 'Paint drips', density: 0.85, particleSize: 1.2, softness: 0.45, scatter: 0.3, irregularity: 0.45, drips: 0.75, blobs: 0.1 },
  };

  const GRAIN_TYPES = {
    film: { label: 'Fine film grain' },
    coarse: { label: 'Coarse grain' },
    color: { label: 'Colored noise' },
    paper: { label: 'Paper texture' },
  };

  function defaultStops(colors) {
    const pts = [[0.18, 0.25], [0.8, 0.2], [0.3, 0.8], [0.78, 0.75], [0.5, 0.5], [0.1, 0.55], [0.9, 0.48], [0.55, 0.1]];
    return colors.map((c, i) => ({
      id: uid(),
      color: c,
      locked: false,
      pos: colors.length === 1 ? 0 : i / (colors.length - 1),
      x: pts[i % pts.length][0],
      y: pts[i % pts.length][1],
    }));
  }

  function defaultGradient() {
    return {
      visible: true,
      type: 'mesh',
      angle: 35,
      cx: 0.5,
      cy: 0.5,
      scale: 1,
      aspect: 1,
      softness: 0.7,
      interp: 'oklab',
      warp: 0.2,
      warpScale: 1.4,
      warpSeed: 4242,
      stops: defaultStops(['#e0115f', '#f2783a', '#d63a6f', '#f39b3a']),
    };
  }

  function defaultSplatter(presetKey, overrides) {
    const s = { id: uid(), name: 'Spray paint', visible: true, locked: false, color: '#19d3c5', x: 0.32, y: 0.45, seed: 1337, preset: presetKey || 'soft' };
    Object.keys(SPLATTER_PARAMS).forEach((k) => (s[k] = SPLATTER_PARAMS[k].def));
    Object.assign(s, stripLabel(SPLATTER_PRESETS[s.preset] || {}), overrides || {});
    return s;
  }

  function stripLabel(p) {
    const o = Object.assign({}, p);
    delete o.label;
    return o;
  }

  function defaultGrain() {
    return { enabled: true, type: 'film', intensity: 0.45, scale: 1, opacity: 0.5, mono: true, seed: 777 };
  }

  function defaultComposition() {
    return {
      version: VERSION,
      canvas: { width: 1920, height: 1080 },
      palette: { style: 'analogous', mood: 'vibrant', saturation: 1, brightness: 0, autoAccent: true },
      gradient: defaultGradient(),
      splatters: [defaultSplatter('soft', { name: 'Spray paint 1', size: 0.26, seed: 9001 })],
      grain: defaultGrain(),
    };
  }

  /* Fill missing fields and clamp values so loaded JSON can never break rendering. */
  function normalize(input) {
    const d = defaultComposition();
    const c = Object.assign({}, d, clone(input || {}));
    c.version = VERSION;
    c.canvas = Object.assign({}, d.canvas, c.canvas);
    c.canvas.width = clamp(Math.round(+c.canvas.width || 1920), 16, MAX_DIM);
    c.canvas.height = clamp(Math.round(+c.canvas.height || 1080), 16, MAX_DIM);
    c.palette = Object.assign({}, d.palette, c.palette);
    c.gradient = Object.assign({}, defaultGradient(), c.gradient);
    const g = c.gradient;
    if (!['linear', 'radial', 'mesh', 'solid'].includes(g.type)) g.type = 'mesh';
    if (!Array.isArray(g.stops) || g.stops.length === 0) g.stops = defaultGradient().stops;
    g.stops = g.stops.slice(0, GS.MAX_STOPS || 8).map((s, i, arr) => ({
      id: s.id || uid(),
      color: GS.color.normalizeHex(s.color) || '#808080',
      locked: !!s.locked,
      pos: clamp(s.pos == null ? i / Math.max(1, arr.length - 1) : +s.pos, 0, 1),
      x: clamp(s.x == null ? 0.5 : +s.x, -0.5, 1.5),
      y: clamp(s.y == null ? 0.5 : +s.y, -0.5, 1.5),
    }));
    c.splatters = (Array.isArray(c.splatters) ? c.splatters : []).map((s) => {
      const out = Object.assign(defaultSplatter(s.preset), s);
      out.id = s.id || uid();
      out.color = GS.color.normalizeHex(out.color) || '#19d3c5';
      Object.keys(SPLATTER_PARAMS).forEach((k) => {
        const p = SPLATTER_PARAMS[k];
        out[k] = clamp(isFinite(+out[k]) ? +out[k] : p.def, p.min, p.max);
      });
      out.seed = Math.abs(Math.floor(+out.seed)) || 1;
      return out;
    });
    c.grain = Object.assign(defaultGrain(), c.grain);
    if (!GRAIN_TYPES[c.grain.type]) c.grain.type = 'film';
    return c;
  }

  GS.MAX_STOPS = 8;
  GS.state = {
    VERSION, SIZES, MAX_DIM, SPLATTER_PARAMS, SPLATTER_PRESETS, GRAIN_TYPES,
    uid, clone, clamp, defaultComposition, defaultGradient, defaultSplatter, defaultGrain, defaultStops,
    stripLabel, normalize,
  };
})(window.GS = window.GS || {});
