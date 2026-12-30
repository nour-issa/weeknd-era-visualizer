/*
 * Turns raw FFT frames into the handful of numbers the shaders use.
 * No DOM and no Web Audio in here, so it runs under `node --test` too.
 *
 *   const a = new Analyzer(sampleRate, binCount);
 *   const f = a.update(freqDb, timeDomain, seconds);
 */
(function (root) {
  const BANDS = 64;
  const LOW_HZ = 40;
  const HIGH_HZ = 12000;
  const ENV_RATE = 100;           // onset envelope samples per second
  const ENV_LEN = ENV_RATE * 8;   // eight seconds of history for tempo
  const MIN_BPM = 60;
  const MAX_BPM = 180;

  const clamp01 = (x) => Math.min(1, Math.max(0, x));

  /* Fires when a band's energy jumps well above its recent average, and is not
   tiny next to the strongest recent hit. */
  class OnsetDetector {
    constructor(ratio, floor, holdSeconds) {
      this.ratio = ratio;
      this.floor = floor;
      this.hold = holdSeconds;
      this.mean = 0;
      this.peak = 0;
      this.last = -1;
    }
    push(flux, t, dt) {
      const hit = flux > this.mean * this.ratio + this.floor
        && flux > this.peak * 0.4 && t - this.last > this.hold;
      this.peak = Math.max(flux, this.peak * Math.exp(-dt / 2.5));
      if (hit) this.last = t;
      this.mean += (flux - this.mean) * (1 - Math.exp(-dt / 0.7));
      return hit;
    }
  }

  class Analyzer {
    constructor(sampleRate, binCount) {
      this.hzPerBin = sampleRate / 2 / binCount;
      this.binCount = binCount;
      this.edges = Array.from({ length: BANDS + 1 }, (_, i) =>
        LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, i / BANDS));
      this.sensitivity = 1;
      this.reset();
    }

    reset() {
      this.prev = new Float32Array(this.binCount);
      this.cur = new Float32Array(this.binCount);
      this.spectrum = new Float32Array(BANDS);
      this.peak = 0.12;
      this.kickDet = new OnsetDetector(1.7, 0.05, 0.13);
      this.snareDet = new OnsetDetector(1.9, 0.045, 0.13);
      this.env = new Float32Array(ENV_LEN);
      this.envSlot = null;
      this.t = null;
      this.tempoAt = 0;
      this.period = 0;
      this.f = {
        spectrum: this.spectrum, bass: 0, mid: 0, treble: 0, level: 0, centroid: 0.3,
        kick: 0, snare: 0, kickHit: false, snareHit: false,
        beatPhase: 0, bpm: 0, confidence: 0
      };
    }

    bin(hz) {
      return Math.min(this.binCount - 1, Math.max(1, Math.round(hz / this.hzPerBin)));
    }

    /* Mean rise in log energy between two frequencies since the last frame. */
    flux(lowHz, highHz) {
      const a = this.bin(lowHz), b = Math.max(a, this.bin(highHz));
      let sum = 0;
      for (let i = a; i <= b; i++) sum += Math.max(0, this.cur[i] - this.prev[i]);
      return sum / (b - a + 1);
    }

    update(freqDb, timeDomain, t) {
      const f = this.f;
      const dt = this.t === null ? 1 / 60 : Math.min(0.25, Math.max(1e-3, t - this.t));
      this.t = t;

      let weighted = 0, total = 0;
      for (let i = 0; i < this.binCount; i++) {
        const db = Number.isFinite(freqDb[i]) ? freqDb[i] : -120;
        // -90 dB and below is silence, -20 dB and above is full.
        this.cur[i] = clamp01((db + 90) / 70);
        const mag = Math.pow(10, db / 20);
        if (i > 0) { weighted += Math.log2(i * this.hzPerBin) * mag; total += mag; }
      }

      // 64 log-spaced bands, taking the loudest bin of each.
      let loudest = 0;
      const raw = new Float32Array(BANDS);
      for (let b = 0; b < BANDS; b++) {
        const lo = this.bin(this.edges[b]);
        const hi = Math.max(lo, this.bin(this.edges[b + 1]));
        let m = 0;
        for (let i = lo; i <= hi; i++) m = Math.max(m, this.cur[i]);
        // Music falls off towards the treble; tilt it back up.
        raw[b] = m * m * (0.75 + 0.7 * (b / BANDS));
        loudest = Math.max(loudest, raw[b]);
      }

      // Automatic gain: follow the loudest band up quickly and down slowly, so
      // a quiet microphone and a mastered track fill the same range.
      const k = loudest > this.peak ? 1 - Math.exp(-dt / 0.15) : 1 - Math.exp(-dt / 9);
      this.peak = Math.max(0.12, this.peak + (loudest - this.peak) * k);

      for (let b = 0; b < BANDS; b++) {
        const v = clamp01((raw[b] / this.peak) * this.sensitivity);
        const s = this.spectrum[b];
        this.spectrum[b] = v > s ? s + (v - s) * (1 - Math.exp(-dt / 0.018))
                                 : s + (v - s) * (1 - Math.exp(-dt / 0.16));
      }
      const avg = (a, b) => {
        let s = 0;
        for (let i = a; i < b; i++) s += this.spectrum[i];
        return s / (b - a);
      };
      f.bass = avg(0, 14);
      f.mid = avg(14, 42);
      f.treble = avg(42, BANDS);

      let sq = 0;
      for (let i = 0; i < timeDomain.length; i++) sq += timeDomain[i] * timeDomain[i];
      const rms = Math.sqrt(sq / timeDomain.length);
      const level = clamp01(0.45 * f.bass + 0.35 * f.mid + 0.2 * f.treble) * clamp01(rms * 60);
      f.level += (level - f.level) * (1 - Math.exp(-dt / 0.12));

      if (total > 1e-5) {
        const c = clamp01((weighted / total - 6) / 7); // 64 Hz .. 8 kHz
        f.centroid += (c - f.centroid) * (1 - Math.exp(-dt / 0.25));
      }

      const low = this.flux(40, 130);
      const high = this.flux(1500, 5500);
      f.kickHit = this.kickDet.push(low, t, dt);
      f.snareHit = this.snareDet.push(high, t, dt);
      f.kick = f.kickHit ? 1 : f.kick * Math.exp(-dt / 0.17);
      f.snare = f.snareHit ? 1 : f.snare * Math.exp(-dt / 0.13);

      this.pushEnvelope(low * 1.3 + high * 0.7, t);
      if (this.period) f.beatPhase = (f.beatPhase + dt / this.period) % 1;
      if (t - this.tempoAt > 0.5) { this.tempoAt = t; this.trackTempo(); }
      this.prev.set(this.cur);
      return f;
    }

    /* Frames arrive at an uneven rate, so store the flux on a fixed clock. */
    pushEnvelope(value, t) {
      const slot = Math.floor(t * ENV_RATE);
      if (this.envSlot === null) this.envSlot = slot - 1;
      const steps = Math.min(ENV_LEN, slot - this.envSlot);
      if (steps <= 0) {
        this.env[ENV_LEN - 1] = Math.max(this.env[ENV_LEN - 1], value);
        return;
      }
      this.env.copyWithin(0, steps);
      this.env.fill(0, ENV_LEN - steps);
      this.env[ENV_LEN - 1] = value;
      this.envSlot = slot;
    }

    /* Autocorrelate the onset envelope, then line the beat up with it. */
    trackTempo() {
      const f = this.f;
      // Widen each onset a little so near misses still count as a match.
      const e = new Float32Array(ENV_LEN);
      let mean = 0;
      for (let i = 2; i < ENV_LEN - 2; i++) {
        e[i] = (this.env[i - 2] + 2 * this.env[i - 1] + 3 * this.env[i] +
                2 * this.env[i + 1] + this.env[i + 2]) / 9;
        mean += e[i];
      }
      mean /= ENV_LEN;
      let zero = 0;
      for (let i = 0; i < ENV_LEN; i++) { e[i] -= mean; zero += e[i] * e[i]; }
      if (zero < 1e-3) { f.confidence = 0; f.bpm = 0; this.period = 0; return; }

      const maxLag = Math.ceil((60 / MIN_BPM) * ENV_RATE * 4) + 2;
      const ac = new Float32Array(maxLag + 1);
      for (let lag = 1; lag <= maxLag; lag++) {
        let s = 0;
        for (let i = lag; i < ENV_LEN; i++) s += e[i] * e[i - lag];
        ac[lag] = s / zero * (ENV_LEN / (ENV_LEN - lag));
      }
      const at = (x) => { const i = Math.floor(x); return ac[i] + (ac[i + 1] - ac[i]) * (x - i); };

      let best = -Infinity, bestBpm = 0, bestRaw = 0;
      for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += 0.25) {
        const lag = (60 / bpm) * ENV_RATE;
        const raw = (at(lag) + at(2 * lag) + at(4 * lag)) / 3;
        // Mild preference for ordinary tempos settles half/double-time ties.
        const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 100) / 0.8, 2));
        if (raw * prior > best) { best = raw * prior; bestBpm = bpm; bestRaw = raw; }
      }
      f.confidence = clamp01(bestRaw);
      if (f.confidence < 0.12) return;
      f.bpm = f.bpm && Math.abs(f.bpm - bestBpm) < 4 ? f.bpm + (bestBpm - f.bpm) * 0.4 : bestBpm;
      this.period = 60 / f.bpm;

      const step = this.period * ENV_RATE;
      let bestPhase = 0, bestSum = -Infinity;
      for (let p = 0; p < 48; p++) {
        let s = 0;
        for (let i = ENV_LEN - 1 - (p / 48) * step; i >= 0; i -= step) s += e[Math.round(i)];
        if (s > bestSum) { bestSum = s; bestPhase = p / 48; }
      }
      let err = bestPhase - f.beatPhase;
      err -= Math.round(err);
      f.beatPhase = (f.beatPhase + err * (Math.abs(err) > 0.2 ? 1 : 0.35) + 1) % 1;
    }
  }

  root.Analyzer = Analyzer;
  if (typeof module !== 'undefined') module.exports = { Analyzer, BANDS };
})(typeof window !== 'undefined' ? window : globalThis);
