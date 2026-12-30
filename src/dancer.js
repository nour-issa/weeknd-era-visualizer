/*
 * Keeps the model's moves on the beat of the music and turns them into a pose.
 *
 * The model counts in beats, not seconds: sixteen frames to a beat. So a clock
 * that follows the song's tempo and beat phase is all it takes to stay in time,
 * even when the tempo changes.
 */
(function (root) {
  const PER_BEAT = 16;
  const JOINTS = 22;
  const FEET = [{ hip: 1, knee: 4, ankle: 7, toe: 10, c: [136, 138] }, { hip: 2, knee: 5, ankle: 8, toe: 11, c: [137, 139] }];

  // 3x3 matrices are row by row; vectors are [x, y, z] in centimetres, y up.
  const mul = (a, b) => {
    const o = new Float32Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
  };
  const transpose = (a) => Float32Array.of(a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]);
  const apply = (m, v) => [0, 3, 6].map((r) => m[r] * v[0] + m[r + 1] * v[1] + m[r + 2] * v[2]);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const yawMatrix = (y) => Float32Array.of(Math.cos(y), 0, Math.sin(y), 0, 1, 0, -Math.sin(y), 0, Math.cos(y));
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

  /* The model writes a rotation as its first two columns. */
  function fromSix(s, at) {
    const x = unit([s[at], s[at + 1], s[at + 2]]);
    let y = [s[at + 3], s[at + 4], s[at + 5]];
    y = unit(add(y, x, -dot(x, y)));
    const z = cross(x, y);
    return Float32Array.of(x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]);
  }
  function toSix(m, out, at) {
    for (let i = 0; i < 3; i++) { out[at + i] = m[i * 3]; out[at + 3 + i] = m[i * 3 + 1]; }
  }
  /* The smallest rotation that takes direction a to direction b. */
  function between(a, b) {
    const v = cross(a, b), c = dot(a, b), k = 1 / Math.max(1e-4, 1 + c);
    return Float32Array.of(
      v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1],
      v[0] * v[1] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0],
      v[0] * v[2] * k - v[1], v[1] * v[2] * k + v[0], v[2] * v[2] * k + c);
  }

  class Dancer {
    constructor(data, random) {
      this.model = new root.DanceModel(data, random);
      this.parents = data.parents;
      this.styles = data.styles;
      const o = this.model.get('offsets');
      this.offsets = Array.from({ length: JOINTS }, (_, j) => [o[j * 3], o[j * 3 + 1], o[j * 3 + 2]]);
      this.style = 0;
      this.energy = 0;       // 0..7, as the model sees it
      this.bpm = 90;
      this.clock = 0;        // in beats
      this.raw = [];         // decoded frames waiting to be smoothed
      this.poses = [];       // finished frames; poses[0] is frame number `first`
      this.first = 0;
      this.yaw = 0;
      this.at = [0, 0];
      this.feet = FEET.map(() => ({ lock: null, shift: [0, 0, 0] }));
      this.loud = { mean: 0.25, spread: 0.08, now: 0 };
      this.fill();
    }

    setStyle(style) {
      if (style === this.style) return;
      this.style = style;
      this.model.forget();
    }

    /* Follow the song: tempo, beat, and how hard it is going right now. */
    listen(dt, f, playing) {
      const L = this.loud;
      let nominal = 60, fold = 1, target = 0;
      if (playing) {
        const level = 0.6 * f.level + 0.4 * f.bass;
        L.now += (level - L.now) * (1 - Math.exp(-dt / 0.5));
        const slow = 1 - Math.exp(-dt / 20);
        L.mean += (L.now - L.mean) * slow;
        L.spread += (Math.abs(L.now - L.mean) - L.spread) * slow;
        if (L.now > 0.03) {
          const z = (L.now - L.mean) / (L.spread * 1.25 + 0.03);
          target = Math.min(7, Math.max(1, 4.5 + 1.8 * z));
        }
        if (f.bpm) {
          // Dance at a comfortable pace: half-time to fast songs, double to slow
          nominal = f.bpm;
          while (nominal * fold >= 144) fold /= 2;
          while (nominal * fold < 72) fold *= 2;
        } else if (target) nominal = 96;
      }
      this.energy += (target - this.energy) * (1 - Math.exp(-dt / 0.4));
      this.bpm = nominal * fold;

      let step = dt * this.bpm / 60;
      if (playing && f.bpm) {
        const songBeat = this.clock / fold;
        let err = f.beatPhase - (songBeat - Math.floor(songBeat));
        err = (err - Math.round(err)) * fold;
        // Catch up or hold back, but never stop dead or run backwards
        step += Math.max(-0.5 * step, Math.min(0.6 * step, err * (1 - Math.exp(-dt / 0.25))));
      }
      this.clock += step;
    }

    update(dt, f, playing) {
      this.listen(Math.min(dt, 0.1), f, playing);
      this.fill();
      return this.sample(this.clock * PER_BEAT);
    }

    /* Keep a quarter of a beat of finished frames ahead of the clock. */
    fill() {
      const need = this.clock * PER_BEAT + 5;
      while (this.first + this.poses.length <= need) {
        this.model.step({ style: this.style, energy: Math.round(this.energy), bpm: this.bpm }, (x) => {
          this.raw.push(x);
          if (this.raw.length < 3) { if (this.raw.length === 1) this.raw.push(x); return; }
          const [a, b, c] = this.raw;
          this.raw.shift();
          this.finish(b.map((v, i) => 0.2 * a[i] + 0.6 * v + 0.2 * c[i]));
        });
      }
      const spare = Math.floor(this.clock * PER_BEAT) - 2 - this.first;
      if (spare > 32) { this.poses.splice(0, spare); this.first += spare; }
    }

    /* One model frame to one pose in the world: travel, then feet. */
    finish(x) {
      const pose = new Float32Array(JOINTS * 6 + 3);
      const turn = yawMatrix(this.yaw);
      pose.set(x.subarray(4, 4 + JOINTS * 6));
      toSix(mul(turn, fromSix(x, 4)), pose, 0);
      const o = JOINTS * 6;
      pose[o] = this.at[0]; pose[o + 1] = x[3] * 50; pose[o + 2] = this.at[1];
      this.plant(pose, x);
      this.poses.push(pose);

      // Travel, leaning gently back to centre stage and towards the audience
      const go = apply(turn, [x[1] * 10, 0, x[2] * 10]);
      this.at[0] += go[0] - this.at[0] * 0.012;
      this.at[1] += go[2] - this.at[1] * 0.012;
      this.yaw = wrap(this.yaw + x[0]);
      this.yaw -= this.yaw * 0.012;
    }

    /* Hold a foot still while the model says it is on the ground. */
    plant(pose, x) {
      const { G, P } = this.skeleton(pose);
      FEET.forEach((leg, i) => {
        const foot = this.feet[i], toe = P[leg.toe];
        const down = Math.max(x[leg.c[0]], x[leg.c[1]]);
        if (foot.lock) {
          const want = [foot.lock[0] - toe[0], 0, foot.lock[1] - toe[2]];
          if (down < 0.35 || Math.hypot(want[0], want[2]) > 11) foot.lock = null;
          else foot.shift = want;
        } else {
          foot.shift = foot.shift.map((v) => v * 0.72);
          if (down > 0.6) foot.lock = [toe[0] + foot.shift[0], toe[2] + foot.shift[2]];
        }
        const lift = Math.max(0, 2.5 - toe[1]);
        const hip = P[leg.hip], knee = P[leg.knee], ankle = P[leg.ankle];
        const goal = add(ankle, [foot.shift[0], lift, foot.shift[2]]);
        const l1 = Math.hypot(...sub(knee, hip)), l2 = Math.hypot(...sub(ankle, knee));
        const reach = sub(goal, hip), dir = unit(reach);
        const d = Math.min(l1 + l2 - 0.3, Math.max(20, Math.hypot(...reach)));
        const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
        let bend = sub(knee, hip);
        bend = unit(add(bend, dir, -dot(bend, dir)));
        const newKnee = add(add(hip, dir, along), bend, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
        const newAnkle = add(hip, dir, d);
        const thigh = mul(between(unit(sub(knee, hip)), unit(sub(newKnee, hip))), G[leg.hip]);
        const shin = mul(between(unit(sub(ankle, knee)), unit(sub(newAnkle, newKnee))), G[leg.knee]);
        toSix(mul(transpose(G[0]), thigh), pose, leg.hip * 6);
        toSix(mul(transpose(thigh), shin), pose, leg.knee * 6);
        toSix(mul(transpose(shin), G[leg.ankle]), pose, leg.ankle * 6);
      });
    }

    skeleton(pose) {
      const G = [fromSix(pose, 0)], P = [Array.from(pose.subarray(JOINTS * 6))];
      for (let j = 1; j < JOINTS; j++) {
        const p = this.parents[j];
        G.push(mul(G[p], fromSix(pose, j * 6)));
        P.push(add(P[p], apply(G[p], this.offsets[j])));
      }
      return { G, P };
    }

    /* A smooth curve through the four nearest frames. */
    sample(frame) {
      const i = Math.floor(frame), t = frame - i, n = this.poses.length - 1;
      const at = (k) => this.poses[Math.min(n, Math.max(0, i + k - this.first))];
      const a = at(-1), b = at(0), c = at(1), d = at(2);
      const w = [-0.5 * t + t * t - 0.5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, 0.5 * t + 2 * t * t - 1.5 * t ** 3, -0.5 * t * t + 0.5 * t ** 3];
      return this.skeleton(b.map((v, k) => w[0] * a[k] + w[1] * v + w[2] * c[k] + w[3] * d[k]));
    }
  }

  root.Dancer = Dancer;
  if (typeof module !== 'undefined') module.exports = { Dancer };
})(typeof window !== 'undefined' ? window : globalThis);
