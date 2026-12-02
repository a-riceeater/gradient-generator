/* Engine unit tests (no browser needed): node tests/unit.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, JSON, Date };
ctx.window = ctx;
vm.createContext(ctx);
['color', 'random', 'palette', 'state', 'randomize'].forEach((m) => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'engine', m + '.js'), 'utf8'), ctx, { filename: m + '.js' });
});
const GS = ctx.GS;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log('PASS  ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL  ' + name + '  — ' + e.message);
  }
}
function assert(ok, msg) {
  if (!ok) throw new Error(msg || 'assertion failed');
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6);

test('hex parsing', () => {
  assert(GS.color.normalizeHex('#ABC') === '#aabbcc');
  assert(GS.color.normalizeHex('ff0066') === '#ff0066');
  assert(GS.color.normalizeHex('#ff006680') === '#ff0066');
  assert(GS.color.normalizeHex('nope') === null);
  const list = GS.color.parseHexList('#e5135f, f47b37\n17D6C9; #fff and text');
  assert(list.join() === '#e5135f,#f47b37,#17d6c9,#ffffff', list.join());
});

test('OKLab round trip is lossless for sRGB colors', () => {
  for (let i = 0; i < 500; i++) {
    const rgb = [Math.random(), Math.random(), Math.random()];
    const back = GS.color.oklabToRgb(GS.color.rgbToOklab(rgb));
    rgb.forEach((c, k) => assert(near(c, back[k], 1e-5), `${rgb} -> ${back}`));
  }
});

test('OKLab reference values', () => {
  const w = GS.color.rgbToOklab([1, 1, 1]);
  assert(near(w[0], 1, 1e-4) && near(w[1], 0, 1e-4) && near(w[2], 0, 1e-4), 'white ' + w);
  const r = GS.color.rgbToOklab([1, 0, 0]);
  assert(near(r[0], 0.628, 1e-3) && near(r[1], 0.2249, 1e-3) && near(r[2], 0.1258, 1e-3), 'red ' + r);
});

test('OKLCH gamut mapping stays in sRGB and keeps hue', () => {
  for (let h = 0; h < 360; h += 15) {
    const rgb = GS.color.oklchToRgb([0.7, 0.4, h]);
    rgb.forEach((c) => assert(c >= 0 && c <= 1));
    const lch = GS.color.oklabToOklch(GS.color.rgbToOklab(rgb));
    assert(GS.color.hueDistance(lch[2], h) < 3 || lch[1] < 0.02, `hue ${h} -> ${lch[2]}`);
  }
});

test('seeded random is deterministic', () => {
  const a = GS.random.rng(42);
  const b = GS.random.rng(42);
  for (let i = 0; i < 100; i++) assert(a.next() === b.next());
  assert(GS.random.rng(1).next() !== GS.random.rng(2).next());
});

test('palette generation is deterministic and follows harmony', () => {
  const p1 = GS.palette.generate({ count: 5, style: 'triadic', mood: 'vibrant', seed: 9 });
  const p2 = GS.palette.generate({ count: 5, style: 'triadic', mood: 'vibrant', seed: 9 });
  assert(p1.colors.join() === p2.colors.join());
  assert(p1.colors.length === 5);
  const mono = GS.palette.generate({ count: 5, style: 'monochromatic', mood: 'vibrant', seed: 3 });
  const hues = mono.colors.map((c) => GS.color.hexToOklch(c)[2]);
  hues.forEach((h) => assert(GS.color.hueDistance(h, hues[0]) < 30, 'mono hues ' + hues));
});

test('every style and mood produces valid colors', () => {
  Object.keys(GS.palette.STYLES).forEach((style) => {
    Object.keys(GS.palette.MOODS).forEach((mood) => {
      const p = GS.palette.generate({ count: 6, style, mood, seed: 5 });
      p.colors.forEach((c) => assert(/^#[0-9a-f]{6}$/.test(c), style + '/' + mood + ' ' + c));
    });
  });
});

test('pastel is lighter than dark mood', () => {
  const L = (mood) => GS.palette.generate({ count: 6, style: 'analogous', mood, seed: 1 }).colors.map((c) => GS.color.hexToOklch(c)[0]);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  assert(avg(L('pastel')) > avg(L('dark')) + 0.3);
});

test('accent contrasts with the palette (cyan for pink/orange)', () => {
  const pal = ['#e5135f', '#f47b37', '#d5306f', '#f7a64a'];
  const acc = GS.palette.accentFor(pal, 7, '#ef4f4d');
  const h = GS.color.hexToOklch(acc)[2];
  const base = GS.palette.meanHue(pal);
  assert(GS.color.hueDistance(h, base) >= 90, `accent hue ${h} vs palette ${base}`);
});

test('saturation/brightness adjustment round-trips', () => {
  const hex = '#3a7bd5';
  const up = GS.palette.adjustHex(hex, 1, 0, 0.8, 0.1);
  const back = GS.palette.adjustHex(up, 0.8, 0.1, 1, 0);
  assert(GS.color.deltaE(hex, back) < 0.01, hex + ' -> ' + back);
});

test('randomize composition keeps colors, palette keeps locked', () => {
  const comp = GS.state.normalize(GS.randomize.BUILTIN[0].comp);
  const colors = comp.gradient.stops.map((s) => s.color).sort().join();
  GS.randomize.randomizeComposition(comp, 99);
  assert(comp.gradient.stops.map((s) => s.color).sort().join() === colors);
  comp.gradient.stops[1].locked = true;
  const keep = comp.gradient.stops[1].color;
  GS.randomize.randomizePalette(comp, 100);
  assert(comp.gradient.stops[1].color === keep);
  assert(comp.gradient.stops.map((s) => s.color).sort().join() !== colors);
});

test('locked splatters are untouched by randomization', () => {
  const comp = GS.state.normalize(GS.randomize.BUILTIN[1].comp);
  comp.splatters[0].locked = true;
  const before = JSON.stringify(comp.splatters[0]);
  GS.randomize.randomizeAll(comp, 5);
  assert(JSON.stringify(comp.splatters[0]) === before);
  assert(JSON.stringify(comp.splatters[1]) !== JSON.stringify(GS.state.normalize(GS.randomize.BUILTIN[1].comp).splatters[1]));
});

test('normalize repairs bad input and keeps good input', () => {
  const good = GS.state.normalize(GS.randomize.BUILTIN[2].comp);
  assert(JSON.stringify(GS.state.normalize(JSON.parse(JSON.stringify(good)))) === JSON.stringify(good));
  const bad = GS.state.normalize({ canvas: { width: 99999, height: 'x' }, gradient: { stops: [{ color: 'zzz' }] }, splatters: [{ opacity: 7, seed: -3 }] });
  assert(bad.canvas.width === GS.state.MAX_DIM && bad.canvas.height === 1080);
  assert(bad.gradient.stops[0].color === '#808080');
  assert(bad.splatters[0].opacity === 1 && bad.splatters[0].seed === 3);
});

test('match mood keeps a muted palette muted (colors and accents)', () => {
  const earthy = ['#97581d', '#1d4a4e', '#c98a3a', '#7fa89c', '#2e6b6b'];
  const maxC = (list) => Math.max.apply(null, list.map((c) => GS.color.hexToOklch(c)[1]));
  for (let seed = 1; seed < 30; seed++) {
    const p = GS.palette.generate({ count: 5, style: 'auto', mood: 'match', reference: earthy, seed });
    assert(maxC(p.colors) <= maxC(earthy) * 1.15 + 0.01, 'too saturated: ' + p.colors.join());
    const vivid = GS.palette.generate({ count: 5, style: 'auto', mood: 'vibrant', seed });
    assert(maxC(vivid.colors) > maxC(p.colors), 'vibrant should be more saturated');
    const acc = GS.palette.accentFor(earthy, seed, '#1d4a4e', { mood: 'match' });
    assert(GS.color.hexToOklch(acc)[1] <= 0.16, 'accent too saturated: ' + acc);
  }
  const low = GS.palette.generate({ count: 5, mood: 'vibrant', seed: 4, intensity: 0.4 });
  const full = GS.palette.generate({ count: 5, mood: 'vibrant', seed: 4 });
  assert(maxC(low.colors) < maxC(full.colors) * 0.6, 'intensity should scale chroma');
});

test('all built-in presets normalize', () => {
  GS.randomize.BUILTIN.forEach((p) => {
    const c = GS.state.normalize(p.comp);
    assert(c.gradient.stops.length >= 2, p.name);
  });
});

console.log(failed ? `\n${failed} test(s) failed` : '\nAll unit tests passed');
process.exit(failed ? 1 : 0);
