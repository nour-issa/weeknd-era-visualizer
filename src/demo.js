/*
 * The built-in demo loop: a small original drum machine and synth, made from
 * oscillators and noise, so the page has something to react to without
 * shipping any recorded music. Each era has its own tempo and chords.
 */
(function (root) {
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  class DemoLoop {
    constructor(ctx, out) {
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = 0.55;
      this.out.connect(out);
      const n = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, n, n);
      const d = this.noise.getChannelData(0);
      let seed = 7;
      for (let i = 0; i < n; i++) {
        seed = (seed * 16807) % 2147483647;
        d[i] = (seed / 2147483647) * 2 - 1;
      }
      this.step = 0;
      this.timer = null;
    }

    start(preset) {
      this.preset = preset;
      this.next = this.ctx.currentTime + 0.08;
      this.step = 0;
      this.timer = setInterval(() => this.schedule(this.ctx.currentTime + 0.25), 50);
      this.schedule(this.ctx.currentTime + 0.25);
    }

    /* Takes effect at the next bar, so the groove never trips. */
    setPreset(preset) { this.pending = preset; }

    stop() {
      clearInterval(this.timer);
      this.timer = null;
      const g = this.out.gain, t = this.ctx.currentTime;
      g.setTargetAtTime(0, t, 0.03);
      setTimeout(() => this.out.disconnect(), 300);
    }

    schedule(until) {
      // After a stall (a background tab, say) carry on from now.
      if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.02;
      while (this.next < until) {
        const s = this.step % 16;
        if (s === 0 && this.pending) { this.preset = this.pending; this.pending = null; this.step = 0; }
        const p = this.preset, t = this.next, sixteenth = 60 / p.bpm / 4;
        const chord = p.chords[Math.floor(this.step / 16) % p.chords.length];
        if (p.kick[s] === 'x') this.kick(t);
        if (p.snare[s] === 'x') this.snare(t);
        if (p.hat[s] === 'x') this.hat(t, s % 4 === 0 ? 0.16 : 0.1);
        if (s % 4 !== 0 || p.kick[s] !== 'x') {
          if (s % 2 === 0) this.tone(hz(chord[0] - 12), t, sixteenth * 1.8, 0.24, 'sawtooth', 320);
        }
        if (s === 0) chord.slice(1).forEach((m) => this.pad(hz(m), t, sixteenth * 16, p));
        if (p.lead && s % 2 === 0) {
          const arp = [0, 1, 2, 3, 2, 1, 3, 2][s / 2];
          this.tone(hz(chord[arp] + (arp ? 12 : 24)), t, sixteenth * 1.4, 0.05 * p.lead, 'square', 2600);
        }
        this.next += sixteenth;
        this.step++;
      }
    }

    env(t, peak, length) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + length);
      g.connect(this.out);
      return g;
    }

    kick(t) {
      const o = this.ctx.createOscillator();
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
      o.connect(this.env(t, 1, 0.34));
      o.start(t); o.stop(t + 0.36);
    }

    burst(t, type, freq, peak, length) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.noise;
      const f = this.ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq;
      s.connect(f); f.connect(this.env(t, peak, length));
      s.start(t, (this.step * 0.0137) % 0.5); s.stop(t + length + 0.02);
    }
    snare(t) {
      this.burst(t, 'bandpass', 2600, 0.8, 0.2);
      this.tone(190, t, 0.12, 0.3, 'triangle', 2000);
    }
    hat(t, peak) { this.burst(t, 'highpass', 8500, peak, 0.05); }

    tone(freq, t, length, peak, wave, cutoff) {
      const o = this.ctx.createOscillator();
      o.type = wave; o.frequency.value = freq;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = cutoff;
      o.connect(f); f.connect(this.env(t, peak, length));
      o.start(t); o.stop(t + length + 0.02);
    }

    pad(freq, t, length, p) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.055, t + length * 0.25);
      g.gain.linearRampToValueAtTime(0, t + length * 1.08);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = p.cutoff;
      f.connect(g); g.connect(this.out);
      for (const cents of [-7, 7]) {
        const o = this.ctx.createOscillator();
        o.type = p.wave; o.frequency.value = freq; o.detune.value = cents;
        o.connect(f); o.start(t); o.stop(t + length * 1.1);
      }
    }
  }

  root.DemoLoop = DemoLoop;
})(window);
