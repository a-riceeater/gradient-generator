/* Deterministic seeded randomness. Every procedural element derives from stored seeds. */
(function (GS) {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Small helper object around a seeded generator. */
  function rng(seed) {
    const next = mulberry32(seed);
    const r = {
      next,
      range: (lo, hi) => lo + (hi - lo) * next(),
      int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
      pick: (arr) => arr[Math.floor(next() * arr.length)],
      chance: (p) => next() < p,
      /* Standard normal via Box-Muller. */
      gauss: () => {
        let u = 0;
        while (u === 0) u = next();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
      },
      shuffle: (arr) => {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(next() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      },
      seed: () => Math.floor(next() * 2147483646) + 1,
    };
    return r;
  }

  /* A fresh seed for new randomizations (not used during rendering). */
  function newSeed() {
    if (window.crypto && window.crypto.getRandomValues) {
      const a = new Uint32Array(1);
      window.crypto.getRandomValues(a);
      return (a[0] % 2147483646) + 1;
    }
    return Math.floor(Math.random() * 2147483646) + 1;
  }

  /* 1D periodic value noise over [0,1) used for irregular outlines. */
  function periodicNoise(seed, octaves, baseFreq) {
    const r = rng(seed);
    const layers = [];
    for (let o = 0; o < octaves; o++) {
      const n = baseFreq << o;
      const vals = new Float32Array(n);
      for (let i = 0; i < n; i++) vals[i] = r.next() * 2 - 1;
      layers.push({ n, vals, amp: Math.pow(0.55, o) });
    }
    const norm = layers.reduce((s, l) => s + l.amp, 0);
    return function (t) {
      let sum = 0;
      for (const l of layers) {
        const x = (((t % 1) + 1) % 1) * l.n;
        const i = Math.floor(x);
        const f = x - i;
        const s = f * f * (3 - 2 * f);
        sum += l.amp * (l.vals[i % l.n] * (1 - s) + l.vals[(i + 1) % l.n] * s);
      }
      return sum / norm;
    };
  }

  /* Spread points over the unit square with best-candidate sampling, so random
     layouts cover the frame evenly instead of clumping. */
  function spreadPoints(r, count, margin, candidates) {
    const m = margin == null ? 0.08 : margin;
    const k = candidates || 12;
    const pts = [];
    for (let i = 0; i < count; i++) {
      let best = null;
      let bestD = -1;
      for (let c = 0; c < k; c++) {
        const p = { x: r.range(m, 1 - m), y: r.range(m, 1 - m) };
        let d = Infinity;
        for (const q of pts) d = Math.min(d, Math.hypot(p.x - q.x, p.y - q.y));
        if (pts.length === 0) d = r.next();
        if (d > bestD) {
          bestD = d;
          best = p;
        }
      }
      pts.push(best);
    }
    return pts;
  }

  GS.random = { mulberry32, rng, newSeed, periodicNoise, spreadPoints };
})(window.GS = window.GS || {});
