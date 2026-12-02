/* Center stage: fitted live preview plus an SVG overlay for direct manipulation of
   splatters (move / resize / rotate) and gradient points. */
(function (GS) {
  'use strict';
  const PREVIEW_MAX = 2560;
  const D2R = Math.PI / 180;

  class CanvasView {
    constructor(store) {
      this.store = store;
      this.canvas = document.getElementById('preview');
      this.ctx = this.canvas.getContext('2d');
      this.overlay = document.getElementById('overlay');
      this.wrap = document.getElementById('canvasWrap');
      this.viewport = document.getElementById('viewport');
      this.info = document.getElementById('stageInfo');
      this.renderer = new GS.Renderer({ cache: true, maxSprite: 3072 });
      this.disp = { w: 1, h: 1 };
      this.drag = null;
      this.pending = false;
      new ResizeObserver(() => this.layout()).observe(this.viewport);
      store.on(() => this.invalidate());
      this.bindPointer();
      document.getElementById('stageActions').appendChild(GS.ui.h('div', {
        class: 'hint',
        text: 'Drag splatters to move · corner handles resize · top knob rotates · double-click to add a splatter (or a mesh point when editing the gradient)',
      }));
    }

    previewSize() {
      const { width: W, height: H } = this.store.comp.canvas;
      const s = Math.min(1, PREVIEW_MAX / Math.max(W, H));
      return { w: Math.max(1, Math.round(W * s)), h: Math.max(1, Math.round(H * s)), s };
    }

    layout() {
      const { width: W, height: H } = this.store.comp.canvas;
      const vw = this.viewport.clientWidth - 64;
      const vh = this.viewport.clientHeight - 40;
      const k = Math.max(0.01, Math.min(vw / W, vh / H));
      this.disp = { w: Math.round(W * k), h: Math.round(H * k), k };
      this.wrap.style.width = this.disp.w + 'px';
      this.wrap.style.height = this.disp.h + 'px';
      const p = this.previewSize();
      this.info.textContent = `${W} × ${H} · fit to view ${Math.round(k * 100)}%` + (p.s < 1 ? ` · preview ${Math.round(p.s * 100)}% resolution` : '');
      this.drawHandles();
    }

    invalidate() {
      if (this.pending) return;
      this.pending = true;
      requestAnimationFrame(() => {
        this.pending = false;
        this.draw();
      });
    }

    draw() {
      const comp = this.store.comp;
      const p = this.previewSize();
      if (this.canvas.width !== p.w || this.canvas.height !== p.h) {
        this.canvas.width = p.w;
        this.canvas.height = p.h;
        this.layout();
      }
      if (this.lastSize !== comp.canvas.width + 'x' + comp.canvas.height) {
        this.lastSize = comp.canvas.width + 'x' + comp.canvas.height;
        this.layout();
      }
      const t0 = performance.now();
      try {
        this.renderer.draw(this.ctx, comp, p.w, p.h);
      } catch (e) {
        GS.ui.status('Render error: ' + e.message);
        console.error(e);
      }
      this.renderer.pruneCache(comp);
      this.wrap.classList.toggle('checker', comp.gradient.visible === false);
      document.getElementById('statusRight').textContent = `render ${Math.round(performance.now() - t0)} ms`;
      this.drawHandles();
    }

    /* Color of the rendered gradient at normalized (x, y): used for accent colors. */
    sampleBg(x, y) {
      const comp = this.store.comp;
      const p = this.previewSize();
      const g = this.renderer.gradient(comp, p.w, p.h);
      const px = Math.min(p.w - 1, Math.max(0, Math.round(x * p.w)));
      const py = Math.min(p.h - 1, Math.max(0, Math.round(y * p.h)));
      const d = g.getContext('2d').getImageData(px, py, 1, 1).data;
      return GS.color.rgbToHex([d[0] / 255, d[1] / 255, d[2] / 255]);
    }

    /* ---------- overlay ---------- */
    drawHandles() {
      const { w, h } = this.disp;
      const comp = this.store.comp;
      this.overlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
      const out = [];
      const sp = this.store.selectedSplatter();
      if (sp && sp.visible) {
        const g = GS.splatter.geometry(sp, w, h);
        const bw = g.boxW;
        const bh = g.boxH;
        const tr = `translate(${g.cx} ${g.cy}) rotate(${sp.rotation})`;
        const lw = Math.max(12, (g.R * sp.stretchX) * 1.15);
        const lh = Math.max(12, (g.R * sp.stretchY) * 1.15);
        out.push(`<g transform="${tr}">`);
        out.push(`<rect class="h-shadow" x="${-lw}" y="${-lh}" width="${lw * 2}" height="${lh * 2}"/>`);
        out.push(`<rect class="h-box" x="${-lw}" y="${-lh}" width="${lw * 2}" height="${lh * 2}"/>`);
        out.push(`<line class="h-box" x1="0" y1="${-lh}" x2="0" y2="${-lh - 22}"/>`);
        out.push(`<circle class="h-rot" data-h="rot" cx="0" cy="${-lh - 26}" r="5.5"/>`);
        [['nw', -lw, -lh], ['ne', lw, -lh], ['se', lw, lh], ['sw', -lw, lh]].forEach(([c, x, y]) => {
          out.push(`<rect class="h-corner ${c}" data-h="corner" x="${x - 5}" y="${y - 5}" width="10" height="10"/>`);
        });
        out.push(`<circle class="h-shadow" r="9"/><circle class="h-cross" r="9"/><path class="h-cross" d="M-14 0H14M0 -14V14"/>`);
        out.push('</g>');
        void bw;
        void bh;
      } else if (this.store.sel.kind === 'gradient') {
        const gr = comp.gradient;
        if (gr.type === 'mesh') {
          gr.stops.forEach((s) => {
            const sel = s.id === this.store.selStop ? ' sel' : '';
            out.push(`<circle class="h-point${sel}" data-h="stop" data-id="${s.id}" cx="${s.x * w}" cy="${s.y * h}" r="10" fill="${s.color}"/>`);
          });
        } else if (gr.type === 'linear') {
          const c = [gr.cx * w, gr.cy * h];
          const dir = [Math.cos(gr.angle * D2R), Math.sin(gr.angle * D2R)];
          const half = 0.5 * (Math.abs(w * dir[0]) + Math.abs(h * dir[1])) * gr.scale;
          const a = [c[0] - dir[0] * half, c[1] - dir[1] * half];
          const b = [c[0] + dir[0] * half, c[1] + dir[1] * half];
          out.push(`<line class="h-line" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`);
          gr.stops.forEach((s) => {
            const p = [a[0] + (b[0] - a[0]) * s.pos, a[1] + (b[1] - a[1]) * s.pos];
            const sel = s.id === this.store.selStop ? ' sel' : '';
            out.push(`<circle class="h-point${sel}" data-h="lstop" data-id="${s.id}" cx="${p[0]}" cy="${p[1]}" r="7" fill="${s.color}"/>`);
          });
          out.push(`<rect class="h-knob" data-h="center" x="${c[0] - 6}" y="${c[1] - 6}" width="12" height="12"/>`);
          out.push(`<circle class="h-knob" data-h="lin-end" data-end="1" cx="${b[0]}" cy="${b[1]}" r="6"/>`);
          out.push(`<circle class="h-knob" data-h="lin-end" data-end="0" cx="${a[0]}" cy="${a[1]}" r="6"/>`);
        } else if (gr.type === 'radial') {
          const c = [gr.cx * w, gr.cy * h];
          const R = 0.5 * Math.hypot(w, h) * gr.scale;
          out.push(`<ellipse class="h-line" cx="${c[0]}" cy="${c[1]}" rx="${R * gr.aspect}" ry="${R}"/>`);
          out.push(`<rect class="h-knob" data-h="center" x="${c[0] - 6}" y="${c[1] - 6}" width="12" height="12"/>`);
          out.push(`<circle class="h-knob" data-h="rad-edge" cx="${c[0] + R * gr.aspect}" cy="${c[1]}" r="6"/>`);
        }
      }
      this.overlay.innerHTML = out.join('');
    }

    local(e) {
      const r = this.overlay.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    hitSplatter(pt) {
      const list = this.store.comp.splatters;
      for (let i = list.length - 1; i >= 0; i--) {
        const sp = list[i];
        if (sp.visible && GS.splatter.hitTest(sp, this.disp.w, this.disp.h, pt.x, pt.y)) return sp;
      }
      return null;
    }

    bindPointer() {
      const ov = this.overlay;
      ov.addEventListener('pointerdown', (e) => this.onDown(e));
      ov.addEventListener('pointermove', (e) => this.onMove(e));
      ov.addEventListener('pointerup', (e) => this.onUp(e));
      ov.addEventListener('pointercancel', (e) => this.onUp(e));
      ov.addEventListener('dblclick', (e) => this.onDouble(e));
    }

    onDown(e) {
      if (e.button !== 0) return;
      const pt = this.local(e);
      const store = this.store;
      const target = e.target.closest ? e.target.closest('[data-h]') : null;
      const kind = target && target.getAttribute('data-h');
      const { w, h } = this.disp;
      let drag = null;
      const sp = store.selectedSplatter();
      if (kind && sp && (kind === 'corner' || kind === 'rot')) {
        const g = GS.splatter.geometry(sp, w, h);
        drag = { kind, id: sp.id, c: [g.cx, g.cy], d0: Math.hypot(pt.x - g.cx, pt.y - g.cy), size0: sp.size, rot0: sp.rotation, a0: Math.atan2(pt.y - g.cy, pt.x - g.cx) };
      } else if (kind === 'stop' || kind === 'lstop') {
        const id = target.getAttribute('data-id');
        store.selectStop(id);
        drag = { kind, id };
      } else if (kind === 'center' || kind === 'lin-end' || kind === 'rad-edge') {
        drag = { kind, end: target.getAttribute('data-end') === '1' };
      } else {
        const hit = this.hitSplatter(pt);
        if (hit) {
          if (store.sel.id !== hit.id) store.select('splatter', hit.id);
          drag = { kind: 'move', id: hit.id, off: [pt.x - hit.x * w, pt.y - hit.y * h] };
        } else {
          if (store.sel.kind !== 'gradient') store.select('gradient');
        }
      }
      if (drag) {
        this.drag = drag;
        this.overlay.setPointerCapture(e.pointerId);
        this.overlay.classList.add('dragging');
        e.preventDefault();
      }
    }

    onMove(e) {
      const pt = this.local(e);
      const d = this.drag;
      const { w, h } = this.disp;
      if (!d) {
        const over = e.target.closest && e.target.closest('[data-h]');
        this.overlay.style.cursor = over ? '' : this.hitSplatter(pt) ? 'move' : 'default';
        return;
      }
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      this.store.update((c) => {
        const g = c.gradient;
        if (d.kind === 'move') {
          const sp = c.splatters.find((s) => s.id === d.id);
          if (!sp) return;
          let x = (pt.x - d.off[0]) / w;
          let y = (pt.y - d.off[1]) / h;
          if (e.shiftKey) {
            /* Snap to center lines and thirds. */
            const snap = (v) => [0.5, 1 / 3, 2 / 3].reduce((best, s) => (Math.abs(v - s) < 0.02 ? s : best), v);
            x = snap(x);
            y = snap(y);
          }
          sp.x = clamp(x, -0.3, 1.3);
          sp.y = clamp(y, -0.3, 1.3);
        } else if (d.kind === 'corner') {
          const sp = c.splatters.find((s) => s.id === d.id);
          const dist = Math.hypot(pt.x - d.c[0], pt.y - d.c[1]);
          const p = GS.state.SPLATTER_PARAMS.size;
          sp.size = clamp(d.size0 * (dist / Math.max(1, d.d0)), p.min, p.max);
        } else if (d.kind === 'rot') {
          const sp = c.splatters.find((s) => s.id === d.id);
          let deg = d.rot0 + (Math.atan2(pt.y - d.c[1], pt.x - d.c[0]) - d.a0) / D2R;
          deg = ((deg + 540) % 360) - 180;
          if (e.shiftKey) deg = Math.round(deg / 15) * 15;
          sp.rotation = Math.round(deg);
        } else if (d.kind === 'stop') {
          const s = g.stops.find((st) => st.id === d.id);
          if (s) {
            s.x = clamp(pt.x / w, -0.2, 1.2);
            s.y = clamp(pt.y / h, -0.2, 1.2);
          }
        } else if (d.kind === 'lstop') {
          const s = g.stops.find((st) => st.id === d.id);
          const dir = [Math.cos(g.angle * D2R), Math.sin(g.angle * D2R)];
          const half = 0.5 * (Math.abs(w * dir[0]) + Math.abs(h * dir[1])) * g.scale;
          const t = ((pt.x - g.cx * w) * dir[0] + (pt.y - g.cy * h) * dir[1]) / (2 * half) + 0.5;
          if (s) s.pos = clamp(t, 0, 1);
        } else if (d.kind === 'center') {
          g.cx = clamp(pt.x / w, -0.5, 1.5);
          g.cy = clamp(pt.y / h, -0.5, 1.5);
        } else if (d.kind === 'lin-end') {
          let dx = pt.x - g.cx * w;
          let dy = pt.y - g.cy * h;
          if (!d.end) {
            dx = -dx;
            dy = -dy;
          }
          let ang = Math.atan2(dy, dx) / D2R;
          if (e.shiftKey) ang = Math.round(ang / 15) * 15;
          g.angle = Math.round(ang);
          const dir = [Math.cos(g.angle * D2R), Math.sin(g.angle * D2R)];
          const half1 = 0.5 * (Math.abs(w * dir[0]) + Math.abs(h * dir[1]));
          g.scale = clamp(Math.hypot(dx, dy) / half1, 0.1, 4);
        } else if (d.kind === 'rad-edge') {
          const R1 = 0.5 * Math.hypot(w, h) * g.aspect;
          g.scale = clamp(Math.hypot(pt.x - g.cx * w, pt.y - g.cy * h) / R1, 0.05, 4);
        }
      });
    }

    onUp(e) {
      if (!this.drag) return;
      this.drag = null;
      this.overlay.classList.remove('dragging');
      try {
        this.overlay.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* already released */
      }
      this.store.commit();
    }

    onDouble(e) {
      const pt = this.local(e);
      const store = this.store;
      if (this.hitSplatter(pt)) return;
      const g = store.comp.gradient;
      const x = pt.x / this.disp.w;
      const y = pt.y / this.disp.h;
      if (store.sel.kind === 'gradient' && g.type === 'mesh') {
        if (g.stops.length >= GS.MAX_STOPS) return GS.ui.toast('A gradient can have up to ' + GS.MAX_STOPS + ' colors.');
        const color = this.sampleBg(x, y);
        const stop = { id: GS.state.uid(), color, locked: false, pos: 0.5, x, y };
        store.update((c) => c.gradient.stops.push(stop), { immediate: true });
        store.selectStop(stop.id);
      } else {
        GS.app.addSplatter(null, { x, y });
      }
    }
  }

  GS.CanvasView = CanvasView;
})(window.GS = window.GS || {});
