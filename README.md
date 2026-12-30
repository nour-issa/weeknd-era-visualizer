# Weeknd era visualizer

![The four scenes reacting to the demo loop](docs/demo.webp)

A music visualizer that runs in the browser, with four scenes inspired by eras of The Weeknd and an AI dancer who makes up moves to the beat. Play one of your own songs, let it listen through the microphone, or start the built-in demo loop.

**Live demo:** https://nour-issa.github.io/weeknd-era-visualizer/

It is plain JavaScript, WebGL2 and Web Audio, with no libraries and no build step. The dance model runs on your device too.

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
| `D` | Show or hide the dancer |
| `H` | Show the audio signal and what the dancer is doing |

You can also drop a song onto the page. Audio is analyzed on your device and is never uploaded.

**Flashing lights:** some scenes flash with the snare, always fewer than three times a second. You can turn this off under Settings, and it starts off if your system asks for reduced motion.

## The AI dancer

The dancer is not playing back clips. A small neural network, trained for this project, writes the moves while the song plays.

1. **A vocabulary of movement.** An autoencoder learned to describe dance as a sequence of tokens, four per beat, each standing for a quarter-beat of full-body motion.
2. **A transformer that writes in it.** A 2-million-parameter model picks the next token from the last sixteen beats, the dance style, the tempo and how energetic the music is.
3. **Time counted in beats.** The model never sees seconds. A clock locked to the song's tempo and beat plays its frames, so the dancer stays in time when the tempo changes.
4. **Feet on the floor.** When the model says a foot is down, inverse kinematics holds it still.

There are nine styles under Settings, from popping and krump to house and ballet jazz. By default each era has its own.

The model learned from about 4.5 hours of professional dancers in [AIST++](https://google.github.io/aistplusplus_dataset/). It runs in plain JavaScript and takes a few milliseconds per quarter-beat. The weights load after the page does (4.6 MB). The training code is in [`training/`](training).

| 16-beat samples | Average joint speed (cm per frame) | Slowest point in the beat |
| --- | --- | --- |
| Real dancers | 3.7 | On the beat |
| Generated, low energy | 0.8 | A third of a beat late |
| Generated, medium energy | 3.0 | On the beat |
| Generated, high energy | 4.6 | On the beat |

Dancers tend to hit a pose on the beat, so motion should be slowest there. At medium energy, about 3% of generated four-beat phrases match a phrase from the training data exactly, comparing the first of each token's two codes.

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
   src/dancer.js        beat clock -> dance model -> pose -> foot locking
        |
   src/renderer.js      scene -> dancer -> bloom -> aberration, vignette, grain
        |
   src/shaders.js       one GLSL fragment shader per era
```

- **Onsets.** A kick or snare is a sudden rise in energy in its frequency range, compared with that range's recent average and strongest recent hit.
- **Tempo.** Eight seconds of onsets are autocorrelated twice a second. The best-scoring tempo between 60 and 180 BPM wins, and the beat phase is then nudged into line with the onsets.
- **Era presets.** Colours and film settings live in [`src/eras.js`](src/eras.js), separate from the shaders. Change a hex value and the scene follows.

## Limits

- The dancer hears tempo, beat and loudness. It does not know the lyrics, the melody or the choreography from any video.
- It does not know which beat is the first of the bar.
- Now and then a move looks odd, such as an arm passing through the body.
- The tempo can come out at double or half the real one. The 68 BPM demo loop, for example, reads as 136.
- Kick detection listens to low frequencies, so a punchy bass note can count as a kick.
- The colours were picked by hand, not measured from music videos.

## Tests

```sh
npm test
```

These feed synthetic audio through the analyzer and check the spectrum, gain, onsets, tempo and beat phase. They also check that the JavaScript dance model matches the PyTorch one, stays on the beat and keeps its feet planted. They need Node 22 or later and install nothing.

## Credits

The dance model was trained on the [AIST++ annotations](https://google.github.io/aistplusplus_dataset/) by Google LLC, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), changed here by resampling to beats and mirroring. They describe dances from the [AIST Dance Video Database](https://aistdancedb.ongaaccel.jp/), which is offered for research, and whose terms ask for a separate licence before anything made with it goes into a commercial product or service. **Treat `models/dancer.js` as non-commercial.**

- Li et al., *AI Choreographer: Music Conditioned 3D Dance Generation with AIST++*, ICCV 2021
- Tsuchida et al., *AIST Dance Video Database*, ISMIR 2019

This is an unofficial fan project, not affiliated with or endorsed by The Weeknd or his labels. The repository contains no recorded music, artwork or video. The demo loop is original and synthesized in the browser.
