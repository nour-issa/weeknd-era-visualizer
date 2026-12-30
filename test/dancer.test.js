// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const window = {};
new Function('window', fs.readFileSync(path.join(__dirname, '../models/dancer.js'), 'utf8'))(window);
const { DanceModel } = require('../src/dance-model.js');
const { Dancer } = require('../src/dancer.js');
const data = window.DANCER_DATA;

function seeded(s) {
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const song = (bpm, t, level = 0.3) => ({ level, bass: level, bpm, beatPhase: ((t * bpm) / 60) % 1 });

test('the JavaScript model gives the same numbers as the PyTorch one', () => {
  const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'dancer.fixture.json'), 'utf8'));
  const m = new DanceModel(data);
  const frames = [];
  let a = 512, b = 512, h;
  for (const [x, y] of ref.tokens) {
    h = m.hidden(a, b, ref);
    m.t++;
    m.decode(x, y, (f) => frames.push(f));
    a = x; b = y;
  }
  // The weights are rounded to 8 bits, so expect close rather than equal
  const worst = (p, q) => Math.max(...q.map((v, i) => Math.abs(v - p[i])));
  assert.ok(worst(m.logitsA(h), ref.logitsA) < 0.35, `first head off by ${worst(m.logitsA(h), ref.logitsA)}`);
  assert.ok(worst(m.logitsB(h, a), ref.logitsB) < 0.35, `second head off by ${worst(m.logitsB(h, a), ref.logitsB)}`);
  assert.ok(worst(frames[ref.frame], ref.pose) < 0.06, `pose off by ${worst(frames[ref.frame], ref.pose)}`);
});

for (const [bpm, pace] of [[93, 93], [170, 85], [62, 124]]) {
  test(`stays on the beat of a ${bpm} BPM song`, () => {
    const d = new Dancer(data, seeded(3));
    let off = 0, n = 0;
    for (let t = 0; t < 12; t += 1 / 60) {
      d.update(1 / 60, song(bpm, t), true);
      if (t > 4) {
        const e = (d.clock * bpm) / pace - (t * bpm) / 60;
        off += Math.abs(e - Math.round(e)); n++;
      }
    }
    assert.ok(Math.abs(d.bpm - pace) < 0.01, `dances at ${d.bpm}`);
    assert.ok(off / n < 0.06, `off by ${off / n} of a beat`);
  });
}

test('moves more in loud passages than in silence, and keeps its feet planted', () => {
  const run = (level) => {
    const d = new Dancer(data, seeded(11));
    let last, moved = 0, slid = 0, down = 0, low = 99, n = 0, far = 0;
    for (let t = 0; t < 40; t += 1 / 60) {
      const { P } = d.update(1 / 60, song(100, t, level), true);
      if (last && t > 5) {
        for (const j of [4, 5, 18, 19, 20, 21]) moved += Math.hypot(...P[j].map((v, i) => v - last[j][i]));
        for (const [i, j] of [[0, 10], [1, 11]]) {
          if (d.feet[i].lock) { slid += Math.hypot(P[j][0] - last[j][0], P[j][2] - last[j][2]); down++; }
          low = Math.min(low, P[j][1]);
        }
        far = Math.max(far, Math.hypot(P[0][0], P[0][2]));
        n++;
      }
      last = P;
    }
    return { moved: moved / n / 6, slid: slid / down, low, far };
  };
  const loud = run(0.4), quiet = run(0);
  console.log(loud, quiet);
  assert.ok(loud.moved > 2 * quiet.moved);
  assert.ok(loud.slid < 0.4, `feet slide ${loud.slid} cm a frame`);
  assert.ok(loud.low > -3, `a foot sinks to ${loud.low} cm`);
  assert.ok(loud.far < 170, `wanders ${loud.far} cm from the middle`);
});
