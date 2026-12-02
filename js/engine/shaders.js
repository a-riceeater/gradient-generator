/* Fragment shaders for the gradient, spray-paint field and grain layers. */
(function (GS) {
  'use strict';

  const GRADIENT = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform int u_type;
uniform int u_count;
uniform vec3 u_col[8];
uniform vec3 u_pt[8];
uniform float u_chroma[8];
uniform float u_angle;
uniform vec2 u_center;
uniform float u_scale;
uniform float u_aspect;
uniform float u_soft;
uniform int u_space;
uniform float u_warp;
uniform float u_warpScale;
uniform vec2 u_warpOff;
uniform float u_dither;
out vec4 outColor;
//NOISE
vec3 oklabToLinear(vec3 c) {
  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;
  return vec3(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
             -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
             -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}
vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float ease(float f) {
  float w = max(u_soft, 0.001);
  float g = clamp((f - 0.5) / w + 0.5, 0.0, 1.0);
  float s = g * g * (3.0 - 2.0 * g);
  return mix(s, g, 0.5 * u_soft);
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x / u_res.x, 1.0 - gl_FragCoord.y / u_res.y);
  float ar = u_res.x / u_res.y;
  if (u_warp > 0.0) {
    vec2 q = vec2(uv.x * ar, uv.y) * u_warpScale + u_warpOff;
    vec2 w = vec2(fbm(q), fbm(q + vec2(5.2, 1.3))) - 0.5;
    uv += vec2(w.x / ar, w.y) * u_warp * 0.7;
  }
  vec2 p = vec2((uv.x - u_center.x) * ar, uv.y - u_center.y);
  float wts[8];
  for (int i = 0; i < 8; i++) wts[i] = 0.0;
  if (u_type == 3 || u_count == 1) {
    wts[0] = 1.0;
  } else if (u_type == 2) {
    float sig = 0.03 + 0.34 * u_soft;
    vec2 pa = vec2(uv.x * ar, uv.y);
    float d2[8];
    float dmin = 1e9;
    for (int i = 0; i < 8; i++) {
      if (i >= u_count) break;
      vec2 c = vec2(u_pt[i].y * ar, u_pt[i].z);
      d2[i] = dot(pa - c, pa - c);
      dmin = min(dmin, d2[i]);
    }
    for (int i = 0; i < 8; i++) {
      if (i >= u_count) break;
      wts[i] = exp(-(d2[i] - dmin) / (2.0 * sig * sig));
    }
  } else {
    float t;
    if (u_type == 0) {
      vec2 dir = vec2(cos(u_angle), sin(u_angle));
      float hl = 0.5 * (abs(ar * dir.x) + abs(dir.y)) * u_scale;
      t = dot(p, dir) / (2.0 * hl) + 0.5;
    } else {
      vec2 pr = vec2(p.x / u_aspect, p.y);
      float R = 0.5 * sqrt(ar * ar + 1.0) * u_scale;
      t = length(pr) / R;
    }
    if (t <= u_pt[0].x) {
      wts[0] = 1.0;
    } else if (t >= u_pt[u_count - 1].x) {
      wts[u_count - 1] = 1.0;
    } else {
      for (int i = 0; i < 7; i++) {
        if (i >= u_count - 1) break;
        float p0 = u_pt[i].x;
        float p1 = u_pt[i + 1].x;
        if (t >= p0 && t <= p1) {
          float e = ease((t - p0) / max(p1 - p0, 1e-5));
          wts[i] = 1.0 - e;
          wts[i + 1] = e;
          break;
        }
      }
    }
  }
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  float csum = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= u_count) break;
    acc += wts[i] * u_col[i];
    wsum += wts[i];
    csum += wts[i] * u_chroma[i];
  }
  acc /= max(wsum, 1e-6);
  csum /= max(wsum, 1e-6);
  vec3 rgb;
  if (u_space <= 1) {
    if (u_space == 1) {
      float c = length(acc.yz);
      if (c > 1e-5) acc.yz *= min(csum / c, 3.0);
    }
    rgb = linearToSrgb(oklabToLinear(acc));
  } else if (u_space == 2) {
    rgb = linearToSrgb(acc);
  } else {
    rgb = clamp(acc, 0.0, 1.0);
  }
  /* Triangular dither removes 8-bit banding without visible noise. */
  float n = hash12(gl_FragCoord.xy + u_dither) - hash12(gl_FragCoord.xy + u_dither + 71.37);
  outColor = vec4(clamp(rgb + n / 255.0, 0.0, 1.0), 1.0);
}`;

  /* Aerosol field: irregular, warped outline; dense core; stippled, speckled falloff. */
  const SPLATTER = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform vec2 u_origin;
uniform float u_pxScale;
uniform float u_R;
uniform float u_rot;
uniform vec2 u_stretch;
uniform vec2 u_seed;
uniform float u_irreg;
uniform float u_soft;
uniform float u_density;
uniform float u_particle;
uniform float u_scatter;
uniform vec3 u_color;
out vec4 outColor;
//NOISE
void main() {
  vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_pxScale + u_origin;
  float cr = cos(u_rot);
  float sr = sin(u_rot);
  vec2 v = vec2(cr * px.x + sr * px.y, -sr * px.x + cr * px.y) / u_stretch;
  vec2 q = v / u_R;
  vec2 wq = q + u_irreg * 0.24 * (vec2(fbm(q * 1.7 + u_seed), fbm(q * 1.7 + u_seed + 9.1)) - 0.5);
  float r = length(wq);
  float th = atan(wq.y, wq.x);
  vec2 circ = vec2(cos(th), sin(th));
  float lobes = fbm(circ * 1.1 + u_seed * 1.7) - 0.5;
  float jag = fbm(circ * 4.0 + u_seed * 2.3) - 0.5;
  float rb = 1.0 + u_irreg * (0.75 * lobes + 0.3 * jag);
  float t = r / max(rb, 0.25);
  float e = mix(14.0, 2.4, u_soft);
  float dens = 1.0 / (1.0 + pow(t / 0.82, e));
  float ext = 1.25 + u_scatter * 1.6;
  dens *= 1.0 - smoothstep(ext * 0.7, ext, t);
  dens *= 1.0 - 0.32 * smoothstep(0.35, 0.75, fbm(q * 3.2 + u_seed * 0.7));
  float cov = dens * mix(0.6, 1.7, u_density);
  float pn = vnoise(px / max(u_particle, 0.5) + u_seed * 13.0);
  float wn = hash12(floor(px) + u_seed * 7.0);
  float m = mix(pn, wn, 0.45);
  float sharp = 0.05 + 0.1 * u_soft;
  float stip = smoothstep(m - sharp, m + sharp, cov);
  float a = clamp(mix(stip, clamp(cov, 0.0, 1.0), 0.1 + 0.26 * u_soft), 0.0, 1.0);
  outColor = vec4(u_color * a, a);
}`;

  /* Grain/texture layer. Output is signed noise stored as white (lighten) or black
     (darken) with alpha, so it composites with a plain "normal" blend in any editor. */
  const GRAIN = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform int u_type;
