/*
 * Draws the dancer: one skinned mesh, lit to suit the era, plus its reflection
 * and shadow. It renders to its own antialiased layer, which is then laid over
 * the scene before the bloom, so the lights in the scene spill onto it.
 */
(function (root) {
  const JOINTS = 22;
  const VERTEX = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec4 aJoint;
  layout(location = 3) in vec4 aWeight;
  layout(location = 4) in float aPart;    // 0 jacket, 1 head and hands, 2 shoes, 3 trousers
  uniform vec4 uBones[${JOINTS * 3}];
  uniform vec2 uView;            // half width and half height of the picture, in uv
  uniform float uFloor, uMirror;
  out vec3 vNormal;
  out vec3 vWorld;
  out vec3 vRest;
  flat out float vPart;
  void main() {
    vec3 v = aPosition * 0.01, p = vec3(0.0), n = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      int j = int(aJoint[i]) * 3;
      vec4 a = uBones[j], b = uBones[j + 1], c = uBones[j + 2];
      p += aWeight[i] * vec3(dot(a.xyz, v) + a.w, dot(b.xyz, v) + b.w, dot(c.xyz, v) + c.w);
      n += aWeight[i] * vec3(dot(a.xyz, aNormal), dot(b.xyz, aNormal), dot(c.xyz, aNormal));
    }
    vPart = aPart;
    vRest = vec3(v.xy, aNormal.z);
    vNormal = n;
    vWorld = p;
    float y = uMirror > 0.5 ? -p.y : p.y;
    float w = 1.0 - p.z / 560.0;                        // camera 5.6 m away
    vec2 uv = vec2(p.x, y) * 0.0035 / w + vec2(0.0, uFloor - 0.03 * (1.0 / w - 1.0));
    gl_Position = vec4(uv / uView, clamp(-p.z / 400.0, -0.99, 0.99), 1.0);
  }`;

  const FRAGMENT = `#version 300 es
  precision highp float;
  in vec3 vNormal;
  in vec3 vWorld;
  in vec3 vRest;
  flat in float vPart;
  out vec4 outColor;
  uniform vec3 uClothes, uSkin, uShoes, uShirt, uKey, uKeyDir, uLeft, uRight, uBack;
  uniform float uCollar, uGloss, uMirror, uReflect, uFlash, uKick, uBass, uShow;
  void main() {
    vec3 n = normalize(vNormal), v = vec3(0.0, 0.0, 1.0);
    vec3 base = vPart < 0.5 ? uClothes : (vPart < 1.5 ? uSkin : (vPart < 2.5 ? uShoes : uClothes * 0.7));
    if (vPart < 0.5 && vRest.z > 0.0) {
      // Drawn on: an open shirt collar, the lapels around it, and the jacket's front edge
      float x = abs(vRest.x), up = vRest.y - uCollar;
      float v1 = x - 0.34 * up, soft = fwidth(v1);
      base = mix(base, base * 0.45, smoothstep(4.0 + soft, 4.0, v1) * smoothstep(-6.0, -5.0, up));
      base = mix(base, uShirt, smoothstep(soft, 0.0, v1) * step(0.0, up));
      base *= mix(0.35, 1.0, smoothstep(0.1, 0.6, x + step(0.0, up)));
    }
    vec3 l = normalize(uKeyDir), h = normalize(l + v);
    float wrap = max(0.0, dot(n, l) * 0.7 + 0.3);
    float edge = 1.0 - max(0.0, n.z);
    vec3 col = base * (uKey * wrap * wrap + 0.05);
    col += uKey * uGloss * pow(max(0.0, dot(n, h)), 42.0) * 0.8;
    // Lights behind, to either side and overhead
    float rim = pow(edge, 2.4);
    col += uLeft * rim * smoothstep(0.1, 0.9, -n.x) * (0.45 + 0.7 * uBass);
    col += uRight * rim * smoothstep(0.1, 0.9, n.x) * (0.45 + 0.7 * uBass);
    col += uBack * pow(edge, 3.2) * (0.45 + 0.55 * smoothstep(-0.4, 0.8, n.y)) * (0.35 + 0.5 * uKick);
    col += base * uFlash * 1.6 * pow(max(0.0, n.z), 1.4);
    float a = uShow;
    if (uMirror > 0.5) a *= uReflect * exp(-max(vWorld.y, 0.0) / 75.0);
    outColor = vec4(col * a, a);
  }`;

  const LAY = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uTex;
  uniform vec2 uRes, uView, uFeetA, uFeetB;
  uniform float uFloor, uShadow, uShow;
  void main() {
    vec2 st = gl_FragCoord.xy / uRes, uv = (st * 2.0 - 1.0) * uView;
    vec4 fig = texture(uTex, st);
    float s = 0.0;
    vec2 k = vec2(0.085, 0.017);
    s = max(exp(-dot((uv - uFeetA) / k, (uv - uFeetA) / k)), exp(-dot((uv - uFeetB) / k, (uv - uFeetB) / k)));
    vec2 m = (uv - mix(uFeetA, uFeetB, 0.5)) / vec2(0.20, 0.032);
    s = max(s, 0.6 * exp(-dot(m, m))) * uShadow * uShow;
    outColor = vec4(fig.rgb, fig.a + s * (1.0 - fig.a));
  }`;

  class Figure {
    constructor(renderer, data) {
      this.r = renderer;
      this.data = data;
      this.init();
    }

    init() {
      const gl = this.r.gl, T = this.data.tensors;
      const text = atob(this.data.data), bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      const slice = (n, size) => bytes.subarray(T[n].at, T[n].at + T[n].shape.reduce((a, b) => a * b, 1) * size);
      this.rest = new Float32Array(bytes.buffer, T['mesh.rest'].at, JOINTS * 3);

      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      const attribute = (i, name, size, bytesEach, type, normal) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, slice(name, bytesEach), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, type, normal, 0, 0);
      };
      attribute(0, 'mesh.position', 3, 2, gl.SHORT, false);
      attribute(1, 'mesh.normal', 3, 1, gl.BYTE, true);
      attribute(2, 'mesh.joint', 4, 1, gl.UNSIGNED_BYTE, false);
      attribute(3, 'mesh.weight', 4, 1, gl.UNSIGNED_BYTE, true);
      attribute(4, 'mesh.part', 1, 1, gl.UNSIGNED_BYTE, false);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, slice('mesh.index', 2), gl.STATIC_DRAW);
      this.count = T['mesh.index'].shape[0] * 3;
      gl.bindVertexArray(this.r.vao);

      this.skin = this.r.program(FRAGMENT, VERTEX);
      this.lay = this.r.program(LAY);
      this.bones = new Float32Array(JOINTS * 12);
      this.layer = null;
    }

    resize(w, h) {
      const gl = this.r.gl;
      if (this.layer && this.layer.w === w && this.layer.h === h) return;
      if (this.layer) {
        gl.deleteTexture(this.layer.tex);
        gl.deleteFramebuffer(this.layer.fbo);
        gl.deleteFramebuffer(this.multi);
        gl.deleteRenderbuffer(this.color);
        gl.deleteRenderbuffer(this.depth);
      }
      this.layer = this.r.target(w, h);
      const format = this.r.hdr ? gl.RGBA16F : gl.RGBA8;
      const samples = Math.min(4, ...gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES).slice(0, 1));
      this.multi = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.multi);
      const buffer = (fmt, point) => {
        const b = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, b);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples || 0, fmt, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, b);
        return b;
      };
      this.color = buffer(format, gl.COLOR_ATTACHMENT0);
      this.depth = buffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    }

    /* pose: { G, P } from Dancer. look: lighting for this moment. */
    draw(target, pose, look, s) {
      const gl = this.r.gl, { w, h } = target;
      this.resize(w, h);
      for (let j = 0; j < JOINTS; j++) {
        const g = pose.G[j], p = pose.P[j];
        for (let r = 0; r < 3; r++) {
          const o = j * 12 + r * 4;
          let shift = p[r];
          for (let c = 0; c < 3; c++) { this.bones[o + c] = g[r * 3 + c]; shift -= g[r * 3 + c] * this.rest[j * 3 + c]; }
          this.bones[o + 3] = shift;
        }
      }
      const zoom = Math.max(1, 0.85 * h / w) * 0.5;    // the same framing as the scenes
      const view = [zoom * w / h, zoom], f = s.features;
      const { prog, loc } = this.skin;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.multi);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(prog);
      gl.uniform4fv(loc.uBones, this.bones);
      gl.uniform2fv(loc.uView, view);
      for (const k of ['Clothes', 'Skin', 'Shoes', 'Shirt', 'Key', 'KeyDir', 'Left', 'Right', 'Back']) {
        gl.uniform3fv(loc['u' + k], look[k[0].toLowerCase() + k.slice(1)]);
      }
      const numbers = { uCollar: this.rest[9 * 3 + 1] - 6, uFloor: look.floor, uGloss: look.gloss, uReflect: look.reflect, uFlash: s.flash, uKick: f.kick, uBass: f.bass, uShow: s.show };
      for (const [k, v] of Object.entries(numbers)) gl.uniform1f(loc[k], v);
      gl.bindVertexArray(this.vao);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      for (const mirror of [1, 0]) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniform1f(loc.uMirror, mirror);
        gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
      }
      gl.bindVertexArray(this.r.vao);
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.multi);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.layer.fbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);

      const spot = (j) => {
        const p = pose.P[j], k = 1 / (1 - p[2] / 560);
        return [p[0] * 0.0035 * k, look.floor - 0.03 * (k - 1)];
      };
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.r.pass(this.lay, target, {
        uView: view, uFeetA: spot(10), uFeetB: spot(11), uFloor: look.floor, uShadow: look.shadow, uShow: s.show
      }, { uTex: this.layer.tex });
      gl.disable(gl.BLEND);
    }
  }
  root.Figure = Figure;
})(window);
