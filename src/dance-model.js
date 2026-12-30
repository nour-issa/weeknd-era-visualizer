/*
 * The dance model, in plain JavaScript.
 *
 * A small transformer picks the next quarter-beat of movement from a vocabulary
 * it learned from motion capture, and a decoder turns each pick into four frames
 * of joint rotations. No DOM in here, so it runs under `node --test` too.
 *
 *   const m = new DanceModel(DANCER_DATA);
 *   m.step({ style, energy, bpm }, (frame) => ...);   // one quarter of a beat
 */
(function (root) {
  const START = 512;           // the "nothing yet" token
  const CONTEXT = 64;          // sixteen beats of memory
  const FRAMES = 4;            // per token
  const FRAME_SIZE = 140;

  function unpack(data) {
    const text = atob(data.data);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return (name, Type = Float32Array) => {
      const t = data.tensors[name];
      const size = t.shape.reduce((a, b) => a * b, 1);
      if (!t.q) return new Type(bytes.buffer, t.at, size);
      // Weights are stored as bytes with one scale per row
      const rows = t.shape[0], width = size / rows;
      const scale = new Float32Array(bytes.buffer, t.at, rows);
      const q = new Int8Array(bytes.buffer, t.at + rows * 4, size);
      const out = new Float32Array(size);
      for (let r = 0; r < rows; r++) for (let c = 0; c < width; c++) out[r * width + c] = q[r * width + c] * scale[r];
      return out;
    };
  }

  const gelu = (x) => 0.5 * x * (1 + Math.tanh(0.7978845608 * (x + 0.044715 * x * x * x)));

  /* out = W x + b */
  function linear(l, x) {
    const { w, b } = l, n = x.length, out = new Float32Array(b.length);
    for (let r = 0, k = 0; r < out.length; r++) {
      let s = b[r];
      for (let c = 0; c < n; c++, k++) s += w[k] * x[c];
      out[r] = s;
    }
    return out;
  }

  function layerNorm(l, x) {
    const n = x.length, out = new Float32Array(n);
    let mean = 0, v = 0;
    for (let i = 0; i < n; i++) mean += x[i] / n;
    for (let i = 0; i < n; i++) v += (x[i] - mean) ** 2 / n;
    const k = 1 / Math.sqrt(v + 1e-5);
    for (let i = 0; i < n; i++) out[i] = (x[i] - mean) * k * l.w[i] + l.b[i];
    return out;
  }

  /* A width-3 convolution over a stream: push x[t], get the output at t - 1. */
  class StreamConv {
    constructor(l, width) { this.l = l; this.n = width; this.a = new Float32Array(width); this.b = new Float32Array(width); }
    push(x) {
      const { w, b } = this.l, n = this.n, out = new Float32Array(b.length);
      for (let r = 0, k = 0; r < out.length; r++) {
        let s = b[r];
        for (let c = 0; c < n; c++, k += 3) s += w[k] * this.a[c] + w[k + 1] * this.b[c] + w[k + 2] * x[c];
        out[r] = s;
      }
      this.a = this.b;
      this.b = x;
      return out;
    }
  }

  class DanceModel {
    constructor(data, random = Math.random) {
      const get = unpack(data);
      this.get = get;
      this.random = random;
      const lin = (n) => ({ w: get(n + '.weight'), b: get(n + '.bias') });
      this.width = data.tensors['gpt.ln.weight'].shape[0];
      this.heads = 4;
      this.emb = Object.fromEntries(['ta', 'tb', 'ps', 'gn', 'en', 'bp', 'ea'].map((n) => [n, get(`gpt.${n}.weight`)]));
      this.blocks = [];
      for (let i = 0; data.tensors[`gpt.b.${i}.qkv.weight`]; i++) {
        const p = `gpt.b.${i}.`;
        this.blocks.push({ n1: lin(p + 'n1'), n2: lin(p + 'n2'), qkv: lin(p + 'qkv'), o: lin(p + 'o'), f1: lin(p + 'f1'), f2: lin(p + 'f2') });
      }
      this.ln = lin('gpt.ln'); this.ha = lin('gpt.ha'); this.h1 = lin('gpt.h1'); this.hb = lin('gpt.hb');
      this.vq = { di: lin('vq.di'), a0: lin('vq.dr.0.a'), b0: lin('vq.dr.0.b'), a1: lin('vq.dr.1.a'), b1: lin('vq.dr.1.b'), do: lin('vq.do') };
      this.codes = get('vq.cb');
      this.mean = get('mean');
      this.std = get('std');
      this.reset();
    }

    reset() {
      this.prev = [START, START];
      this.decoded = 0;
      this.t = 0;
      this.cache = this.blocks.map(() => ({ k: [], v: [] }));
      const d = this.vq.di.b.length;
      this.s1 = new StreamConv(this.vq.di, 64);
      this.s2 = new StreamConv(this.vq.a0, d);
      this.s3 = new StreamConv(this.vq.a1, d);
      this.d1 = new Float32Array(d);
      this.d2 = new Float32Array(d);
    }

    /* Forget all but the last few tokens, so a new style takes over sooner. */
    forget(keep = 4) {
      for (const c of this.cache) { c.k = c.k.slice(-keep); c.v = c.v.slice(-keep); }
    }

    hidden(a, b, { style, energy, bpm }) {
      const d = this.width, e = this.emb, x = new Float32Array(d);
      const tempo = Math.min(5, Math.max(0, Math.floor((bpm - 75) / 10)));
      for (const [table, row] of [[e.ta, a], [e.tb, b], [e.ps, this.t % 32], [e.gn, style], [e.en, energy], [e.bp, tempo]]) {
        for (let i = 0; i < d; i++) x[i] += table[row * d + i];
      }
      const H = this.heads, hd = d / H, half = hd / 2;
      const cos = new Float32Array(half), sin = new Float32Array(half);
      for (let i = 0; i < half; i++) {
        const f = this.t * Math.pow(1000, -i / half);
        cos[i] = Math.cos(f); sin[i] = Math.sin(f);
      }
      const rotate = (v) => {
        for (let h = 0; h < H; h++) {
          for (let i = 0; i < half; i++) {
            const p = h * hd + i, q = p + half, u = v[p], w = v[q];
            v[p] = u * cos[i] - w * sin[i];
            v[q] = u * sin[i] + w * cos[i];
          }
        }
        return v;
      };
      this.blocks.forEach((L, n) => {
        const qkv = linear(L.qkv, layerNorm(L.n1, x)), c = this.cache[n];
        const q = rotate(qkv.subarray(0, d));
        c.k.push(rotate(qkv.slice(d, 2 * d)));
        c.v.push(qkv.slice(2 * d));
        if (c.k.length > CONTEXT) { c.k.shift(); c.v.shift(); }
        const T = c.k.length, mix = new Float32Array(d), score = new Float32Array(T);
        for (let h = 0; h < H; h++) {
          const from = h * hd, to = from + hd;
          let max = -Infinity, sum = 0;
          for (let t = 0; t < T; t++) {
            const k = c.k[t];
            let s = 0;
            for (let i = from; i < to; i++) s += q[i] * k[i];
            score[t] = s / Math.sqrt(hd);
            max = Math.max(max, score[t]);
          }
          for (let t = 0; t < T; t++) sum += score[t] = Math.exp(score[t] - max);
          for (let t = 0; t < T; t++) {
            const v = c.v[t], s = score[t] / sum;
            for (let i = from; i < to; i++) mix[i] += s * v[i];
          }
        }
        const o = linear(L.o, mix);
        for (let i = 0; i < d; i++) x[i] += o[i];
        const m = linear(L.f2, linear(L.f1, layerNorm(L.n2, x)).map(gelu));
        for (let i = 0; i < d; i++) x[i] += m[i];
      });
      return layerNorm(this.ln, x);
    }

    logitsA(h) { return linear(this.ha, h); }
    logitsB(h, a) {
      const d = this.width, x = new Float32Array(2 * d);
      x.set(h);
      x.set(this.emb.ea.subarray(a * d, (a + 1) * d), d);
      return linear(this.hb, linear(this.h1, x).map(gelu));
    }

    /* Sample from the likeliest tokens that together cover `mass`. */
    pick(logits, temperature = 0.9, mass = 0.92) {
      let max = -Infinity, sum = 0;
      for (const v of logits) max = Math.max(max, v);
      const p = Array.from(logits, (v, i) => [Math.exp((v - max) / temperature), i]).sort((a, b) => b[0] - a[0]);
      for (const [v] of p) sum += v;
      let kept = 0, n = 0;
      while (n < p.length && kept < mass * sum) kept += p[n++][0];
      let r = this.random() * kept;
      for (let i = 0; i < n; i++) { r -= p[i][0]; if (r <= 0) return p[i][1]; }
      return p[0][1];
    }

    /* Feed one token pair to the decoder. Frames come out three tokens later. */
    decode(a, b, emit) {
      const K = START, z = new Float32Array(64);
      for (let i = 0; i < 64; i++) z[i] = this.codes[a * 64 + i] + this.codes[(K + b) * 64 + i];
      const add = (x, y) => x.map((v, i) => v + y[i]);
      const n = ++this.decoded;
      let x = this.s1.push(z);
      if (n < 2) return;
      let y = linear(this.vq.b0, this.s2.push(x.map(gelu)).map(gelu));
      const x1 = this.d1; this.d1 = x;
      if (n < 3) return;
      x = add(x1, y);
      y = linear(this.vq.b1, this.s3.push(x.map(gelu)).map(gelu));
      const x2 = this.d2; this.d2 = x;
      if (n < 4) return;
      const out = linear(this.vq.do, add(x2, y).map(gelu));
      for (let f = 0; f < FRAMES; f++) {
        const frame = out.slice(f * FRAME_SIZE, (f + 1) * FRAME_SIZE);
        for (let i = 0; i < FRAME_SIZE; i++) frame[i] = frame[i] * this.std[i] + this.mean[i];
        emit(frame);
      }
    }

    step(condition, emit) {
      const h = this.hidden(this.prev[0], this.prev[1], condition);
      const a = this.pick(this.logitsA(h)), b = this.pick(this.logitsB(h, a));
      this.prev = [a, b];
      this.t++;
      this.decode(a, b, emit);
    }
  }

  root.DanceModel = DanceModel;
  if (typeof module !== 'undefined') module.exports = { DanceModel, FRAME_SIZE };
})(typeof window !== 'undefined' ? window : globalThis);
