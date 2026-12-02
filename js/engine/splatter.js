/* Spray-paint layer: geometry, GPU density field and 2D droplets, drips and blobs.
   All sizes are relative to the canvas' shorter side, so a splatter looks the same at
   any output resolution, and everything random derives from the splatter's seed. */
(function (GS) {
  'use strict';
  const TAU = Math.PI * 2;

  function extentFactor(sp) {
    return (1.25 + sp.scatter * 1.6) * (1 + sp.irregularity * 0.45) * (sp.blobs > 0 ? 1.08 : 1);
  }

  /* World-space geometry of a splatter on a W×H canvas (pixels). */
  function geometry(sp, W, H) {
    const U = Math.min(W, H);
    const R = sp.size * U;
    const rot = (sp.rotation * Math.PI) / 180;
    const ext = extentFactor(sp);
    const a = ext * R * sp.stretchX;
    const b = ext * R * sp.stretchY;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const hw = Math.sqrt(a * a * c * c + b * b * s * s);
    const hh = Math.sqrt(a * a * s * s + b * b * c * c);
    const drip = sp.drips > 0 ? R * (0.7 + 2.2 * sp.drips) : 0;
    return {
      cx: sp.x * W, cy: sp.y * H, R, rot, U, unit: U / 1080,
      left: -hw, right: hw, top: -hh, bottom: Math.max(hh, hh * 0.6 + drip),
      /* Handle box: the visible body, not the faint outer particles. */
      boxW: Math.sqrt(Math.pow(R * sp.stretchX * c, 2) + Math.pow(R * sp.stretchY * s, 2)) * 1.15,
      boxH: Math.sqrt(Math.pow(R * sp.stretchX * s, 2) + Math.pow(R * sp.stretchY * c, 2)) * 1.15,
    };
  }

  /* Local (unrotated, unstretched) offset -> world offset. */
  function toWorld(g, sp, lx, ly) {
    const x = lx * sp.stretchX;
    const y = ly * sp.stretchY;
    const c = Math.cos(g.rot);
    const s = Math.sin(g.rot);
    return [c * x - s * y, s * x + c * y];
  }

  function seedVec(seed) {
    return [(seed % 997) * 0.7131 + 3.1, (Math.floor(seed / 997) % 997) * 0.5193 + 7.7];
  }

  /* Draws droplets, blobs and drips into ctx, whose transform maps world offsets
     (relative to the splatter center, in pixels) into the sprite. */
  function drawParticles(ctx, sp, g) {
    const R = g.R;
    const r = GS.random.rng((sp.seed * 7 + 13) >>> 0);
    const lobe = GS.random.periodicNoise(sp.seed + 99, 3, 3);
    const ext = 1.25 + sp.scatter * 1.6;
    const pPx = Math.max(0.35, sp.particleSize * g.unit);
    ctx.fillStyle = sp.color;
    const rRef = sp.size * 1080;
    const ring = Math.PI * rRef * rRef * Math.max(0.3, ext * ext - 0.6);
    const pRef = Math.PI * Math.pow(sp.particleSize * 1.2, 2);
    const count = Math.min(16000, Math.round((ring / pRef) * 0.02 * (0.2 + sp.density) * (0.4 + sp.scatter)));
    const buckets = [[], [], [], []];
    for (let i = 0; i < count; i++) {
      const th = r.range(0, TAU);
      const t = 0.55 + -Math.log(1 - r.next() * 0.999) * (0.16 + 0.42 * sp.scatter);
      const size = pPx * Math.exp(r.gauss() * 0.45) * (t > 1 ? Math.max(0.55, 1 - 0.3 * (t - 1)) : 1);
      const alphaB = r.int(0, 3);
      if (t > ext * 1.05) continue;
      const rb = 1 + sp.irregularity * 0.6 * lobe(th / TAU);
      const w = toWorld(g, sp, Math.cos(th) * t * rb * R, Math.sin(th) * t * rb * R);
      buckets[alphaB].push(w[0], w[1], size);
    }
    const alphas = [0.45, 0.65, 0.85, 1];
    buckets.forEach((b, bi) => {
      ctx.globalAlpha = alphas[bi];
      ctx.beginPath();
      for (let i = 0; i < b.length; i += 3) {
        ctx.moveTo(b[i] + b[i + 2], b[i + 1]);
        ctx.arc(b[i], b[i + 1], b[i + 2], 0, TAU);
      }
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (sp.blobs > 0) drawBlobs(ctx, sp, g, r, lobe, ext, pPx);
    if (sp.drips > 0) drawDrips(ctx, sp, g, r, lobe);
  }

  function blobPath(ctx, x, y, rad, r) {
    const n = 14;
    const offs = [];
    for (let i = 0; i < n; i++) offs.push(1 + r.range(-0.22, 0.22));
    ctx.moveTo(x + rad * offs[0], y);
    for (let i = 1; i <= n; i++) {
      const a0 = ((i - 0.5) / n) * TAU;
      const a1 = (i / n) * TAU;
      const k = offs[i % n];
      ctx.quadraticCurveTo(x + Math.cos(a0) * rad * 1.05 * k, y + Math.sin(a0) * rad * 1.05 * k, x + Math.cos(a1) * rad * k, y + Math.sin(a1) * rad * k);
    }
    ctx.closePath();
  }

  function drawBlobs(ctx, sp, g, r, lobe, ext, pPx) {
    const R = g.R;
    const n = Math.round(sp.blobs * 22 * (0.6 + sp.scatter * 0.6));
    /* Separate paths per shape kind so overlapping shapes never cancel out. */
    const blobs = new Path2D();
    const tails = new Path2D();
    const sats = new Path2D();
    for (let i = 0; i < n; i++) {
      const th = r.range(0, TAU);
      const t = r.range(0.8, ext * 1.02);
      const rb = 1 + sp.irregularity * 0.6 * lobe(th / TAU);
      const [x, y] = toWorld(g, sp, Math.cos(th) * t * rb * R, Math.sin(th) * t * rb * R);
      const rad = R * r.range(0.01, 0.045) * (0.6 + sp.blobs) * (t < 1.1 ? 1.3 : 1);
      blobPath(blobs, x, y, rad, r);
      /* Radial streak: the tear-drop tail that splashes leave. */
      if (r.chance(0.55)) {
        const len = rad * r.range(1.8, 4.5);
        const ang = Math.atan2(y, x) + r.range(-0.25, 0.25);
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        const wv = rad * 0.55;
        tails.moveTo(x - uy * wv, y + ux * wv);
        tails.quadraticCurveTo(x + ux * len * 0.6 - uy * wv * 0.3, y + uy * len * 0.6 + ux * wv * 0.3, x + ux * len, y + uy * len);
        tails.quadraticCurveTo(x + ux * len * 0.6 + uy * wv * 0.3, y + uy * len * 0.6 - ux * wv * 0.3, x + uy * wv, y - ux * wv);
        tails.closePath();
      }
      const satCount = r.int(2, 6);
      for (let k = 0; k < satCount; k++) {
        const d = rad * r.range(1.5, 4);
        const a = r.range(0, TAU);
        const sr = Math.max(pPx * 0.6, rad * r.range(0.08, 0.25));
        sats.moveTo(x + Math.cos(a) * d + sr, y + Math.sin(a) * d);
        sats.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, sr, 0, TAU);
      }
    }
    ctx.fill(blobs);
    ctx.fill(tails);
    ctx.fill(sats);
  }

  function drawDrips(ctx, sp, g, r, lobe) {
    const R = g.R;
    const n = Math.max(1, Math.round(1 + sp.drips * 6));
    const c = Math.cos(-g.rot);
    const s = Math.sin(-g.rot);
    const body = new Path2D();
    const dots = new Path2D();
    for (let i = 0; i < n; i++) {
      /* Pick a downward world direction, map it back to local space to find the edge. */
      const phi = r.range(0.2, Math.PI - 0.2);
      let lx = (c * Math.cos(phi) - s * Math.sin(phi)) / sp.stretchX;
      let ly = (s * Math.cos(phi) + c * Math.sin(phi)) / sp.stretchY;
      const ll = Math.hypot(lx, ly) || 1;
      lx /= ll;
      ly /= ll;
      const th = Math.atan2(ly, lx);
      const rb = 1 + sp.irregularity * 0.6 * lobe(((th / TAU) % 1 + 1) % 1);
      const t0 = r.range(0.5, 0.78);
      const [x, y] = toWorld(g, sp, lx * t0 * rb * R, ly * t0 * rb * R);
      const w = R * r.range(0.04, 0.095) * (0.7 + 0.6 * sp.density);
      const len = R * r.range(0.3, 0.5 + 1.5 * sp.drips);
      const wob = w * r.range(-0.4, 0.4);
      const tip = w * 0.7;
      body.moveTo(x - w * 0.5, y);
      body.bezierCurveTo(x - w * 0.45, y + len * 0.4, x - tip * 0.8 + wob, y + len * 0.7, x - tip * 0.75 + wob, y + len);
      body.lineTo(x + tip * 0.75 + wob, y + len);
      body.bezierCurveTo(x + tip * 0.8 + wob, y + len * 0.7, x + w * 0.45, y + len * 0.4, x + w * 0.5, y);
      body.closePath();
      dots.moveTo(x + w, y);
      dots.arc(x, y, w, 0, TAU);
      dots.moveTo(x + wob + tip, y + len);
      dots.arc(x + wob, y + len, tip, 0, TAU);
    }
    ctx.fill(body);
    ctx.fill(dots);
  }

  /*
   * Render a splatter sprite. opts.clip: {x0,y0,x1,y1} world rect to restrict to (exports);
   * opts.maxSide: pixel budget (previews render big sprites at reduced resolution).
   * Returns { canvas, x, y, w, h }: draw canvas into the world rect (x, y, w, h).
   */
  function render(glc, sp, W, H, opts) {
    const o = opts || {};
    const g = geometry(sp, W, H);
    let x0 = Math.floor(g.cx + g.left) - 2;
    let y0 = Math.floor(g.cy + g.top) - 2;
    let x1 = Math.ceil(g.cx + g.right) + 2;
    let y1 = Math.ceil(g.cy + g.bottom) + 2;
    if (o.clip) {
      x0 = Math.max(x0, o.clip.x0);
      y0 = Math.max(y0, o.clip.y0);
      x1 = Math.min(x1, o.clip.x1);
      y1 = Math.min(y1, o.clip.y1);
    }
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) return null;
    const maxSide = Math.min(o.maxSide || glc.maxSize, glc.maxSize);
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * scale));
    const sh = Math.max(1, Math.round(h * scale));
    const ox = x0 - g.cx;
    const oy = y0 - g.cy;
    const rgb = GS.color.hexToRgb(sp.color);
    const seed = seedVec(sp.seed);
    const canvas = glc.render('splatter', sw, sh, (gl, u) => {
      gl.uniform2f(u.u_origin, ox, oy);
      gl.uniform1f(u.u_pxScale, sw / w);
      gl.uniform1f(u.u_R, g.R);
      gl.uniform1f(u.u_rot, g.rot);
      gl.uniform2f(u.u_stretch, sp.stretchX, sp.stretchY);
      gl.uniform2f(u.u_seed, seed[0], seed[1]);
      gl.uniform1f(u.u_irreg, sp.irregularity);
      gl.uniform1f(u.u_soft, sp.softness);
      gl.uniform1f(u.u_density, sp.density);
      gl.uniform1f(u.u_particle, Math.max(0.5, sp.particleSize * g.unit));
      gl.uniform1f(u.u_scatter, sp.scatter);
      gl.uniform3f(u.u_color, rgb[0], rgb[1], rgb[2]);
    }, o.target);
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.setTransform(sw / w, 0, 0, sh / h, -ox * (sw / w), -oy * (sh / h));
    drawParticles(ctx, sp, g);
    ctx.restore();
    return { canvas, x: x0, y: y0, w, h };
  }

  /* Hit test in world pixels: inside the splatter's body ellipse. */
  function hitTest(sp, W, H, px, py) {
    const g = geometry(sp, W, H);
    const dx = px - g.cx;
    const dy = py - g.cy;
    const c = Math.cos(-g.rot);
    const s = Math.sin(-g.rot);
    const lx = (c * dx - s * dy) / (sp.stretchX * g.R);
    const ly = (s * dx + c * dy) / (sp.stretchY * g.R);
    return lx * lx + ly * ly <= 1.2;
  }

  GS.splatter = { geometry, render, hitTest, toWorld };
})(window.GS = window.GS || {});
