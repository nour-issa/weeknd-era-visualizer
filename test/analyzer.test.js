// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { Analyzer } = require('../src/analyzer.js');

const RATE = 48000, N = 2048, FPS = 60;

function fftDb(x) {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    const p = (2 * Math.PI * i) / N;
    re[j] = x[i] * (0.42 - 0.5 * Math.cos(p) + 0.08 * Math.cos(2 * p)); // Blackman, as in Web Audio
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  for (let len = 2; len <= N; len <<= 1) {
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const a = (-2 * Math.PI * k) / len, c = Math.cos(a), s = Math.sin(a);
        const u = i + k, v = u + len / 2;
        const tr = re[v] * c - im[v] * s, ti = re[v] * s + im[v] * c;
        re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti;
      }
    }
  }
  return Float32Array.from({ length: N / 2 }, (_, i) => 20 * Math.log10(Math.hypot(re[i], im[i]) / N + 1e-12));
}

function run(signal, seconds, each = () => {}) {
  const a = new Analyzer(RATE, N / 2);
  let f;
  for (let n = 1; n < seconds * FPS; n++) {
    const end = Math.floor((n / FPS) * RATE);
    const x = Float32Array.from({ length: N }, (_, i) => (end - N + i < 0 ? 0 : signal((end - N + i) / RATE)));
    f = a.update(fftDb(x), x, n / FPS);
    each(f, n / FPS);
  }
  return f;
}

const kick = (t) => (t < 0 || t > 0.3 ? 0 : 0.8 * Math.exp(-t * 14) * Math.sin(2 * Math.PI * 58 * t));
const noise = (t) => (t < 0 || t > 0.2 ? 0 : 0.4 * Math.exp(-t * 25) * (Math.random() * 2 - 1));

test('silence stays silent', () => {
  const f = run(() => 0, 2);
  assert.equal(f.level, 0);
  assert.equal(f.bpm, 0);
  assert.ok(f.spectrum.every((v) => v < 0.01));
});

test('a tone lights up its own part of the spectrum', () => {
  const low = run((t) => 0.4 * Math.sin(2 * Math.PI * 80 * t), 1);
  assert.ok(low.bass > 3 * low.treble);
  const high = run((t) => 0.4 * Math.sin(2 * Math.PI * 7000 * t), 1);
  assert.ok(high.treble > 3 * high.bass);
  assert.ok(high.centroid > low.centroid + 0.3);
});

test('a quiet source fills the same range as a loud one', () => {
  const tone = (g) => (t) => g * Math.sin(2 * Math.PI * 80 * t);
  assert.ok(run(tone(0.03), 25).bass > 0.6 * run(tone(0.6), 25).bass);
});

for (const bpm of [75, 93, 118, 128]) {
  test(`finds ${bpm} BPM and lands on the beat`, () => {
    const beat = 60 / bpm;
    let kicks = 0, error = 0, count = 0;
    const f = run((t) => {
      const i = Math.floor(t / beat);
      return kick(t % beat) + (i % 2 ? noise(t % beat) : 0);
    }, 14, (g, t) => {
      if (g.kickHit) kicks++;
      if (t > 10) {
        let d = g.beatPhase - (t % beat) / beat;
        d -= Math.round(d);
        error += Math.abs(d); count++;
      }
    });
    assert.ok(Math.abs(f.bpm - bpm) < 1.5, `got ${f.bpm}`);
    assert.ok(Math.abs(kicks - 14 / beat) <= 2, `${kicks} kicks, expected ${(14 / beat).toFixed(1)}`);
    assert.ok(error / count < 0.12, `phase is off by ${(error / count).toFixed(3)} of a beat`);
  });
}
