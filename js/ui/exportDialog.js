/* Export (single composition, multiple layers) and batch variation dialogs. */
(function (GS) {
  'use strict';
  const { h, button } = GS.ui;
  const E = GS.exporter;

  const LAYERS = [
    ['composite', 'Complete composition (flattened)'],
    ['gradient', 'Gradient background only'],
    ['splatters', 'All splatter layers (transparent)'],
    ['each', 'Each splatter separately (transparent)'],
    ['grain', 'Grain layer (transparent)'],
    ['json', 'Composition settings (.json)'],
  ];

  function prefs() {
    const p = GS.storage.prefs().export || {};
    return {
      format: p.format || 'png',
      quality: p.quality != null ? p.quality : 0.92,
      layers: Object.assign({ composite: true }, p.layers),
      folder: !!p.folder,
      prefix: p.prefix || 'gradient',
    };
  }
  const savePrefs = (p) => GS.storage.savePrefs({ export: p });

  const tick = () => new Promise((r) => setTimeout(r, 0));
  const safe = (s) => (s || 'gradient').replace(/[^a-z0-9_\-]+/gi, '_').slice(0, 60);

  /* Render the requested layers of one composition at full resolution. */
  async function renderFiles(comp, p, base, onStep) {
    const r = new GS.Renderer();
    const files = [];
    const jobs = [];
    const L = p.layers;
    const visible = comp.splatters.filter((s) => s.visible);
    if (L.composite) jobs.push({ name: 'composite', include: { gradient: true, splatters: true, grain: true }, transparent: comp.gradient.visible === false });
    if (L.gradient) jobs.push({ name: 'gradient', include: { gradient: true, forceGradient: true }, transparent: false });
    if (L.splatters && visible.length) jobs.push({ name: 'splatters', include: { splatters: true }, transparent: true });
    if (L.each) {
      comp.splatters.forEach((s, i) => {
        if (s.visible) jobs.push({ name: `splatter-${String(i + 1).padStart(2, '0')}-${safe(s.name)}`, include: { splatters: [s.id] }, transparent: true });
      });
    }
    if (L.grain && comp.grain.enabled) jobs.push({ name: 'grain', include: { grain: true }, transparent: true });
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      if (onStep) onStep(j.name, i, jobs.length);
      await tick();
      const canvas = r.renderToCanvas(comp, j.include);
      const fmt = E.formatFor(p.format, j.transparent);
      const blob = await E.canvasToBlob(canvas, fmt, p.quality);
      canvas.width = canvas.height = 0;
      files.push({ name: `${base}_${j.name}.${E.EXT[fmt]}`, blob });
    }
    if (L.json) files.push({ name: `${base}_composition.json`, blob: new Blob([JSON.stringify(comp, null, 2)], { type: 'application/json' }) });
    return files;
  }

  function layerChecks(p) {
    return h('div', { class: 'grid2' }, LAYERS.map(([k, label]) => {
      const box = h('input', { type: 'checkbox' });
      box.checked = !!p.layers[k];
      box.addEventListener('change', () => (p.layers[k] = box.checked));
      return h('label', { class: 'check' }, [box, label]);
    }));
  }

  function formatRow(p) {
    const fmt = h('select', {}, [['png', 'PNG (lossless, alpha)'], ['jpeg', 'JPEG'], ['webp', 'WebP (alpha)']].map(([v, l]) => h('option', { value: v, text: l })));
    fmt.value = p.format;
    const q = h('input', { type: 'range', min: 0.5, max: 1, step: 0.01 });
    q.value = p.quality;
    const qv = h('span', { class: 'hint', text: Math.round(p.quality * 100) + '%' });
    const qRow = h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Quality' }), q, qv]);
    const upd = () => {
      p.format = fmt.value;
      p.quality = +q.value;
      qv.textContent = Math.round(p.quality * 100) + '%';
      qRow.style.display = p.format === 'png' ? 'none' : '';
      q.style.setProperty('--p', ((p.quality - 0.5) / 0.5) * 100 + '%');
    };
    fmt.addEventListener('change', upd);
    q.addEventListener('input', upd);
    upd();
    return h('div', {}, [
      h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Format' }), fmt]),
      qRow,
      h('p', { class: 'hint', text: 'Transparent layers are saved as PNG when JPEG is selected (JPEG has no alpha).' }),
    ]);
  }

  function folderCheck(p) {
    if (!E.canPickFolder()) return null;
    const box = h('input', { type: 'checkbox' });
    box.checked = p.folder;
    box.addEventListener('change', () => (p.folder = box.checked));
    return h('label', { class: 'check', title: 'Write files straight into a folder you choose instead of downloading a ZIP' }, [box, 'Save multiple files into a folder (instead of a ZIP)']);
  }

  function open() {
    const store = GS.app.store;
    store.commit();
    const comp = JSON.parse(JSON.stringify(store.comp));
    const p = prefs();
    const prefix = h('input', { type: 'text', value: p.prefix, style: { flex: 1.3 } });
    const prog = h('div', { class: 'progress', style: { display: 'none' } }, [h('div')]);
    const msg = h('div', { class: 'hint' });
    const body = h('div', {}, [
      h('p', { class: 'hint', text: `Rendered at the full canvas size: ${comp.canvas.width} × ${comp.canvas.height} px, independent of the preview.` }),
      formatRow(p),
      h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'File name prefix' }), prefix]),
      h('div', { class: 'hint', text: 'Layers to export' }),
      layerChecks(p),
      folderCheck(p),
      prog, msg,
    ]);
    const go = button('Export', run, { cls: 'primary', icon: 'download' });
    const m = GS.dialogs.modal('Export', body, { footer: [button('Cancel', () => m.close()), go], note: 'Ctrl+E' });

    async function run() {
      p.prefix = safe(prefix.value);
      savePrefs(p);
      if (!LAYERS.some(([k]) => p.layers[k])) return GS.ui.toast('Choose at least one layer.');
      let folder = null;
      try {
        if (p.folder && E.canPickFolder()) folder = await E.pickFolder();
      } catch (e) {
        return; /* folder picker cancelled */
      }
      go.disabled = true;
      prog.style.display = '';
      const base = `${p.prefix}_${comp.canvas.width}x${comp.canvas.height}_${E.stamp()}`;
      try {
        const files = await renderFiles(comp, p, base, (name, i, n) => {
          msg.textContent = `Rendering ${name} (${i + 1}/${n})…`;
          prog.firstChild.style.width = (i / n) * 100 + '%';
        });
        prog.firstChild.style.width = '100%';
        msg.textContent = 'Saving…';
        await E.save(files, base + '.zip', folder);
        GS.ui.toast(`Exported ${files.length} file${files.length > 1 ? 's' : ''}`);
        GS.ui.status(`Exported ${files.map((f) => f.name).join(', ')}`);
        m.close();
      } catch (e) {
        console.error(e);
        msg.textContent = 'Export failed: ' + e.message;
        go.disabled = false;
      }
    }
  }

  /* ---------- batch ---------- */
  function batch() {
    const store = GS.app.store;
    store.commit();
    const base = JSON.parse(JSON.stringify(store.comp));
    const p = prefs();
    const st = { variations: [] };
    const count = h('input', { type: 'number', min: 1, max: 48, value: 8, style: { width: '80px' } });
    const mk = (label, on, title) => {
      const b = h('input', { type: 'checkbox' });
      b.checked = on;
      return { box: b, el: h('label', { class: 'check', title }, [b, label]) };
    };
    const vComp = mk('Vary composition (layout, gradient points, splatter placement)', true);
    const vPal = mk('Vary palette (unlocked colors only)', false, 'Locked colors stay fixed in every variation');
    const hasSpray = base.splatters.some((s) => s.visible);
    const vSpray = mk('Include spray layers', hasSpray, 'Off: variations are gradient + grain only (spray layers are kept but hidden)');
    vSpray.box.disabled = !hasSpray;
    if (!hasSpray) vSpray.el.style.opacity = '0.45';
    /* How varied palettes look: default keeps the current colors' lightness and saturation. */
    const moodSel = h('select', {}, Object.entries(GS.palette.MOODS).map(([k, m]) => h('option', { value: k, text: m.label })));
    moodSel.value = 'match';
    const styleSel = h('select', {}, [h('option', { value: '', text: 'Same as palette (' + (GS.palette.STYLES[base.palette.style] ? GS.palette.STYLES[base.palette.style].label : 'Surprise me') + ')' })]
      .concat([['auto', 'Surprise me']].concat(Object.entries(GS.palette.STYLES).map(([k, v]) => [k, v.label])).map(([k, l]) => h('option', { value: k, text: l }))));
    const intensity = h('input', { type: 'range', min: 0.3, max: 1.5, step: 0.05, value: 1, style: { flex: '1.3' } });
    const intensityVal = h('span', { class: 'hint', style: { width: '44px', textAlign: 'right' } });
    const paintIntensity = () => {
      intensityVal.textContent = Math.round(+intensity.value * 100) + '%';
      intensity.style.setProperty('--p', ((+intensity.value - 0.3) / 1.2) * 100 + '%');
    };
    intensity.addEventListener('input', paintIntensity);
    paintIntensity();
    const palOpts = h('div', { style: { marginLeft: '23px' } }, [
      h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Color mood' }), moodSel]),
      h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Harmony' }), styleSel]),
      h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Color intensity' }), intensity, intensityVal]),
    ]);
    const syncPalOpts = () => {
      [moodSel, styleSel, intensity].forEach((el) => (el.disabled = !vPal.box.checked));
      palOpts.style.opacity = vPal.box.checked ? '1' : '0.45';
    };
    vPal.box.addEventListener('change', syncPalOpts);
    syncPalOpts();
    const grid = h('div', { class: 'batch-grid' });
    const msg = h('div', { class: 'hint' });
    const body = h('div', {}, [
      h('p', { class: 'hint', text: 'Generate variations that share the canvas size, palette and look. Locked colors and locked spray layers stay identical in every variation.' }),
      h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Number of variations' }), count]),
      vComp.el, vPal.el, palOpts, vSpray.el,
      h('div', { class: 'btn-row' }, [button('Generate', generate, { icon: 'dice', cls: 'primary' })]),
      msg, grid,
      h('details', { class: 'sub' }, [h('summary', { text: 'Export settings for “Export all”' }), formatRow(p), layerChecks(p), folderCheck(p)]),
    ]);
    const exportAll = button('Export all', runExport, { icon: 'download' });
    exportAll.disabled = true;
    const m = GS.dialogs.modal('Batch variations', body, { wide: true, footer: [button('Close', () => m.close()), exportAll], note: 'Click a thumbnail to open it in the editor.' });

    /* Spray toggle applies to existing variations without re-rolling them. */
    const finalComp = (v) => {
      if (vSpray.box.checked) return v;
      const c = JSON.parse(JSON.stringify(v));
      c.splatters.forEach((s) => (s.visible = false));
      return c;
    };
    let thumbR = null;
    const thumbSize = () => {
      const tw = 384;
      return [tw, Math.max(1, Math.round((tw * base.canvas.height) / base.canvas.width))];
    };
    function renderGrid() {
      const [tw, th] = thumbSize();
      thumbR = thumbR || new GS.Renderer({ cache: false });
      grid.innerHTML = '';
      st.variations.forEach((v, i) => {
        const c = thumbR.renderToCanvas(finalComp(v), null, tw, th);
        const item = h('div', { class: 'batch-item', title: 'Open in editor' }, [c, h('span', { class: 'tag', text: '#' + (i + 1) })]);
        item.addEventListener('click', () => {
          store.load(finalComp(v));
          GS.ui.toast('Variation #' + (i + 1) + ' loaded (Ctrl+Z to go back)');
          m.close();
        });
        grid.appendChild(item);
      });
    }
    vSpray.box.addEventListener('change', () => st.variations.length && renderGrid());

    function generate() {
      const n = Math.max(1, Math.min(48, Math.round(+count.value) || 8));
      const r = GS.random.rng(GS.random.newSeed());
      st.variations = [];
      for (let i = 0; i < n; i++) {
        const v = JSON.parse(JSON.stringify(base));
        if (vComp.box.checked) GS.randomize.randomizeComposition(v, r.seed());
        else v.grain.seed = r.seed();
        if (vPal.box.checked) {
          GS.randomize.randomizePalette(v, r.seed(), { mood: moodSel.value, style: styleSel.value || undefined, intensity: +intensity.value });
        }
        st.variations.push(v);
      }
      renderGrid();
      exportAll.disabled = false;
      msg.textContent = n + ' variations. Export renders each one at ' + base.canvas.width + ' × ' + base.canvas.height + ' px.';
    }

    async function runExport() {
      savePrefs(p);
      if (!st.variations.length) return;
      let folder = null;
      try {
        if (p.folder && E.canPickFolder()) folder = await E.pickFolder();
      } catch (e) {
        return;
      }
      exportAll.disabled = true;
      const stamp = E.stamp();
      const all = [];
      try {
        for (let i = 0; i < st.variations.length; i++) {
          const tag = 'v' + String(i + 1).padStart(2, '0');
          msg.textContent = `Rendering variation ${i + 1} of ${st.variations.length}…`;
          const files = await renderFiles(finalComp(st.variations[i]), p, `${p.prefix}_${tag}`);
          files.forEach((f) => all.push(f));
        }
        msg.textContent = 'Saving…';
        await E.save(all, `${p.prefix}_batch_${stamp}.zip`, folder);
        msg.textContent = `Exported ${all.length} files.`;
        GS.ui.toast('Batch exported');
      } catch (e) {
        console.error(e);
        msg.textContent = 'Export failed: ' + e.message;
      }
      exportAll.disabled = false;
    }

    generate();
  }

  GS.exportDialog = { open, batch, renderFiles };
})(window.GS = window.GS || {});
