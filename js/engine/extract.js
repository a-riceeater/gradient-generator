/* Image palette extraction: k-means clustering in OKLab plus harmonized variants. */
(function (GS) {
  'use strict';
  const C = GS.color;

  async function loadBitmap(blob) {
    if (window.createImageBitmap) return createImageBitmap(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not read that image.'));
      img.src = URL.createObjectURL(blob);
    });
  }

  function samplePixels(bitmap, maxSide) {
    const s = Math.min(1, (maxSide || 128) / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * s));
    const h = Math.max(1, Math.round(bitmap.height * s));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const labs = [];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      labs.push(C.rgbToOklab([d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]));
    }
    return labs;
  }

  const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

  /* k-means++ seeded clustering; returns clusters sorted by share of pixels. */
  function kmeans(labs, k, seed) {
    if (!labs.length) return [];
    const r = GS.random.rng(seed || 7);
    const cents = [labs[r.int(0, labs.length - 1)].slice()];
    const dmin = new Float64Array(labs.length).fill(Infinity);
    while (cents.length < Math.min(k, labs.length)) {
      let sum = 0;
      const last = cents[cents.length - 1];
      for (let i = 0; i < labs.length; i++) {
        dmin[i] = Math.min(dmin[i], dist2(labs[i], last));
        sum += dmin[i];
      }
      if (sum === 0) break;
      let pick = r.next() * sum;
      let idx = 0;
      while (idx < labs.length - 1 && (pick -= dmin[idx]) > 0) idx++;
      cents.push(labs[idx].slice());
    }
    const assign = new Int32Array(labs.length);
    for (let it = 0; it < 14; it++) {
      const acc = cents.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < labs.length; i++) {
        let bi = 0;
        let bd = Infinity;
        for (let c = 0; c < cents.length; c++) {
          const d = dist2(labs[i], cents[c]);
          if (d < bd) {
            bd = d;
            bi = c;
          }
        }
        assign[i] = bi;
        const a = acc[bi];
        a[0] += labs[i][0];
        a[1] += labs[i][1];
        a[2] += labs[i][2];
        a[3]++;
      }
      acc.forEach((a, c) => {
        if (a[3]) cents[c] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
      });
    }
    const counts = new Array(cents.length).fill(0);
    for (let i = 0; i < assign.length; i++) counts[assign[i]]++;
    return cents
      .map((lab, i) => ({ lab, weight: counts[i] / labs.length }))
      .filter((c) => c.weight > 0)
      .sort((a, b) => b.weight - a.weight);
  }

  /* Merge near-duplicates, then return swatches: dominant colors + complements. */
  function extract(bitmap, opts) {
    const o = opts || {};
    const labs = samplePixels(bitmap, 140);
    const clusters = kmeans(labs, o.k || 9, o.seed);
    const merged = [];
    clusters.forEach((c) => {
      const near = merged.find((m) => Math.sqrt(dist2(m.lab, c.lab)) < 0.045);
      if (near) near.weight += c.weight;
      else merged.push({ lab: c.lab, weight: c.weight });
    });
    const dominant = merged.map((c) => ({
      hex: C.rgbToHex(C.oklabToRgb(c.lab)),
      weight: c.weight,
      kind: 'dominant',
    }));
    const complements = [];
    dominant
      .filter((d) => C.hexToOklch(d.hex)[1] > 0.04)
      .slice(0, 3)
      .forEach((d) => {
        const lch = C.hexToOklch(d.hex);
        const hex = C.oklchToHex([Math.min(0.9, Math.max(0.55, lch[0])), Math.max(0.1, lch[1]), (lch[2] + 180) % 360]);
        if (!complements.some((c) => C.deltaE(c.hex, hex) < 0.05)) complements.push({ hex, weight: 0, kind: 'complement' });
      });
    return { dominant, complements };
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
  }

  /* A new palette in the image's spirit: its dominant hue, lightness and chroma ranges. */
  function harmonize(swatches, opts) {
    const o = opts || {};
    const lchs = swatches.map((s) => C.hexToOklch(s.hex));
    const chromatic = swatches.filter((s, i) => lchs[i][1] > 0.035);
    const baseHue = chromatic.length ? C.hexToOklch(chromatic[0].hex)[2] : undefined;
    const Ls = lchs.map((l) => l[0]).sort((a, b) => a - b);
    const Cs = lchs.map((l) => l[1]).sort((a, b) => a - b);
    const lRange = [Math.max(0.2, percentile(Ls, 0.15)), Math.min(0.95, Math.max(percentile(Ls, 0.9), percentile(Ls, 0.15) + 0.15))];
    const cHi = Math.max(0.06, percentile(Cs, 0.9) * 1.1);
    const cRange = [Math.max(0.02, cHi * 0.55), cHi];
    return GS.palette.generate({
      count: o.count || 4, style: o.style || 'analogous', seed: o.seed, baseHue, lRange, cRange,
      saturation: o.saturation, brightness: o.brightness,
    }).colors;
  }

  GS.extract = { loadBitmap, samplePixels, kmeans, extract, harmonize };
})(window.GS = window.GS || {});
