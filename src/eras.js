/*
 * Era presets. Everything that makes an era look like itself, apart from the
 * shape of its scene, lives here: change a hex value and the shader follows.
 *
 * Colours were picked by hand. `palette` goes from darkest to lightest:
 *   [shadow, body, accent, highlight]
 */
(function (root) {
  root.ERAS = [
    {
      id: 'house-of-balloons',
      name: 'House of Balloons',
      year: 2011,
      palette: ['#060606', '#4a4a4a', '#a8a8a8', '#f4f1ea'],
      post: { bloom: 0.45, grain: 0.17, aberration: 0.0012, vignette: 1.15, saturation: 0.05 },
      demo: {
        bpm: 68,
        kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.xxx.x.x.xx',
        chords: [[45, 52, 55, 60], [41, 48, 52, 57], [38, 45, 53, 57], [40, 47, 50, 56]],
        wave: 'triangle', cutoff: 900, lead: 0
      }
    },
    {
      id: 'starboy',
      name: 'Starboy',
      year: 2016,
      palette: ['#07030d', '#5a0a24', '#ff1238', '#23c9ff'],
      post: { bloom: 1.0, grain: 0.045, aberration: 0.0026, vignette: 0.9, saturation: 1.1 },
      demo: {
        bpm: 93,
        kick: 'x..x..x...x..x..', snare: '....x.......x...', hat: 'x.xxx.x.x.xxx.xx',
        chords: [[45, 57, 60, 64], [43, 55, 59, 62], [41, 53, 57, 60], [41, 53, 57, 64]],
        wave: 'sawtooth', cutoff: 1300, lead: 0.5
      }
    },
    {
      id: 'after-hours',
      name: 'After Hours',
      year: 2020,
      palette: ['#0a0207', '#6e0712', '#ff2a1f', '#ffc36b'],
      post: { bloom: 0.9, grain: 0.07, aberration: 0.0009, vignette: 1.0, saturation: 1.05 },
      demo: {
        bpm: 118,
        kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.',
        chords: [[41, 53, 56, 60], [39, 51, 55, 58], [37, 49, 53, 56], [39, 51, 55, 60]],
        wave: 'sawtooth', cutoff: 1900, lead: 1
      }
    },
    {
      id: 'dawn-fm',
      name: 'Dawn FM',
      year: 2022,
      palette: ['#01060f', '#0b3a63', '#35b6d6', '#fff0cf'],
      post: { bloom: 1.05, grain: 0.05, aberration: 0.002, vignette: 1.05, saturation: 1.0 },
      demo: {
        bpm: 110,
        kick: 'x...x...x...x...', snare: '....x.......x..x', hat: 'x.x.x.x.x.x.x.x.',
        chords: [[43, 55, 58, 62], [46, 53, 58, 65], [39, 51, 55, 62], [41, 53, 57, 60]],
        wave: 'square', cutoff: 1100, lead: 0.7
      }
    }
  ];
  if (typeof module !== 'undefined') module.exports = root.ERAS;
})(typeof window !== 'undefined' ? window : globalThis);
