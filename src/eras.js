/*
 * Era presets. Everything that makes an era look like itself, apart from the
 * shape of its scene, lives here: change a hex value and the shader follows.
 *
 * Colours were picked by hand. `palette` goes from darkest to lightest:
 *   [shadow, body, accent, highlight]
 * `dancer` lights the AI dancer: what it wears, the lamps around it, and which
 * dance style (an index into DANCER_DATA.styles) it falls back on.
 */
(function (root) {
  root.ERAS = [
    {
      id: 'house-of-balloons',
      name: 'House of Balloons',
      year: 2011,
      palette: ['#060606', '#4a4a4a', '#a8a8a8', '#f4f1ea'],
      post: { bloom: 0.45, grain: 0.17, aberration: 0.0012, vignette: 1.15, saturation: 0.05 },
      dancer: {
        style: 8, clothes: '#3a3a3a', skin: '#9a9a9a', shirt: '#d8d8d8', shoes: '#1c1c1c', gloss: 0.25,
        key: '#e8e4dc', keyDir: [-0.75, 0.55, 0.45], left: '#8c8c8c', right: '#2c2c2c', back: '#5a5a5a',
        floor: -0.375, reflect: 0.05, shadow: 0.8
      },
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
      dancer: {
        style: 2, clothes: '#15101c', skin: '#3a2732', shirt: '#4a3a52', shoes: '#0c0a10', gloss: 0.5,
        key: '#a33a55', keyDir: [0.1, 0.7, 0.6], left: '#ff1238', right: '#23c9ff', back: '#ff5a78',
        floor: -0.375, reflect: 0.5, shadow: 0.55
      },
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
      dancer: {
        style: 7, clothes: '#94090f', skin: '#5b2a20', shirt: '#120406', shoes: '#0d0506', gloss: 0.2,
        key: '#a4513f', keyDir: [-0.35, 0.6, 0.7], left: '#ff4a2a', right: '#ff6a34', back: '#d98a4a',
        floor: -0.375, reflect: 0.55, shadow: 0.6
      },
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
      dancer: {
        style: 4, clothes: '#0c2437', skin: '#24506a', shirt: '#8fb8c4', shoes: '#06121d', gloss: 0.3,
        key: '#3f8fb0', keyDir: [0.2, 0.3, 0.9], left: '#7fd8ee', right: '#7fd8ee', back: '#b9b8a8',
        floor: -0.375, reflect: 0.6, shadow: 0.35
      },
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