uniform float u_unit;
uniform float u_scale;
uniform float u_intensity;
uniform float u_opacity;
uniform int u_mono;
uniform vec2 u_seed;
out vec4 outColor;
//NOISE
float sampleCell(vec2 px, float cell, vec2 off) {
  if (cell <= 1.0) return hash12(floor(px) + off);
  return vnoise(px / cell + off);
}
float grainN(vec2 px, vec2 off) {
  float s = u_scale * u_unit;
  if (u_type == 3) {
    float mottle = fbm(px / (160.0 * s) + off * 0.01) - 0.5;
    float a = 0.6;
    mat2 r1 = mat2(cos(a), sin(a), -sin(a), cos(a));
    mat2 r2 = mat2(cos(-a * 1.7), sin(-a * 1.7), -sin(-a * 1.7), cos(-a * 1.7));
    vec2 p1 = r1 * px;
    vec2 p2 = r2 * px;
    float f1 = pow(vnoise(vec2(p1.x / (45.0 * s), p1.y / (1.4 * s)) + off), 10.0);
    float f2 = pow(vnoise(vec2(p2.x / (30.0 * s), p2.y / (1.2 * s)) + off + 4.0), 10.0);
    float fine = sampleCell(px, 1.0 * s, off) + sampleCell(px, 1.0 * s, off + 3.7) - 1.0;
    return mottle * 0.6 + (f1 + f2) * 0.55 + fine * 0.3 * clamp(s, 0.2, 1.0);
  }
  float cell = u_type == 1 ? 2.6 * s : (u_type == 2 ? 1.3 * s : 1.0 * s);
  float n = sampleCell(px, cell, off) + sampleCell(px, cell, off + 11.3) + sampleCell(px, cell, off + 27.1) - 1.5;
  n /= 1.5;
  if (u_type == 1) n = 0.75 * n + 0.6 * (vnoise(px / (cell * 5.0) + off + 2.0) - 0.5);
  /* Grain cells smaller than a pixel would average out in a real downscale. */
  return n * clamp(cell, 0.2, 1.0);
}
float shape(float n) {
  float k = sign(n) * pow(abs(n), mix(1.7, 0.75, u_intensity));
  return k * (0.3 + 0.9 * u_intensity);
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  if (u_mono == 1) {
    float n = shape(grainN(px, u_seed));
    float a = clamp(abs(n) * u_opacity, 0.0, 1.0);
    vec3 col = n > 0.0 ? vec3(1.0) : vec3(0.0);
    outColor = vec4(col * a, a);
  } else {
    vec3 n = vec3(shape(grainN(px, u_seed)), shape(grainN(px, u_seed + 41.0)), shape(grainN(px, u_seed + 83.0)));
    float mx = max(max(abs(n.r), abs(n.g)), abs(n.b));
    float a = clamp(mx * u_opacity, 0.0, 1.0);
    vec3 col = clamp(0.5 + 0.5 * n / max(mx, 1e-4), 0.0, 1.0);
    outColor = vec4(col * a, a);
  }
}`;

  GS.shaders = {
    GRADIENT, SPLATTER, GRAIN,
    install(ctx) {
      ctx.compile('gradient', GRADIENT);
      ctx.compile('splatter', SPLATTER);
      ctx.compile('grain', GRAIN);
    },
  };
})(window.GS = window.GS || {});
