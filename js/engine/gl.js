/* Minimal WebGL2 helper: one shared offscreen context that renders full-screen shaders
   at any resolution and hands the pixels back as a 2D canvas. */
(function (GS) {
  'use strict';

  const VERT = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

  /* Shared GLSL: hashing and value noise used by every shader. */
  const NOISE_GLSL = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.13;
    a *= 0.5;
  }
  return s / 0.96875;
}
`;

  class GLContext {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 4;
      this.canvas.height = 4;
      const opts = { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, alpha: true };
      this.gl = this.canvas.getContext('webgl2', opts);
      if (!this.gl) throw new Error('WebGL2 is not available in this browser.');
      const gl = this.gl;
      this.maxSize = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0]);
      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      this.programs = {};
    }

    compile(name, fragSrc) {
      const gl = this.gl;
      const make = (type, src) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          const log = gl.getShaderInfoLog(sh);
          throw new Error(name + ' shader error: ' + log);
        }
        return sh;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, make(gl.FRAGMENT_SHADER, fragSrc.replace('//NOISE', NOISE_GLSL)));
      gl.bindAttribLocation(prog, 0, 'a_pos');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(name + ' link error: ' + gl.getProgramInfoLog(prog));
      const uniforms = {};
      const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(prog, i);
        const key = info.name.replace(/\[0\]$/, '');
        uniforms[key] = gl.getUniformLocation(prog, info.name);
      }
      this.programs[name] = { prog, uniforms };
    }

    /* Run program `name` at w×h; setUniforms(gl, u) fills its uniforms. Returns a new
       2D canvas (or draws into `target` if given) holding the result. */
    render(name, w, h, setUniforms, target) {
      const gl = this.gl;
      const p = this.programs[name];
      if (w > this.maxSize || h > this.maxSize) throw new Error('Render size ' + w + '×' + h + ' exceeds GPU limit ' + this.maxSize);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(p.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      if (p.uniforms.u_res) gl.uniform2f(p.uniforms.u_res, w, h);
      setUniforms(gl, p.uniforms);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      const out = target || document.createElement('canvas');
      if (out.width !== w || out.height !== h) {
        out.width = w;
        out.height = h;
      }
      const ctx = out.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(this.canvas, 0, 0);
      return out;
    }
  }

  let shared = null;
  GS.gl = {
    get() {
      if (!shared) {
        shared = new GLContext();
        GS.shaders.install(shared);
      }
      return shared;
    },
  };
})(window.GS = window.GS || {});
