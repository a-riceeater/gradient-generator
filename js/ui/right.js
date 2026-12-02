/* Right sidebar: layer list, splatter settings and grain/texture controls. */
(function (GS) {
  'use strict';
  const { h, slider, select, check, color, button, section } = GS.ui;
  const S = GS.state;
  const I = GS.icons;

  class RightPanel {
    constructor(store, root) {
      this.store = store;
      this.root = root;
      this.binds = [];
      this.sig = null;
      store.on(() => this.refresh());
      this.refresh();
    }

    upd(fn, opts) {
      this.store.update(fn, opts);
    }

    bind(el) {
      this.binds.push(el);
      return el;
    }

    refresh() {
      const sp = this.store.selectedSplatter();
      const sig = [this.store.sel.kind, sp ? sp.id : '', this.store.comp.grain.type].join('|');
      if (sig !== this.sig) {
        this.sig = sig;
        this.build();
      } else {
        this.binds.forEach((b) => b.sync());
      }
    }

    build() {
      const scroll = this.root.scrollTop;
      this.binds = [];
      this.root.innerHTML = '';
      this.root.appendChild(this.layersSection());
      this.root.appendChild(this.splatterSection());
      this.root.appendChild(this.grainSection());
      this.root.scrollTop = scroll;
    }

    /* ---------- layer list ---------- */
    layersSection() {
      const sec = section('Layers', { key: 'layers' });
      const list = h('div', { class: 'layers' });
      sec.appendChild(list);
      this.bind({ sync: () => this.renderLayers(list) }).sync();
      const actions = h('div', { class: 'btn-row' });
      const addBtn = button('Add splatter', () => {
        const items = [{ title: 'Spray presets' }].concat(
          Object.entries(S.SPLATTER_PRESETS).map(([k, p]) => ({ label: p.label, onClick: () => GS.app.addSplatter(k) }))
        );
        GS.ui.menu(addBtn, items);
      }, { icon: 'plus', title: 'Add a spray paint layer (N)' });
      actions.appendChild(addBtn);
      sec.appendChild(actions);
      const sp = this.store.selectedSplatter();
      if (sp) {
        const ops = h('div', { class: 'btn-row' }, [
          button('', () => GS.app.duplicateSplatter(), { icon: 'copy', cls: 'icon', title: 'Duplicate (Ctrl+D)' }),
          button('', () => GS.app.moveSplatter(1), { icon: 'up', cls: 'icon', title: 'Move up (])' }),
          button('', () => GS.app.moveSplatter(-1), { icon: 'down', cls: 'icon', title: 'Move down ([)' }),
          button('', () => GS.app.deleteSplatter(), { icon: 'trash', cls: 'icon danger', title: 'Delete (Del)' }),
        ]);
        sec.appendChild(ops);
      }
      return sec;
    }

    renderLayers(list) {
      const store = this.store;
      const comp = store.comp;
      /* Only rebuild when something visible changed, so clicks and double-clicks survive. */
      const sig = JSON.stringify([store.sel, comp.splatters.map((s) => [s.id, s.name, s.color, s.visible, s.locked]),
        comp.grain.enabled, comp.gradient.visible, comp.gradient.stops.map((s) => [s.color, s.pos])]);
      if (list.dataset.sig === sig) return;
      list.dataset.sig = sig;
      list.innerHTML = '';
      const rows = comp.splatters.slice().reverse();
      rows.forEach((sp) => {
        const sel = store.sel.kind === 'splatter' && store.sel.id === sp.id;
        const eye = h('button', { class: 'ibtn', title: sp.visible ? 'Hide (H)' : 'Show (H)', html: sp.visible ? I.eye : I.eyeOff });
        const lock = h('button', { class: 'ibtn' + (sp.locked ? '' : ' off'), title: sp.locked ? 'Locked: kept as-is when randomizing' : 'Lock to keep this layer when randomizing', html: sp.locked ? I.lock : I.unlock });
        const name = h('span', { class: 'name', text: sp.name });
        const row = h('div', { class: 'layer' + (sel ? ' sel' : '') + (sp.visible ? '' : ' hidden'), draggable: 'true' }, [
          h('span', { class: 'dot', style: { background: sp.color } }), name, lock, eye,
        ]);
        row.addEventListener('click', () => store.select('splatter', sp.id));
        eye.addEventListener('click', (e) => {
          e.stopPropagation();
          this.upd((c) => (c.splatters.find((s) => s.id === sp.id).visible = !sp.visible), { immediate: true });
        });
        lock.addEventListener('click', (e) => {
          e.stopPropagation();
          this.upd((c) => (c.splatters.find((s) => s.id === sp.id).locked = !sp.locked), { immediate: true });
        });
        name.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          this.rename(sp);
        });
        this.dragRow(row, sp.id);
        list.appendChild(row);
      });
      if (!rows.length) list.appendChild(h('p', { class: 'hint', text: 'No spray layers yet. Add one below or double-click the canvas.' }));
      list.appendChild(h('div', { class: 'layer-divider' }));
      const gr = comp.grain;
      const gEye = h('button', { class: 'ibtn', title: gr.enabled ? 'Disable grain (G)' : 'Enable grain (G)', html: gr.enabled ? I.eye : I.eyeOff });
      gEye.addEventListener('click', (e) => {
        e.stopPropagation();
        this.upd((c) => (c.grain.enabled = !c.grain.enabled), { immediate: true });
      });
      const grainRow = h('div', { class: 'layer' + (store.sel.kind === 'grain' ? ' sel' : '') + (gr.enabled ? '' : ' hidden') }, [
        h('span', { class: 'dot', style: { background: 'repeating-conic-gradient(#888 0 25%, #555 0 50%) 0 0 / 4px 4px' } }),
        h('span', { class: 'name', text: 'Grain texture' }), gEye,
      ]);
      grainRow.addEventListener('click', () => {
        store.select('grain');
        const s = this.root.querySelector('details[data-key="grain"]');
        if (s) {
          s.open = true;
          s.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
      list.appendChild(grainRow);
      const g = comp.gradient;
      const stops = g.stops.slice().sort((a, b) => a.pos - b.pos);
      const gradEye = h('button', { class: 'ibtn', title: g.visible === false ? 'Show gradient' : 'Hide gradient (preview splatters on transparency)', html: g.visible === false ? I.eyeOff : I.eye });
      gradEye.addEventListener('click', (e) => {
        e.stopPropagation();
        this.upd((c) => (c.gradient.visible = c.gradient.visible === false), { immediate: true });
      });
      const gradRow = h('div', { class: 'layer' + (store.sel.kind === 'gradient' ? ' sel' : '') + (g.visible === false ? ' hidden' : '') }, [
        h('span', { class: 'dot', style: { background: stops.length > 1 ? `linear-gradient(135deg, ${stops.map((s) => s.color).join(', ')})` : stops[0].color } }),
        h('span', { class: 'name', text: 'Gradient' }), gradEye,
      ]);
      gradRow.addEventListener('click', () => store.select('gradient'));
      list.appendChild(gradRow);
    }

    /* Drag rows to reorder spray layers (list is shown top layer first). */
    dragRow(row, id) {
      row.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/x-splatter', id);
        e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('text/x-splatter')) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        const before = e.clientY < r.top + r.height / 2;
        row.classList.toggle('drop-before', before);
        row.classList.toggle('drop-after', !before);
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = e.dataTransfer.getData('text/x-splatter');
        const before = row.classList.contains('drop-before');
        row.classList.remove('drop-before', 'drop-after');
        if (!from || from === id) return;
        this.upd((c) => {
          const list = c.splatters;
          const item = list.splice(list.findIndex((s) => s.id === from), 1)[0];
          let idx = list.findIndex((s) => s.id === id);
          /* Visual "before" (above) means higher in the stack: after it in the array. */
          if (before) idx += 1;
          list.splice(idx, 0, item);
        }, { immediate: true });
      });
    }

    async rename(sp) {
      const name = await GS.dialogs.prompt('Rename layer', 'Layer name', sp.name);
      if (name) this.upd((c) => (c.splatters.find((s) => s.id === sp.id).name = name.slice(0, 60)), { immediate: true });
    }

    /* ---------- splatter settings ---------- */
    splatterSection() {
      const sp0 = this.store.selectedSplatter();
      const sec = section('Spray settings', { key: 'spray' });
      if (!sp0) {
        sec.appendChild(h('p', { class: 'hint', text: 'Select a spray layer in the list or on the canvas to edit it.' }));
        return sec;
      }
      const id = sp0.id;
      const sp = () => this.store.comp.splatters.find((s) => s.id === id) || sp0;
      const set = (k) => (v) => this.upd((c) => {
        const s = c.splatters.find((x) => x.id === id);
        if (s) s[k] = v;
      });
      const P = S.SPLATTER_PARAMS;
      const sl = (k, extra) => this.bind(slider(Object.assign({}, P[k], { get: () => sp()[k], set: set(k) }, extra || {})));

      sec.appendChild(this.bind(select({
        label: 'Preset',
        options: Object.entries(S.SPLATTER_PRESETS).map(([k, p]) => [k, p.label]).concat([['custom', 'Custom']]),
        get: () => sp().preset || 'custom',
        set: (v) => {
          if (!S.SPLATTER_PRESETS[v]) return;
          this.upd((c) => Object.assign(c.splatters.find((x) => x.id === id), S.stripLabel(S.SPLATTER_PRESETS[v]), { preset: v }));
        },
      })));
      const auto = button('Auto', () => GS.app.autoColor(id), { cls: 'small', title: 'Pick a color that complements the background' });
      sec.appendChild(this.bind(color({ label: 'Color', get: () => sp().color, set: set('color'), extra: [auto] })));
      ['size', 'opacity', 'density', 'particleSize', 'softness', 'scatter', 'irregularity'].forEach((k) => {
        const el = sl(k);
        /* Any manual tweak of the shape turns the preset label into "Custom". */
        if (k !== 'size' && k !== 'opacity') el.querySelector('input[type=range]').addEventListener('input', () => {
          if (sp().preset !== 'custom') this.store.comp.splatters.find((x) => x.id === id).preset = 'custom';
        });
        sec.appendChild(el);
      });

      const tr = section('Transform', { sub: true, key: 'spray-transform', open: false });
      tr.appendChild(sl('rotation'));
      tr.appendChild(sl('stretchX'));
      tr.appendChild(sl('stretchY'));
      tr.appendChild(this.bind(slider({ label: 'Position X', min: -0.3, max: 1.3, step: 0.001, pct: true, get: () => sp().x, set: set('x') })));
      tr.appendChild(this.bind(slider({ label: 'Position Y', min: -0.3, max: 1.3, step: 0.001, pct: true, get: () => sp().y, set: set('y') })));
      sec.appendChild(tr);

      const fx = section('Drips & splatter', { sub: true, key: 'spray-fx', open: sp0.drips > 0 || sp0.blobs > 0 });
      fx.appendChild(sl('drips'));
      fx.appendChild(sl('blobs'));
      sec.appendChild(fx);

      const seedSec = section('Random seed', { sub: true, key: 'spray-seed', open: false });
      const seedIn = h('input', { type: 'number', style: { flex: 1 } });
      seedIn.addEventListener('change', () => {
        const v = Math.abs(Math.floor(+seedIn.value)) || 1;
        set('seed')(v);
        this.store.commit();
      });
      this.bind({ sync: () => document.activeElement !== seedIn && (seedIn.value = sp().seed) }).sync();
      seedSec.appendChild(h('div', { class: 'row' }, [seedIn, button('New seed', () => {
        set('seed')(GS.random.newSeed());
        this.store.commit();
      }, { icon: 'dice', cls: 'small' })]));
      sec.appendChild(seedSec);

      sec.appendChild(h('div', { class: 'btn-row' }, [
        button('Reset layer', () => GS.app.resetSplatter(id), { icon: 'reset', cls: 'small', title: 'Restore preset settings (keeps position and color)' }),
      ]));
      return sec;
    }

    /* ---------- grain ---------- */
    grainSection() {
      const sec = section('Grain & texture', { key: 'grain' });
      sec.setAttribute('data-key', 'grain');
      const gr = () => this.store.comp.grain;
      const set = (k) => (v) => this.upd((c) => (c.grain[k] = v));
      sec.appendChild(this.bind(check({ label: 'Enable grain layer', get: () => gr().enabled, set: set('enabled') })));
      sec.appendChild(this.bind(select({
        label: 'Type',
        options: Object.entries(S.GRAIN_TYPES).map(([k, v]) => [k, v.label]),
        get: () => gr().type,
        set: set('type'),
      })));
      sec.appendChild(this.bind(slider({ label: 'Intensity', min: 0, max: 1, step: 0.01, pct: true, def: 0.45, get: () => gr().intensity, set: set('intensity') })));
      sec.appendChild(this.bind(slider({ label: 'Scale', min: 0.25, max: 4, step: 0.05, def: 1, fmt: (v) => v.toFixed(2) + '×', get: () => gr().scale, set: set('scale') })));
      sec.appendChild(this.bind(slider({ label: 'Opacity', min: 0, max: 1, step: 0.01, pct: true, def: 0.5, get: () => gr().opacity, set: set('opacity') })));
      if (gr().type !== 'color') {
        sec.appendChild(this.bind(check({ label: 'Monochrome', title: 'Off: independent noise per color channel', get: () => gr().mono, set: set('mono') })));
      }
      sec.appendChild(h('div', { class: 'btn-row' }, [
        button('New seed', () => this.upd((c) => (c.grain.seed = GS.random.newSeed()), { immediate: true }), { icon: 'dice', cls: 'small' }),
        button('Reset', () => this.upd((c) => (c.grain = Object.assign(S.defaultGrain(), { seed: c.grain.seed })), { immediate: true }), { icon: 'reset', cls: 'small' }),
      ]));
      sec.appendChild(h('p', { class: 'hint', text: 'Grain exports as a transparent layer (light and dark specks) that composites with a normal blend.' }));
      return sec;
    }
  }

  GS.RightPanel = RightPanel;
})(window.GS = window.GS || {});
