/*
 * WebGL2 renderer: scene -> bright pass -> two blurs -> composite.
 * draw(state) depends only on what it is given, so a fixed list of states
 * always gives the same frames.
 */
(function (root) {
  const POST_KEYS = ['bloom', 'grain', 'aberration', 'vignette', 'saturation'];
  const GAIN = { key: 2, left: 3.5, right: 3.5, back: 3 };   // hex colours stop at 1, lights don't
  const MAX_PIXELS = 1920 * 1080;

  const toLinear = (hex) => [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });

  class Renderer {
    constructor(canvas, eras) {
      const gl = canvas.getContext('webgl2', {
        antialias: false, alpha: false, powerPreference: 'high-performance'
      });
      if (!gl) throw new Error('WebGL2 is not available');
      this.canvas = canvas;
      this.gl = gl;
      this.eras = eras;
      this.quality = 1;
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
      canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.init(); });
      this.init();
    }

    init() {
      const gl = this.gl;
      this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.scenes = {};
      for (const era of this.eras) {
        this.scenes[era.id] = this.program(root.SHADERS.scenes[era.id]);
        this.scenes[era.id].palette = new Float32Array(era.palette.flatMap(toLinear));
      }
      this.bright = this.program(root.SHADERS.bright);
      this.blur = this.program(root.SHADERS.blur);
      this.composite = this.program(root.SHADERS.composite);

      this.audioBytes = new Uint8Array(64 * 2);
      this.audioTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.audioTex);
      this.texParams();
      this.targets = null;
      this.looks = Object.fromEntries(this.eras.map((e) => [e.id, Object.fromEntries(Object.entries(e.dancer)
        .map(([k, v]) => [k, typeof v === 'string' && v[0] === '#' ? toLinear(v) : v]))]));
      if (this.figure) this.figure.init();
    }

    addFigure(data) { this.figure = new root.Figure(this, data); }

    /* The dancer's lighting, part-way between two eras. */
    look(from, to, k) {
      const a = this.looks[from.id], b = this.looks[to.id], out = {};
      for (const key of Object.keys(b)) {
        if (key === 'style') continue;
        out[key] = b[key].length ? b[key].map((v, i) => a[key][i] + (v - a[key][i]) * k) : a[key] + (b[key] - a[key]) * k;
        if (key in GAIN) out[key] = out[key].map((v) => v * GAIN[key]);
      }
      return out;
    }

    program(fragment, vertex = root.SHADERS.vertex) {
      const gl = this.gl;
      const prog = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(prog, s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
          throw new Error(gl.getShaderInfoLog(s));
        }
      }
      gl.linkProgram(prog);
      const loc = {};
      const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) || 0;
      for (let i = 0; i < count; i++) {
        const name = gl.getActiveUniform(prog, i).name;
        loc[name.replace('[0]', '')] = gl.getUniformLocation(prog, name);
      }
      return { prog, loc };
    }

    texParams() {
      const gl = this.gl;
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    }

    target(w, h) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.texParams();
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo, w, h };
    }

    resize() {
      const c = this.canvas;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      let w = c.clientWidth * dpr, h = c.clientHeight * dpr;
      const k = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, w * h))) * this.quality;
      w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
      if (this.targets && c.width === w && c.height === h) return;
      c.width = w; c.height = h;
      if (this.targets) {
        for (const t of Object.values(this.targets)) {
          this.gl.deleteTexture(t.tex);
          this.gl.deleteFramebuffer(t.fbo);
        }
      }
      const part = (n) => [Math.max(1, Math.ceil(w / n)), Math.max(1, Math.ceil(h / n))];
      this.targets = {
        scene: this.target(w, h),
        a1: this.target(...part(4)), b1: this.target(...part(4)),
        a2: this.target(...part(12)), b2: this.target(...part(12))
      };
    }

    pass(program, target, uniforms, textures) {
      const gl = this.gl, { prog, loc } = program;
      const w = target ? target.w : this.canvas.width, h = target ? target.h : this.canvas.height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(prog);
      gl.uniform2f(loc.uRes, w, h);
      for (const [name, v] of Object.entries(uniforms)) {
        if (!loc[name]) continue;
        if (v.length === 2) gl.uniform2f(loc[name], v[0], v[1]);
        else if (v.length) gl.uniform3fv(loc[name], v);
        else gl.uniform1f(loc[name], v);
      }
      Object.entries(textures).forEach(([name, tex], i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (loc[name]) gl.uniform1i(loc[name], i);
      });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /* s: { from, to, fade, time, travel, flash, waveform, features, pose, show } */
    draw(s) {
      if (this.lost) return;
      this.resize();
      const gl = this.gl, f = s.features, T = this.targets;

      for (let i = 0; i < 64; i++) {
        this.audioBytes[i] = f.spectrum[i] * 255;
        const w = s.waveform ? s.waveform[Math.floor(i * s.waveform.length / 64)] : 0;
        this.audioBytes[64 + i] = Math.min(255, Math.max(0, w * 127 + 128));
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.audioTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 64, 2, 0, gl.RED, gl.UNSIGNED_BYTE, this.audioBytes);

      const common = {
        uTime: s.time, uTravel: s.travel, uFlash: s.flash, uBass: f.bass, uMid: f.mid,
        uTreble: f.treble, uLevel: f.level, uKick: f.kick, uBeat: f.beatPhase, uCentroid: f.centroid
      };
      const scene = (era, fade) => {
        const p = this.scenes[era.id];
        this.pass(p, T.scene, { ...common, uFade: fade, uPal: p.palette }, { uAudio: this.audioTex });
      };
      gl.disable(gl.BLEND);
      if (s.fade < 1) {
        scene(s.from, 1);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        scene(s.to, s.fade);
        gl.disable(gl.BLEND);
      } else {
        scene(s.to, 1);
      }

      if (this.figure && s.pose && s.show > 0) {
        this.figure.draw(T.scene, s.pose, this.look(s.from, s.to, Math.min(1, s.fade)), s);
      }

      this.pass(this.bright, T.a1, {}, { uTex: T.scene.tex });
      this.pass(this.blur, T.b1, { uDir: [1, 0] }, { uTex: T.a1.tex });
      this.pass(this.blur, T.a1, { uDir: [0, 1] }, { uTex: T.b1.tex });
      this.pass(this.blur, T.b2, { uDir: [1, 0] }, { uTex: T.a1.tex });
      this.pass(this.blur, T.a2, { uDir: [0, 1] }, { uTex: T.b2.tex });
      this.pass(this.blur, T.b2, { uDir: [2, 0] }, { uTex: T.a2.tex });
      this.pass(this.blur, T.a2, { uDir: [0, 2] }, { uTex: T.b2.tex });

      const post = {};
      for (const k of POST_KEYS) {
        const a = s.from.post[k], b = s.to.post[k];
        post['u' + k[0].toUpperCase() + k.slice(1)] = a + (b - a) * Math.min(1, s.fade);
      }
      this.pass(this.composite, null, { ...post, uTime: s.time, uKick: f.kick },
        { uTex: T.scene.tex, uBloomTex: T.a1.tex, uWideTex: T.a2.tex });
    }
  }

  root.Renderer = Renderer;
})(window);
