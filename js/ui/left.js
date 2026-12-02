/* Left sidebar: gradient settings, color palette and palette generation. */
(function (GS) {
  'use strict';
  const { h, slider, select, check, color, button, section } = GS.ui;
  const S = GS.state;

  class LeftPanel {
    constructor(store, root) {
      this.store = store;
      this.root = root;
      this.binds = [];
      this.sig = null;
      this.adjBase = null;
      store.on(() => this.refresh());
      this.refresh();
    }

    get g() {
      return this.store.comp.gradient;
    }

    upd(fn, opts) {
      this.store.update(fn, opts);
    }

    bind(el) {
      this.binds.push(el);
      return el;
    }

    refresh() {
      const g = this.g;
      const sig = [g.type, g.stops.length, this.store.selStop].join('|');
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
      this.root.appendChild(this.gradientSection());
      this.root.appendChild(this.paletteSection());
      this.root.appendChild(this.generationSection());
      this.root.appendChild(this.blendSection());
      this.root.scrollTop = scroll;
    }

    gradientSection() {
      const sec = section('Gradient', { key: 'gradient' });
      const g = () => this.g;
      sec.appendChild(this.bind(select({
        label: 'Type',
        options: [['linear', 'Linear'], ['radial', 'Radial'], ['mesh', 'Multi-point / mesh'], ['solid', 'Solid color']],
        get: () => g().type,
        set: (v) => this.upd((c) => (c.gradient.type = v)),
      })));
      const type = g().type;
      if (type === 'linear') {
        sec.appendChild(this.bind(slider({ label: 'Angle', min: -180, max: 180, step: 1, unit: '°', def: 35, get: () => g().angle, set: (v) => this.upd((c) => (c.gradient.angle = v)) })));
        sec.appendChild(this.bind(slider({ label: 'Length', min: 0.1, max: 3, step: 0.01, pct: true, def: 1, get: () => g().scale, set: (v) => this.upd((c) => (c.gradient.scale = v)) })));
      } else if (type === 'radial') {
        sec.appendChild(this.bind(slider({ label: 'Radius', min: 0.05, max: 3, step: 0.01, pct: true, def: 1, get: () => g().scale, set: (v) => this.upd((c) => (c.gradient.scale = v)) })));
        sec.appendChild(this.bind(slider({ label: 'Stretch', min: 0.2, max: 4, step: 0.01, def: 1, get: () => g().aspect, set: (v) => this.upd((c) => (c.gradient.aspect = v)) })));
      }
      if (type !== 'solid' && type !== 'mesh') {
        sec.appendChild(h('p', { class: 'hint', text: 'Drag the handles on the canvas to move the center or change ' + (type === 'linear' ? 'direction and length.' : 'the radius.') }));
      } else if (type === 'solid') {
        sec.appendChild(h('p', { class: 'hint', text: 'Solid fills the canvas with the first palette color; grain and splatters still apply.' }));
      } else if (type === 'mesh') {
        sec.appendChild(h('p', { class: 'hint', text: 'Each color is a point on the canvas: drag points to reposition, double-click empty space to add one.' }));
      }
      sec.appendChild(h('div', { class: 'btn-row' }, [
        button('Reset gradient', () => GS.app.resetGradient(), { icon: 'reset', cls: 'small', title: 'Restore default gradient settings (keeps type and colors)' }),
      ]));
      return sec;
    }

    paletteSection() {
      const sec = section('Color palette', { key: 'palette' });
      const sw = h('div', { class: 'swatches' });
      sec.appendChild(sw);
      const swatchSync = { sync: () => this.renderSwatches(sw) };
      this.bind(swatchSync).sync();

      const type = this.g.type;
      if (type === 'linear' || type === 'radial') {
        const bar = h('div', { class: 'stopbar' });
        sec.appendChild(bar);
        this.bind({ sync: () => this.renderStopbar(bar) }).sync();
      }
      sec.appendChild(this.stopEditor());

      sec.appendChild(h('div', { class: 'btn-row' }, [
        button('Generate palette', () => GS.app.randomizePalette(), { icon: 'palette', title: 'New harmonious colors for unlocked swatches (P)' }),
      ]));
      sec.appendChild(h('div', { class: 'btn-row' }, [
        button('Extract from image', () => GS.extractDialog.open(), { icon: 'image', title: 'Pick colors from an image (I)' }),
      ]));
      const paste = section('Paste HEX values', { sub: true, open: false, key: 'paste' });
      const ta = h('textarea', { rows: 3, placeholder: '#e5135f, #f47b37, 17d6c9 …' });
      paste.appendChild(ta);
      paste.appendChild(h('div', { class: 'btn-row' }, [
        button('Use these colors', () => {
          const list = GS.color.parseHexList(ta.value).slice(0, GS.MAX_STOPS);
          if (!list.length) return GS.ui.toast('No HEX colors found.');
          GS.app.applyColors(list);
          GS.ui.toast('Applied ' + list.length + ' colors');
        }, { cls: 'small' }),
        button('Copy current', () => {
          const txt = this.g.stops.map((s) => s.color).join(', ');
          ta.value = txt;
          if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
          GS.ui.toast('Palette copied');
        }, { cls: 'small' }),
      ]));
      sec.appendChild(paste);
      return sec;
    }

    renderSwatches(el) {
      const store = this.store;
      const sig = JSON.stringify([store.selStop, this.g.stops.map((s) => [s.id, s.color, s.locked])]);
      if (el.dataset.sig === sig) return;
      el.dataset.sig = sig;
      el.innerHTML = '';
      this.g.stops.forEach((s) => {
        const sw = h('div', {
          class: 'swatch' + (s.id === store.selStop ? ' sel' : '') + (s.locked ? ' locked' : ''),
          style: { background: s.color },
          title: s.color + (s.locked ? ' (locked)' : '') + '\nClick to edit · Shift+click to lock · right-click for more',
        }, [h('span', { class: 'lock', html: GS.icons.lock })]);
        sw.addEventListener('click', (e) => {
          if (e.shiftKey) return this.toggleLock(s.id);
          store.selectStop(s.id);
          if (store.sel.kind !== 'gradient') store.select('gradient');
        });
        sw.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          GS.ui.menu({ x: e.clientX, y: e.clientY }, [
            { label: s.locked ? 'Unlock color' : 'Lock color', onClick: () => this.toggleLock(s.id) },
            { label: 'Duplicate', onClick: () => this.addStop(s.color) },
            { label: 'Copy HEX', onClick: () => navigator.clipboard && navigator.clipboard.writeText(s.color) },
            'div',
            { label: 'Remove', danger: true, onClick: () => this.removeStop(s.id) },
          ]);
        });
        el.appendChild(sw);
      });
      if (this.g.stops.length < GS.MAX_STOPS) {
        el.appendChild(h('div', { class: 'swatch add', text: '+', title: 'Add a color', onclick: () => this.addStop() }));
      }
    }

    renderStopbar(bar) {
      const stops = this.g.stops.slice().sort((a, b) => a.pos - b.pos);
      bar.style.background = 'linear-gradient(to right, ' + stops.map((s) => `${s.color} ${(s.pos * 100).toFixed(1)}%`).join(', ') + ')';
      const existing = new Map([...bar.querySelectorAll('.marker')].map((m) => [m.dataset.id, m]));
      this.g.stops.forEach((s) => {
        let m = existing.get(s.id);
        if (!m) {
          m = h('div', { class: 'marker', 'data-id': s.id });
          m.addEventListener('pointerdown', (e) => this.dragMarker(e, bar, s.id));
          bar.appendChild(m);
        }
        existing.delete(s.id);
        m.style.left = s.pos * 100 + '%';
        m.style.background = s.color;
        m.classList.toggle('sel', s.id === this.store.selStop);
      });
      existing.forEach((m) => m.remove());
    }

    dragMarker(e, bar, id) {
      e.preventDefault();
      this.store.selectStop(id);
      const move = (ev) => {
        const r = bar.getBoundingClientRect();
        const t = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
        this.upd((c) => {
          const s = c.gradient.stops.find((st) => st.id === id);
          if (s) s.pos = Math.round(t * 1000) / 1000;
        });
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        this.store.commit();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    }

    stopEditor() {
      const store = this.store;
      const st = () => store.selectedStop() || this.g.stops[0];
      const box = h('div', { class: 'stop-editor' });
      const lockBtn = button('', () => this.toggleLock(st().id), { cls: 'icon', title: 'Lock this color during randomization (Shift+click a swatch)' });
      const delBtn = button('', () => this.removeStop(st().id), { cls: 'icon danger', icon: 'trash', title: 'Remove color' });
      delBtn.disabled = this.g.stops.length <= 1;
      const col = this.bind(color({
        get: () => st().color,
        set: (v) => this.upd((c) => {
          const s = c.gradient.stops.find((x) => x.id === st().id);
          if (s) s.color = v;
        }),
        extra: [h('span', { style: { flex: 1 } }), lockBtn, delBtn],
      }));
      this.bind({
        sync: () => {
          const locked = st().locked;
          lockBtn.innerHTML = GS.icons[locked ? 'lock' : 'unlock'];
          lockBtn.classList.toggle('on', locked);
        },
      }).sync();
      box.appendChild(col);
      if (this.g.type === 'linear' || this.g.type === 'radial') {
        box.appendChild(this.bind(slider({
          label: 'Position', min: 0, max: 1, step: 0.001, pct: true,
          get: () => st().pos,
          set: (v) => this.upd((c) => {
            const s = c.gradient.stops.find((x) => x.id === st().id);
            if (s) s.pos = v;
          }),
        })));
      }
      return box;
    }

    toggleLock(id) {
      this.upd((c) => {
        const s = c.gradient.stops.find((x) => x.id === id);
        if (s) s.locked = !s.locked;
      }, { immediate: true });
    }

    addStop(hex) {
      const g = this.g;
      if (g.stops.length >= GS.MAX_STOPS) return;
      const pal = this.store.comp.palette;
      let colorHex = hex;
      if (!colorHex) {
        /* Pick the generated color that differs most from the current ones. */
        const anchor = g.stops.find((s) => s.locked) || g.stops[0];
        const cands = GS.palette.generate({ count: g.stops.length + 2, style: pal.style, mood: pal.mood, saturation: pal.saturation, brightness: pal.brightness, baseHue: GS.color.hexToOklch(anchor.color)[2] }).colors;
        colorHex = cands.reduce((best, c) => {
          const d = Math.min.apply(null, g.stops.map((s) => GS.color.deltaE(s.color, c)));
          return d > best.d ? { c, d } : best;
        }, { c: cands[0], d: -1 }).c;
      }
      const r = GS.random.rng(GS.random.newSeed());
      let best = { x: 0.5, y: 0.5 };
      let bestD = -1;
      for (let i = 0; i < 30; i++) {
        const p = { x: r.range(0.08, 0.92), y: r.range(0.08, 0.92) };
        const d = Math.min.apply(null, g.stops.map((s) => Math.hypot(s.x - p.x, s.y - p.y)));
        if (d > bestD) {
          bestD = d;
          best = p;
        }
      }
      const stop = { id: S.uid(), color: colorHex, locked: false, pos: 1, x: best.x, y: best.y };
      this.upd((c) => {
        const st = c.gradient.stops;
        st.sort((a, b) => a.pos - b.pos).push(stop);
        st.forEach((s, i) => (s.pos = i / (st.length - 1)));
      }, { immediate: true });
      this.store.selectStop(stop.id);
    }

    removeStop(id) {
      if (this.g.stops.length <= 1) return;
      this.upd((c) => {
        c.gradient.stops = c.gradient.stops.filter((s) => s.id !== id);
      }, { immediate: true });
    }

    generationSection() {
      const sec = section('Palette style', { key: 'generation' });
      const pal = () => this.store.comp.palette;
      sec.appendChild(this.bind(select({
        label: 'Harmony',
        options: [['auto', 'Surprise me']].concat(Object.entries(GS.palette.STYLES).map(([k, v]) => [k, v.label])),
        get: () => pal().style,
        set: (v) => this.upd((c) => (c.palette.style = v)),
      })));
      sec.appendChild(this.bind(select({
        label: 'Mood',
        options: Object.entries(GS.palette.MOODS).map(([k, v]) => [k, v.label]),
        get: () => pal().mood,
        set: (v) => this.upd((c) => (c.palette.mood = v)),
      })));
      sec.appendChild(this.bind(slider({ label: 'Saturation', min: 0, max: 2, step: 0.01, pct: true, def: 1, get: () => pal().saturation, set: (v) => this.adjust('saturation', v) })));
      sec.appendChild(this.bind(slider({
        label: 'Brightness', min: -1, max: 1, step: 0.01, def: 0,
        fmt: (v) => (v > 0 ? '+' : '') + Math.round(v * 100),
        parse: (t) => parseFloat(t) / 100,
        get: () => pal().brightness,
        set: (v) => this.adjust('brightness', v),
      })));
      sec.appendChild(h('p', { class: 'hint', text: 'Saturation and brightness adjust the current colors live and shape newly generated palettes.' }));
      sec.appendChild(this.bind(check({
        label: 'Auto-complement splatter colors',
        title: 'When generating palettes, pick spray colors that contrast with the background',
        get: () => pal().autoAccent,
        set: (v) => this.upd((c) => (c.palette.autoAccent = v)),
      })));
      return sec;
    }

    /* Live saturation/brightness: re-derive colors from a snapshot taken at drag start. */
    adjust(key, v) {
      const now = performance.now();
      const pal = this.store.comp.palette;
      if (!this.adjBase || now - this.adjBase.t > 700) {
        this.adjBase = { colors: new Map(this.g.stops.map((s) => [s.id, s.color])), sat: pal.saturation, bri: pal.brightness };
      }
      this.adjBase.t = now;
      const base = this.adjBase;
      this.upd((c) => {
        c.palette[key] = v;
        c.gradient.stops.forEach((s) => {
          const from = base.colors.get(s.id);
          if (from) s.color = GS.palette.adjustHex(from, base.sat, base.bri, c.palette.saturation, c.palette.brightness);
        });
      });
    }

    blendSection() {
      const sec = section('Blending', { key: 'blend', open: false });
      const g = () => this.g;
      sec.appendChild(this.bind(select({
        label: 'Color mixing',
        options: [['oklab', 'OKLab (perceptual)'], ['oklch', 'OKLCH (keeps chroma)'], ['linear', 'Linear RGB (light)'], ['srgb', 'sRGB (classic)']],
        get: () => g().interp,
        set: (v) => this.upd((c) => (c.gradient.interp = v)),
      })));
      sec.appendChild(this.bind(slider({ label: 'Softness', min: 0, max: 1, step: 0.01, pct: true, def: 0.7, get: () => g().softness, set: (v) => this.upd((c) => (c.gradient.softness = v)) })));
      sec.appendChild(this.bind(slider({ label: 'Organic warp', min: 0, max: 1, step: 0.01, pct: true, def: 0.2, get: () => g().warp, set: (v) => this.upd((c) => (c.gradient.warp = v)) })));
      sec.appendChild(this.bind(slider({ label: 'Warp scale', min: 0.3, max: 5, step: 0.05, def: 1.4, get: () => g().warpScale, set: (v) => this.upd((c) => (c.gradient.warpScale = v)) })));
      sec.appendChild(h('div', { class: 'btn-row' }, [
        button('New warp seed', () => this.upd((c) => (c.gradient.warpSeed = GS.random.newSeed()), { immediate: true }), { icon: 'dice', cls: 'small' }),
      ]));
      return sec;
    }
  }

  GS.LeftPanel = LeftPanel;
})(window.GS = window.GS || {});
