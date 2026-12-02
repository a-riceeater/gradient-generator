/* End-to-end smoke test: opens the app in headless Chrome (via the DevTools protocol,
   no dependencies) and exercises rendering, editing, history, export and extraction.
   Usage: node tests/smoke.js [--shot out.png]   (CHROME_PATH overrides the browser) */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = 9300 + Math.floor(Math.random() * 500);

function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('Chrome/Edge not found; set CHROME_PATH');
  return hit;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = [];
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.handlers.forEach((h) => h(msg));
      }
    };
  }
  send(method, params) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(fnOrExpr, arg) {
    const expr = typeof fnOrExpr === 'function' ? `(${fnOrExpr.toString()})(${JSON.stringify(arg)})` : fnOrExpr;
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
    return r.result.value;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const shotIdx = process.argv.indexOf('--shot');
  const shot = shotIdx > 0 ? process.argv[shotIdx + 1] : null;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-smoke-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files',
    '--window-size=1600,950', '--hide-scrollbars', 'about:blank',
  ], { stdio: 'ignore' });
  let failures = 0;
  const errors = [];
  try {
    let pages = null;
    for (let i = 0; i < 50 && !pages; i++) {
      try {
        pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      } catch (e) {
        await sleep(200);
      }
    }
    const page = pages.find((p) => p.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const cdp = new CDP(ws);
    cdp.handlers.push((m) => {
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '));
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
    const url = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
    await cdp.send('Page.navigate', { url });
    for (let i = 0; i < 100; i++) {
      if (await cdp.eval('!!(window.GS && GS.app && GS.app.store)')) break;
      await sleep(100);
    }
    await sleep(500);

    const check = (name, ok, detail) => {
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
      if (!ok) failures++;
    };

    /* 1. Editing actions and history */
    const r1 = await cdp.eval(() => {
      const app = GS.app;
      const s = app.store;
      const before = JSON.stringify(s.comp.gradient.stops.map((x) => x.color));
      s.comp.gradient.stops[0].locked = true;
      const lockedColor = s.comp.gradient.stops[0].color;
      app.randomizePalette();
      const after = s.comp.gradient.stops.map((x) => x.color);
      const layoutBefore = JSON.stringify(s.comp.gradient.stops.map((x) => x.color).sort());
      app.randomizeComposition();
      const layoutAfter = JSON.stringify(s.comp.gradient.stops.map((x) => x.color).sort());
      const n0 = s.comp.splatters.length;
      Object.keys(GS.state.SPLATTER_PRESETS).forEach((k) => app.addSplatter(k));
      const n1 = s.comp.splatters.length;
      app.duplicateSplatter();
      app.moveSplatter(-1);
      app.deleteSplatter();
      s.commit();
      const n2 = s.comp.splatters.length;
      s.undo();
      const n3 = s.comp.splatters.length;
      s.redo();
      const n4 = s.comp.splatters.length;
      return {
        paletteChanged: before !== JSON.stringify(after),
        lockKept: s.comp.gradient.stops.some((x) => x.color === lockedColor && x.locked),
        layoutKeepsColors: layoutBefore === layoutAfter,
        added: n1 - n0, n2, n3, n4,
      };
    });
    check('randomize palette changes colors', r1.paletteChanged);
    check('locked color survives randomization', r1.lockKept);
    check('randomize layout keeps the palette', r1.layoutKeepsColors);
    check('add splatter for every preset', r1.added === 5, `added ${r1.added}`);
    check('undo / redo', r1.n3 === r1.n2 + 1 && r1.n4 === r1.n2, JSON.stringify(r1));

    /* 2. Every gradient type and grain type renders */
    const r2 = await cdp.eval(async () => {
      const s = GS.app.store;
      const out = [];
      for (const t of ['linear', 'radial', 'solid', 'mesh']) {
        for (const g of ['film', 'coarse', 'color', 'paper']) {
          s.update((c) => {
            c.gradient.type = t;
            c.grain.type = g;
          });
          GS.app.canvas.draw();
        }
        out.push(t);
      }
      return out.length;
    });
    check('all gradient and grain types render', r2 === 4);

    /* 3. Full-resolution export of every layer at 4K */
    const r3 = await cdp.eval(async () => {
      GS.app.setSize(3840, 2160);
      const comp = JSON.parse(JSON.stringify(GS.app.store.comp));
      comp.splatters.forEach((s) => (s.visible = true));
      const p = { format: 'png', quality: 0.9, layers: { composite: true, gradient: true, splatters: true, each: true, grain: true, json: true } };
      const files = await GS.exportDialog.renderFiles(comp, p, 'test');
      const info = {};
      for (const f of files) {
        if (!f.name.endsWith('.png')) continue;
        const bmp = await createImageBitmap(f.blob);
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
        let transparent = 0;
        let opaque = 0;
        for (let i = 3; i < d.length; i += 4 * 97) {
          if (d[i] === 0) transparent++;
          else if (d[i] === 255) opaque++;
        }
        info[f.name.replace(/^test_/, '').replace(/\.png$/, '')] = { w: bmp.width, h: bmp.height, transparent, opaque };
      }
      const zip = await GS.exporter.zip(files);
      const head = new Uint8Array(await zip.slice(0, 2).arrayBuffer());
      const jpg = await GS.exporter.canvasToBlob(new GS.Renderer().renderToCanvas(comp), 'jpeg', 0.9);
      const webp = await GS.exporter.canvasToBlob(new GS.Renderer().renderToCanvas(comp), 'webp', 0.9);
      return { count: files.length, names: files.map((f) => f.name), info, zipSig: String.fromCharCode(head[0], head[1]), jpg: jpg.type, webp: webp.type };
    });
    const comp = r3.info.composite;
    check('export renders at full 3840×2160', comp && comp.w === 3840 && comp.h === 2160, JSON.stringify(comp));
    check('composite is opaque', comp && comp.transparent === 0);
    check('gradient layer is opaque', r3.info.gradient && r3.info.gradient.transparent === 0);
    check('splatter layer has transparency', r3.info.splatters && r3.info.splatters.transparent > 0 && r3.info.splatters.opaque > 0, JSON.stringify(r3.info.splatters));
    check('grain layer is semi-transparent', r3.info.grain && r3.info.grain.opaque === 0, JSON.stringify(r3.info.grain));
    check('per-splatter files + json', r3.names.some((n) => n.includes('splatter-01')) && r3.names.some((n) => n.endsWith('.json')), r3.names.join(', '));
    check('zip archive written', r3.zipSig === 'PK');
    check('jpeg and webp encode', r3.jpg === 'image/jpeg' && r3.webp === 'image/webp', r3.jpg + ' ' + r3.webp);

    /* 4. Deterministic rendering: same JSON, same pixels */
    const r4 = await cdp.eval(async () => {
      const comp = GS.state.normalize(GS.randomize.BUILTIN[1].comp);
      const a = new GS.Renderer().renderToCanvas(comp, null, 480, 270).getContext('2d').getImageData(0, 0, 480, 270).data;
      const b = new GS.Renderer().renderToCanvas(JSON.parse(JSON.stringify(comp)), null, 480, 270).getContext('2d').getImageData(0, 0, 480, 270).data;
      let diff = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
      return diff;
    });
    check('seeded rendering is deterministic', r4 === 0, r4 + ' differing bytes');

    /* 5. Image color extraction */
    const r5 = await cdp.eval(async () => {
      const c = document.createElement('canvas');
      c.width = 300;
      c.height = 100;
      const ctx = c.getContext('2d');
      [['#ff0066', 0], ['#00ccff', 100], ['#ffdd00', 200]].forEach(([col, x]) => {
        ctx.fillStyle = col;
        ctx.fillRect(x, 0, 100, 100);
      });
      const blob = await new Promise((r) => c.toBlob(r));
      const bmp = await GS.extract.loadBitmap(blob);
      const res = GS.extract.extract(bmp, { k: 6 });
      const want = ['#ff0066', '#00ccff', '#ffdd00'];
      const found = want.filter((w) => res.dominant.some((d) => GS.color.deltaE(d.hex, w) < 0.02));
      const harm = GS.extract.harmonize(res.dominant, { count: 4, style: 'analogous', seed: 3 });
      return { found: found.length, n: res.dominant.length, comps: res.complements.length, harm: harm.length };
    });
    check('k-means finds the dominant colors', r5.found === 3, JSON.stringify(r5));
    check('harmonized palette from image', r5.harm === 4);

    /* 6. Dragging a splatter on the canvas */
    await cdp.eval(() => {
      GS.app.setSize(1920, 1080);
      GS.app.loadPreset(GS.randomize.BUILTIN[0].comp, 'test');
      GS.app.canvas.layout();
      GS.app.canvas.draw();
    });
    await sleep(300);
    const pos = await cdp.eval(() => {
      const sp = GS.app.store.comp.splatters[0];
      const r = document.getElementById('overlay').getBoundingClientRect();
      return { x: r.left + sp.x * r.width, y: r.top + sp.y * r.height, w: r.width, sx: sp.x };
    });
    const mouse = (type, x, y) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', pos.x, pos.y);
    for (let i = 1; i <= 5; i++) await mouse('mouseMoved', pos.x + i * 30, pos.y);
    await mouse('mouseReleased', pos.x + 150, pos.y);
    await sleep(200);
    const after = await cdp.eval(() => GS.app.store.comp.splatters[0].x);
    const expected = pos.sx + 150 / pos.w;
    check('drag moves the splatter', Math.abs(after - expected) < 0.01, `${pos.sx.toFixed(3)} → ${after.toFixed(3)} (expected ${expected.toFixed(3)})`);

    /* 7. Keyboard shortcuts */
    const key = async (k, mods) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, modifiers: mods || 0 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, modifiers: mods || 0 });
    };
    await cdp.eval('document.activeElement && document.activeElement.blur()');
    const n0 = await cdp.eval('GS.app.store.comp.splatters.length');
    await key('n');
    const n1 = await cdp.eval('GS.app.store.comp.splatters.length');
    await key('z', 2);
    await sleep(50);
    const n2 = await cdp.eval('GS.app.store.comp.splatters.length');
    check('shortcut N adds, Ctrl+Z undoes', n1 === n0 + 1 && n2 === n0, `${n0} → ${n1} → ${n2}`);

    /* 8. Presets and JSON round-trip */
    const r8 = await cdp.eval(() => {
      const s = GS.app.store;
      const json = JSON.stringify(s.comp);
      const back = GS.state.normalize(JSON.parse(json));
      const bad = GS.state.normalize({ gradient: { type: 'nope', stops: [] }, splatters: [{ size: 99 }], canvas: { width: -5 } });
      return { same: JSON.stringify(back) === json, badOk: bad.gradient.type === 'mesh' && bad.splatters[0].size <= 0.8 && bad.canvas.width >= 16 };
    });
    check('composition JSON round-trips', r8.same);
    check('invalid JSON is repaired', r8.badOk);

    /* 9. Batch without spray layers */
    const r9 = await cdp.eval(() => {
      const s = GS.app.store;
      const had = s.comp.splatters.filter((x) => x.visible).length;
      GS.exportDialog.batch();
      const box = [...document.querySelectorAll('.modal label.check')].find((l) => /spray/i.test(l.textContent)).querySelector('input');
      box.checked = false;
      box.dispatchEvent(new Event('change'));
      document.querySelector('.modal .batch-item').click();
      const shown = s.comp.splatters.filter((x) => x.visible).length;
      s.undo();
      document.querySelectorAll('.modal-back').forEach((m) => m.remove());
      return { had, shown, kept: s.comp.splatters.length };
    });
    check('batch can leave out spray layers', r9.had > 0 && r9.shown === 0 && r9.kept > 0, JSON.stringify(r9));

    await cdp.eval(() => {
      GS.app.store.select('splatter', GS.app.store.comp.splatters[0].id);
      GS.app.canvas.draw();
    });
    if (shot) {
      await sleep(300);
      const img = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(shot, Buffer.from(img.data, 'base64'));
      console.log('screenshot: ' + shot);
    }
    const shotsIdx = process.argv.indexOf('--shots');
    if (shotsIdx > 0) {
      /* Screenshots of the main dialogs, for visual review. */
      const dir = process.argv[shotsIdx + 1];
      fs.mkdirSync(dir, { recursive: true });
      const snap = async (name, js) => {
        await cdp.eval(js);
        await sleep(700);
        const img = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(dir, name + '.png'), Buffer.from(img.data, 'base64'));
        await cdp.eval("document.querySelectorAll('.modal-back').forEach((m) => m.remove()); GS.ui.closeMenus();");
      };
      await snap('linear', "GS.app.store.update((c) => (c.gradient.type = 'linear')); GS.app.store.select('gradient');");
      await snap('export', 'GS.exportDialog.open()');
      await snap('batch', `(() => {
        GS.app.applyColors(['#97581d', '#1d4a4e', '#c98a3a', '#7fa89c', '#2e6b6b']);
        GS.exportDialog.batch();
        const box = [...document.querySelectorAll('.modal input[type=checkbox]')][1];
        box.checked = true; box.dispatchEvent(new Event('change'));
        [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent === 'Generate').click();
      })()`);
      await snap('presets', "document.querySelectorAll('#topbar .btn')[5].click()");
      await snap('extract', `(async () => {
        const c = document.createElement('canvas'); c.width = 400; c.height = 260;
        const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 400, 260);
        g.addColorStop(0, '#0b3d5c'); g.addColorStop(0.5, '#e86a33'); g.addColorStop(1, '#f2d16b');
        x.fillStyle = g; x.fillRect(0, 0, 400, 260); x.fillStyle = '#2a9d8f'; x.beginPath(); x.arc(120, 140, 70, 0, 7); x.fill();
        GS.extractDialog.open(await new Promise((r) => c.toBlob(r)));
      })()`);
      console.log('screenshots in ' + dir);
    }
    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    ws.close();
  } finally {
    chrome.kill();
    await sleep(300);
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch (e) {
      /* profile still locked by the exiting browser */
    }
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
