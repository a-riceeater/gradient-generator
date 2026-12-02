/* App bootstrap and high-level actions shared by toolbar, panels and shortcuts. */
(function (GS) {
  'use strict';
  const S = GS.state;
  const RZ = GS.randomize;
  const app = (GS.app = {});

  const sampleBg = (x, y) => app.canvas.sampleBg(x, y);
  const accentOpts = () => {
    const p = app.store.comp.palette;
    return { mood: p.mood, saturation: p.saturation, brightness: p.brightness };
  };
  const upd = (fn) => app.store.update(fn, { immediate: true });

  app.randomizePalette = () => {
    upd((c) => RZ.randomizePalette(c, GS.random.newSeed(), { sampleBg }));
    GS.ui.status('New palette');
  };
  app.randomizeComposition = () => {
    upd((c) => RZ.randomizeComposition(c, GS.random.newSeed()));
    GS.ui.status('New layout');
  };
  app.randomizeAll = () => {
    upd((c) => {
      RZ.randomizeComposition(c, GS.random.newSeed());
      RZ.randomizePalette(c, GS.random.newSeed(), { sampleBg });
    });
    GS.ui.status('New palette and layout');
  };

  app.addSplatter = (presetKey, pos) => {
    const comp = app.store.comp;
    const r = GS.random.rng(GS.random.newSeed());
    const sel = app.store.selectedSplatter();
    const preset = presetKey || (sel && S.SPLATTER_PRESETS[sel.preset] ? sel.preset : 'soft');
    const p = pos || RZ.placeSplatter(r, comp.splatters);
    const n = comp.splatters.length + 1;
    const label = preset === 'drips' ? 'Drips' : preset === 'rough' ? 'Splatter' : 'Spray paint';
    const sp = S.defaultSplatter(preset, {
      name: `${label} ${n}`, seed: r.seed(), x: p.x, y: p.y,
      size: r.range(0.14, 0.28), rotation: Math.round(r.range(-60, 60)),
    });
    sp.color = comp.palette.autoAccent || !comp.splatters.length
      ? GS.palette.accentFor(comp.gradient.stops.map((s) => s.color), sp.seed, sampleBg(p.x, p.y), accentOpts())
      : comp.splatters[comp.splatters.length - 1].color;
    upd((c) => c.splatters.push(sp));
    app.store.select('splatter', sp.id);
  };

  app.duplicateSplatter = () => {
    const sp = app.store.selectedSplatter();
    if (!sp) return;
    const copy = Object.assign(JSON.parse(JSON.stringify(sp)), { id: S.uid(), name: sp.name + ' copy', x: sp.x + 0.04, y: sp.y + 0.04, locked: false });
    upd((c) => c.splatters.splice(c.splatters.findIndex((s) => s.id === sp.id) + 1, 0, copy));
    app.store.select('splatter', copy.id);
  };

  app.deleteSplatter = () => {
    const sp = app.store.selectedSplatter();
    if (!sp) return;
    const list = app.store.comp.splatters;
    const i = list.findIndex((s) => s.id === sp.id);
    upd((c) => c.splatters.splice(i, 1));
    const next = app.store.comp.splatters[Math.min(i, app.store.comp.splatters.length - 1)];
    app.store.select(next ? 'splatter' : 'gradient', next ? next.id : null);
    GS.ui.status('Deleted ' + sp.name + ' (Ctrl+Z to undo)');
  };

  /* dir = +1 moves the layer up (drawn later, on top). */
  app.moveSplatter = (dir) => {
    const sp = app.store.selectedSplatter();
    if (!sp) return;
    const list = app.store.comp.splatters;
    const i = list.findIndex((s) => s.id === sp.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    upd((c) => {
      const [item] = c.splatters.splice(i, 1);
      c.splatters.splice(j, 0, item);
    });
  };

  app.autoColor = (id) => {
    const comp = app.store.comp;
    const sp = comp.splatters.find((s) => s.id === id);
    if (!sp) return;
    const hex = GS.palette.accentFor(comp.gradient.stops.map((s) => s.color), GS.random.newSeed(), sampleBg(sp.x, sp.y), accentOpts());
    upd((c) => (c.splatters.find((s) => s.id === id).color = hex));
  };

  app.resetSplatter = (id) => {
    upd((c) => {
      const i = c.splatters.findIndex((s) => s.id === id);
      if (i < 0) return;
      const old = c.splatters[i];
      const preset = S.SPLATTER_PRESETS[old.preset] ? old.preset : 'soft';
      const keep = { id: old.id, name: old.name, x: old.x, y: old.y, color: old.color, visible: old.visible, locked: old.locked, seed: old.seed };
      c.splatters[i] = Object.assign(S.defaultSplatter(preset), keep);
    });
  };

  app.resetGradient = () => {
    upd((c) => {
      const d = S.defaultGradient();
      const stops = S.defaultStops(c.gradient.stops.map((s) => s.color));
      stops.forEach((s, i) => {
        s.id = c.gradient.stops[i].id;
        s.locked = c.gradient.stops[i].locked;
      });
      c.gradient = Object.assign(d, { type: c.gradient.type, stops, visible: true });
    });
  };

  app.resetAll = async () => {
    if (!(await GS.dialogs.confirm('Reset composition', 'Start over from the default composition? You can undo this.', 'Reset'))) return;
    app.store.load(S.defaultComposition(), true);
    GS.ui.status('Composition reset');
  };

  /* Replace the palette (from paste, image extraction...). Mesh points are kept where possible. */
  app.applyColors = (list) => {
    upd((c) => {
      const old = c.gradient.stops;
      const stops = S.defaultStops(list.slice(0, GS.MAX_STOPS));
      stops.forEach((s, i) => {
        if (old[i]) Object.assign(s, { x: old[i].x, y: old[i].y });
      });
      c.gradient.stops = stops;
      if (c.palette.autoAccent) RZ.applyAccents(c, GS.random.newSeed(), sampleBg);
    });
    app.store.selectStop(app.store.comp.gradient.stops[0].id);
  };

  app.setSize = (w, h) => {
    upd((c) => {
      c.canvas.width = S.clamp(Math.round(w), 16, S.MAX_DIM);
      c.canvas.height = S.clamp(Math.round(h), 16, S.MAX_DIM);
    });
    GS.ui.status(`Canvas ${w} × ${h}`);
  };

  app.loadPreset = (comp, name) => {
    app.store.load(comp, true);
    const sps = app.store.comp.splatters;
    app.store.select(sps.length ? 'splatter' : 'gradient', sps.length ? sps[sps.length - 1].id : null);
    GS.ui.status('Loaded preset: ' + name);
  };

  app.savePreset = async () => {
    const name = await GS.dialogs.prompt('Save preset', 'Name for this preset (stored in this browser; use “Save composition JSON” for a file).', 'My preset');
    if (!name) return;
    app.store.commit();
    const list = GS.storage.presets().filter((p) => p.name !== name);
    list.push({ name, comp: JSON.parse(JSON.stringify(app.store.comp)) });
    GS.storage.savePresets(list);
    GS.ui.toast('Preset saved: ' + name);
  };

  app.saveJSON = () => {
    app.store.commit();
    const blob = new Blob([JSON.stringify(app.store.comp, null, 2)], { type: 'application/json' });
    GS.exporter.download(blob, `composition_${GS.exporter.stamp()}.json`);
  };

  app.loadJSONFile = async (file) => {
    try {
      const data = JSON.parse(await file.text());
      app.store.load(data.comp && data.comp.gradient ? data.comp : data);
      GS.ui.toast('Loaded ' + file.name);
    } catch (e) {
      GS.ui.toast('That file is not a valid composition JSON.');
    }
  };

  app.openJSON = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => input.files[0] && app.loadJSONFile(input.files[0]);
    input.click();
  };

  /* Drop images (color extraction) or JSON (composition) anywhere; paste images or HEX lists. */
  function installDropPaste() {
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      depth++;
      document.body.classList.add('drag-over');
    });
    window.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) document.body.classList.remove('drag-over');
    });
    window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      document.body.classList.remove('drag-over');
      const files = [...e.dataTransfer.files];
      const img = files.find((f) => f.type.startsWith('image/'));
      const json = files.find((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
      if (img) GS.extractDialog.open(img);
      else if (json) app.loadJSONFile(json);
    });
    document.addEventListener('paste', (e) => {
      if (document.querySelector('.modal-back') || GS.shortcuts.isTyping(document.activeElement)) return;
      const items = [...(e.clipboardData ? e.clipboardData.items : [])];
      const img = items.find((i) => i.type.startsWith('image/'));
      if (img) {
        e.preventDefault();
        return GS.extractDialog.open(img.getAsFile());
      }
      const text = e.clipboardData && e.clipboardData.getData('text');
      const hexes = GS.color.parseHexList(text);
      if (hexes.length) {
        e.preventDefault();
        app.applyColors(hexes);
        GS.ui.toast('Pasted ' + Math.min(hexes.length, GS.MAX_STOPS) + ' colors');
      }
    });
  }

  function init() {
    try {
      GS.gl.get();
    } catch (e) {
      const el = document.getElementById('glError');
      el.style.display = 'block';
      el.textContent = 'Gradient Studio needs WebGL2, which is unavailable here: ' + e.message + ' Try a current Chrome, Edge or Firefox with hardware acceleration enabled.';
      document.getElementById('canvasWrap').style.display = 'none';
      return;
    }
    const saved = GS.storage.session();
    let comp;
    try {
      comp = saved ? S.normalize(saved) : S.normalize(RZ.BUILTIN[0].comp);
    } catch (e) {
      comp = S.defaultComposition();
    }
    app.store = new GS.Store(comp);
    app.canvas = new GS.CanvasView(app.store);
    app.toolbar = new GS.Toolbar(app.store, document.getElementById('topbar'));
    app.left = new GS.LeftPanel(app.store, document.getElementById('leftPanel'));
    app.right = new GS.RightPanel(app.store, document.getElementById('rightPanel'));
    GS.shortcuts.install();
    installDropPaste();
    window.addEventListener('beforeunload', () => {
      app.store.commit();
      GS.storage.writeJSON(GS.storage.KEYS.session, app.store.comp);
    });
    app.canvas.layout();
    app.canvas.invalidate();
    GS.ui.status(saved ? 'Restored your last session' : 'Ready. Press ? for keyboard shortcuts');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window.GS = window.GS || {});
