/* Layer renderer and compositor. Knows nothing about the UI: give it a composition
   and a size, get canvases back. Preview instances cache layers between frames. */
(function (GS) {
  'use strict';
  const C = GS.color;
  const SPACES = { oklab: 0, oklch: 1, linear: 2, srgb: 3 };
  const TYPES = { linear: 0, radial: 1, mesh: 2, solid: 3 };
  const GRAIN = { film: 0, coarse: 1, color: 2, paper: 3 };

  function stopColor(hex, space) {
    if (space === 'linear') return C.hexToLinear(hex);
    if (space === 'srgb') return C.hexToRgb(hex);
    return C.hexToOklab(hex);
  }

  class Renderer {
    constructor(opts) {
      this.glc = GS.gl.get();
      this.caching = !!(opts && opts.cache);
      this.maxSprite = (opts && opts.maxSprite) || 0;
      this.cache = { gradient: null, grain: null, splat: new Map() };
    }

    gradient(comp, W, H) {
      const g = comp.gradient;
      const key = JSON.stringify([g, W, H]);
      if (this.caching && this.cache.gradient && this.cache.gradient.key === key) return this.cache.gradient.canvas;
      const stops = g.type === 'mesh' ? g.stops.slice() : g.stops.slice().sort((a, b) => a.pos - b.pos);
      const n = Math.min(8, stops.length);
      const cols = new Float32Array(24);
      const pts = new Float32Array(24);
      const chroma = new Float32Array(8);
      for (let i = 0; i < n; i++) {
        const c = stopColor(stops[i].color, g.interp);
        cols.set(c, i * 3);
        pts.set([stops[i].pos, stops[i].x, stops[i].y], i * 3);
        chroma[i] = C.hexToOklch(stops[i].color)[1];
      }
      const wr = GS.random.rng(g.warpSeed || 1);
      const warpOff = [wr.range(0, 200), wr.range(0, 200)];
      const target = this.caching && this.cache.gradient ? this.cache.gradient.canvas : null;
      const canvas = this.glc.render('gradient', W, H, (gl, u) => {
        gl.uniform1i(u.u_type, TYPES[g.type]);
        gl.uniform1i(u.u_count, n);
        gl.uniform3fv(u.u_col, cols);
        gl.uniform3fv(u.u_pt, pts);
        gl.uniform1fv(u.u_chroma, chroma);
        gl.uniform1f(u.u_angle, (g.angle * Math.PI) / 180);
        gl.uniform2f(u.u_center, g.cx, g.cy);
        gl.uniform1f(u.u_scale, Math.max(0.05, g.scale));
        gl.uniform1f(u.u_aspect, Math.max(0.1, g.aspect));
        gl.uniform1f(u.u_soft, g.softness);
        gl.uniform1i(u.u_space, SPACES[g.interp] || 0);
        gl.uniform1f(u.u_warp, g.type === 'solid' ? 0 : g.warp);
        gl.uniform1f(u.u_warpScale, g.warpScale);
        gl.uniform2f(u.u_warpOff, warpOff[0], warpOff[1]);
        gl.uniform1f(u.u_dither, (g.warpSeed % 1000) * 0.37);
      }, target);
      if (this.caching) this.cache.gradient = { key, canvas };
      return canvas;
    }

    grain(comp, W, H) {
      const gr = comp.grain;
      const key = JSON.stringify([gr, W, H]);
      if (this.caching && this.cache.grain && this.cache.grain.key === key) return this.cache.grain.canvas;
      const r = GS.random.rng(gr.seed || 1);
      const seed = [r.range(0, 500), r.range(0, 500)];
      const target = this.caching && this.cache.grain ? this.cache.grain.canvas : null;
      const canvas = this.glc.render('grain', W, H, (gl, u) => {
        gl.uniform1i(u.u_type, GRAIN[gr.type] || 0);
        gl.uniform1f(u.u_unit, Math.min(W, H) / 1080);
        gl.uniform1f(u.u_scale, Math.max(0.25, gr.scale));
        gl.uniform1f(u.u_intensity, gr.intensity);
        gl.uniform1f(u.u_opacity, gr.opacity);
        gl.uniform1i(u.u_mono, gr.mono && gr.type !== 'color' ? 1 : 0);
        gl.uniform2f(u.u_seed, seed[0], seed[1]);
      }, target);
      if (this.caching) this.cache.grain = { key, canvas };
      return canvas;
    }

    /* Position-independent cache key: dragging a splatter only moves its sprite. */
    splatter(sp, W, H, clip) {
      const shape = Object.assign({}, sp, { x: 0, y: 0, name: '', visible: true, locked: false });
      const fracX = sp.x * W - Math.floor(sp.x * W);
      const fracY = sp.y * H - Math.floor(sp.y * H);
      const key = JSON.stringify([shape, W, H]);
      const hit = this.caching ? this.cache.splat.get(sp.id) : null;
      if (hit && hit.key === key) {
        const g = GS.splatter.geometry(sp, W, H);
        return Object.assign({}, hit.sprite, { x: g.cx + hit.dx, y: g.cy + hit.dy });
      }
      const sprite = GS.splatter.render(this.glc, sp, W, H, { clip, maxSide: this.maxSprite || undefined });
      if (sprite && this.caching) {
        const g = GS.splatter.geometry(sp, W, H);
        this.cache.splat.set(sp.id, { key, sprite, dx: sprite.x - g.cx, dy: sprite.y - g.cy, frac: [fracX, fracY] });
      }
      return sprite;
    }

    pruneCache(comp) {
      const ids = new Set(comp.splatters.map((s) => s.id));
      for (const id of this.cache.splat.keys()) if (!ids.has(id)) this.cache.splat.delete(id);
    }

    /* Composite onto ctx. include: { gradient, splatters (true | array of ids), grain }. */
    draw(ctx, comp, W, H, include) {
      const inc = include || { gradient: true, splatters: true, grain: true };
      ctx.clearRect(0, 0, W, H);
      if (inc.gradient) ctx.drawImage(this.gradient(comp, W, H), 0, 0);
      const clip = this.caching ? null : { x0: 0, y0: 0, x1: W, y1: H };
      comp.splatters.forEach((sp) => {
        if (!sp.visible || !inc.splatters) return;
        if (Array.isArray(inc.splatters) && !inc.splatters.includes(sp.id)) return;
        const s = this.splatter(sp, W, H, clip);
        if (!s) return;
        ctx.globalAlpha = sp.opacity;
        ctx.drawImage(s.canvas, s.x, s.y, s.w, s.h);
        ctx.globalAlpha = 1;
      });
      if (inc.grain && comp.grain.enabled) ctx.drawImage(this.grain(comp, W, H), 0, 0);
    }

    /* Full-resolution single layer or composite, as a fresh canvas. */
    renderToCanvas(comp, include, W, H) {
      const w = W || comp.canvas.width;
      const h = H || comp.canvas.height;
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      this.draw(out.getContext('2d'), comp, w, h, include);
      return out;
    }
  }

  GS.Renderer = Renderer;
})(window.GS = window.GS || {});
