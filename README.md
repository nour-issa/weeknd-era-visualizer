# Weeknd era visualizer

![The four scenes reacting to the demo loop](docs/demo.webp)

A music visualizer that runs in the browser, with four scenes inspired by eras of The Weeknd. Play one of your own songs, let it listen through the microphone, or start the built-in demo loop.

**Live demo:** https://nour-issa.github.io/weeknd-era-visualizer/

It is plain JavaScript, WebGL2 and Web Audio, with no libraries and no build step.

## The scenes

| Key | Era | What you see | What the music does |
| --- | --- | --- | --- |
| 1 | House of Balloons (2011) | Balloons in a dark, smoky room, in grainy black and white | Each balloon swells with its own frequency band, and the snare fires a camera flash |
| 2 | Starboy (2016) | A crimson and cyan neon corridor | Each frame glows with a frequency band, the kick lights the star, and the snare throws lightning |
| 3 | After Hours (2020) | Driving into a red city after rain | The skyline is the spectrum, bass heats up the moon, and rooftop beacons blink on the beat |
| 4 | Dawn FM (2022) | A light at the end of a tunnel, over water | The rings bend with the waveform, and a radio needle follows how bright the sound is |

## Run it

Download the repository and open `index.html`. To have the browser remember your microphone permission, serve the folder instead:

```sh
npx serve .
```

| Key | Action |
| --- | --- |
| `1` to `4` | Choose an era |
| `Space` | Play or pause |
| `F` | Full screen |
| `H` | Show the audio signal |

You can also drop a song onto the page. Audio is analyzed on your device and is never uploaded.

**Flashing lights:** some scenes flash with the snare, always fewer than three times a second. You can turn this off under Settings, and it starts off if your system asks for reduced motion.

## How it works

```
song / microphone / demo loop
        |
   AnalyserNode         2048-point FFT, every frame
        |
   src/analyzer.js      64 log-spaced bands with automatic gain
        |               kick and snare onsets (spectral flux)
        |               tempo and beat phase (autocorrelation)
        |               spectral centroid
   src/renderer.js      scene -> bloom -> aberration, vignette, grain
        |
   src/shaders.js       one GLSL fragment shader per era
```

- **Onsets.** A kick or snare is a sudden rise in energy in its frequency range, compared with that range's recent average and strongest recent hit.
- **Tempo.** Eight seconds of onsets are autocorrelated twice a second. The best-scoring tempo between 60 and 180 BPM wins, and the beat phase is then nudged into line with the onsets.
- **Era presets.** Colours and film settings live in [`src/eras.js`](src/eras.js), separate from the shaders. Change a hex value and the scene follows.

## Limits

- The tempo can come out at double or half the real one. The 68 BPM demo loop, for example, reads as 136.
- Kick detection listens to low frequencies, so a punchy bass note can count as a kick.
- The colours were picked by hand, not measured from music videos.

## Tests

```sh
npm test
```

These feed synthetic audio through the analyzer and check the spectrum, gain, onsets, tempo and beat phase. They need Node 22 or later and install nothing.

## Credits

This is an unofficial fan project, not affiliated with or endorsed by The Weeknd or his labels. The repository contains no recorded music, artwork or video. The demo loop is original and synthesized in the browser.
