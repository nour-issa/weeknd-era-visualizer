/* Page wiring: controls, keyboard, and the frame loop. */
(function () {
  const $ = (id) => document.getElementById(id);
  const ERAS = window.ERAS;
  const FADE_SECONDS = 1.6;
  const FLASH_GAP = 0.4;          // seconds: stays under three flashes a second
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const store = {
    get(k, d) { try { return localStorage.getItem('era-viz:' + k) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('era-viz:' + k, v); } catch { /* private mode */ } }
  };

  const audio = new window.AudioInput();
  let renderer;
  try {
    renderer = new window.Renderer($('stage'), ERAS);
  } catch (err) {
    console.error(err);
    document.body.classList.add('unsupported');
    say('This needs WebGL2. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration on.', true);
    return;
  }

  // ---- The AI dancer ----------------------------------------------------
  let dancer = null, show = 0, loading = false;
  const dancing = $('dancing'), style = $('style');
  dancing.checked = store.get('dancer', '1') === '1';

  function pickStyle() {
    if (dancer) dancer.setStyle(style.value === 'era' ? ERAS[to].dancer.style : +style.value);
  }
  /* The weights are 4.5 MB, so they load after the page is up. A script tag,
     unlike fetch, also works when index.html is opened straight from disk. */
  function loadDancer() {
    if (dancer || loading) return;
    loading = true;
    const tag = document.createElement('script');
    tag.src = 'models/dancer.js';
    tag.onload = () => {
      try {
        dancer = new window.Dancer(window.DANCER_DATA);
        renderer.addFigure(window.DANCER_DATA);
        delete window.DANCER_DATA;
        dancer.styles.forEach((name, i) => style.add(new Option(name, i)));
        style.value = store.get('style', 'era');
        if (!style.value) style.value = 'era';
        pickStyle();
      } catch (err) {
        console.error(err);
        dancer = null;
        dancing.checked = false;
        say('The dancer could not start on this device. Everything else still works.');
      }
    };
    tag.onerror = () => { loading = false; tag.remove(); say('The dancer did not load. Switch it off and on to try again.'); };
    document.head.append(tag);
  }
  dancing.addEventListener('change', () => {
    store.set('dancer', dancing.checked ? '1' : '0');
    if (dancing.checked) loadDancer();
  });
  style.addEventListener('change', () => { store.set('style', style.value); pickStyle(); });

  const fromHash = () => Math.max(0, ERAS.findIndex((e) => e.id === location.hash.slice(1)));
  let to = fromHash(), from = to, fade = 1;
  let time = 0, travel = 0, flash = 0, lastFlash = -9, beats = 0;

  // ---- Eras -------------------------------------------------------------
  $('eras').innerHTML = ERAS.map((e, i) =>
    `<button type="button" data-i="${i}" title="Press ${i + 1}">${e.name}</button>`).join('');

  function setEra(i, instant) {
    if (i !== to) { from = to; to = i; fade = instant ? 1 : 0; beats = 0; }
    const era = ERAS[i];
    document.documentElement.dataset.era = era.id;
    $('era-name').textContent = era.name;
    $('era-year').textContent = era.year;
    for (const b of $('eras').children) b.setAttribute('aria-pressed', String(+b.dataset.i === i));
    if (audio.demo) audio.demo.setPreset(era.demo);
    pickStyle();
    try { history.replaceState(null, '', '#' + era.id); } catch { /* embedded page */ }
  }
  $('eras').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setEra(+b.dataset.i);
  });
  addEventListener('hashchange', () => setEra(fromHash()));

  // ---- Sources ----------------------------------------------------------
  let noticeTimer;
  function say(text, stay) {
    clearTimeout(noticeTimer);
    $('notice').textContent = text;
    $('notice').hidden = !text;
    if (text && !stay) noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 6000);
  }

  function started(label) {
    document.body.classList.add('playing');
    $('track').textContent = label;
    $('seek').hidden = audio.kind !== 'file';
    $('clock').hidden = audio.kind !== 'file';
    say('');
    syncPlay();
    wakeControls();
  }
  function idle() {
    audio.stop();
    document.body.classList.remove('playing', 'quiet');
  }
  function syncPlay() {
    $('play').textContent = audio.paused ? 'Play' : 'Pause';
  }

  async function startDemo() {
    try {
      await audio.playDemo(ERAS[to].demo);
      started('Demo loop');
    } catch (err) { console.error(err); say('The browser would not start audio. Click once more.'); }
  }
  async function startFile(file) {
    if (!file) return;
    try {
      await audio.playFile(file);
      started(file.name.replace(/\.[^.]+$/, ''));
    } catch (err) {
      console.error(err);
      idle();
      say(`This browser can't play "${file.name}". MP3, WAV and M4A usually work.`);
    }
  }
  async function startMic() {
    try {
      await audio.listen(() => { idle(); say('The microphone was disconnected.'); });
      started('Microphone');
    } catch (err) {
      console.error(err);
      say(err.name === 'NotFoundError' ? 'No microphone was found.'
        : 'The microphone is blocked. Allow it in the address bar, then try again.');
    }
  }

  const policy = document.permissionsPolicy || document.featurePolicy;
  const micAllowed = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)
    && (!policy || policy.allowsFeature('microphone'));
  for (const b of document.querySelectorAll('[data-source]')) {
    if (b.dataset.source === 'mic' && !micAllowed) { b.hidden = true; continue; }
    b.addEventListener('click', () => {
      $('more').open = false;
      if (b.dataset.source === 'demo') startDemo();
      else if (b.dataset.source === 'mic') startMic();
      else $('file').click();
    });
  }
  $('file').addEventListener('change', (e) => { startFile(e.target.files[0]); e.target.value = ''; });
  addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dropping'); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('dropping');
    startFile(e.dataTransfer.files[0]);
  });

  // ---- Transport and settings -------------------------------------------
  const toggle = async () => {
    if (!audio.kind) return startDemo();
    await audio.toggle();
    syncPlay();
  };
  $('play').addEventListener('click', toggle);
  audio.media.addEventListener('play', syncPlay);
  audio.media.addEventListener('pause', syncPlay);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  audio.media.addEventListener('timeupdate', () => {
    const m = audio.media;
    if (!Number.isFinite(m.duration)) return;
    if (!$('seek').matches(':active')) $('seek').value = (m.currentTime / m.duration) * 1000;
    $('clock').textContent = `${mmss(m.currentTime)} / ${mmss(m.duration)}`;
  });
  $('seek').addEventListener('input', () => {
    if (Number.isFinite(audio.media.duration)) audio.media.currentTime = ($('seek').value / 1000) * audio.media.duration;
  });

  const flashes = $('flashes'), auto = $('auto'), hud = $('hud-on'), gain = $('gain');
  flashes.checked = store.get('flashes', calm.matches ? '0' : '1') === '1';
  auto.checked = store.get('auto', '0') === '1';
  hud.checked = store.get('hud', '0') === '1';
  gain.value = store.get('gain', '1');
  for (const box of [flashes, auto, hud]) {
    box.addEventListener('change', () => {
      store.set({ flashes: 'flashes', auto: 'auto', 'hud-on': 'hud' }[box.id], box.checked ? '1' : '0');
      beats = 0;
      $('hud').hidden = !hud.checked;
    });
  }
  $('hud').hidden = !hud.checked;
  gain.addEventListener('input', () => store.set('gain', gain.value));

  const goFull = () => (document.fullscreenElement ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()).catch(() => say('Full screen is not allowed here.'));
  $('full').hidden = !document.fullscreenEnabled;
  $('full').addEventListener('click', goFull);

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const inField = e.target.matches('select, input:not([type=checkbox])');
    if (e.key >= '1' && e.key <= '4') setEra(+e.key - 1);
    else if (e.key === ' ' && !e.target.matches('button, input, select, summary')) { e.preventDefault(); toggle(); }
    else if (e.key === 'f' && !inField && document.fullscreenEnabled) goFull();
    else if (e.key === 'h' && !inField) hud.click();
    else if (e.key === 'd' && !inField) dancing.click();
    wakeControls();
  });

  // Controls step aside while the music plays
  let quietTimer;
  function wakeControls() {
    document.body.classList.remove('quiet');
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => {
      const busy = $('bar').matches(':hover') || $('bar').querySelector(':focus-visible') || $('more').open;
      if (audio.kind && !audio.paused && !busy) document.body.classList.add('quiet');
    }, 3200);
  }
  for (const ev of ['pointermove', 'pointerdown', 'focusin']) addEventListener(ev, wakeControls);

  // ---- Signal panel -----------------------------------------------------
  const hc = $('hud-canvas').getContext('2d');
  function drawHud(f) {
    const { width: w, height: h } = hc.canvas;
    hc.clearRect(0, 0, w, h);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent');
    hc.fillStyle = accent;
    const bw = w / 64;
    for (let i = 0; i < 64; i++) {
      const v = Math.max(2, f.spectrum[i] * h);
      hc.fillRect(i * bw, h - v, bw - 2, v);
    }
    $('m-kick').style.opacity = 0.2 + 0.8 * f.kick;
    $('m-snare').style.opacity = 0.2 + 0.8 * f.snare;
    $('m-beat').style.opacity = f.bpm ? 1 - 0.8 * f.beatPhase : 0.2;
    $('m-bpm').textContent = f.bpm && f.confidence > 0.15 ? `${Math.round(f.bpm)} BPM` : 'Finding tempo';
    $('m-dance').hidden = !(dancer && dancing.checked);
    if (dancer) $('m-dance').textContent = `Dancer: ${dancer.styles[dancer.style]}, energy ${Math.round(dancer.energy)} of 7`;
  }

  // ---- Frame loop -------------------------------------------------------
  // With no sound, a slow made-up pulse keeps the picture alive.
  const resting = {
    spectrum: new Float32Array(64), bass: 0, mid: 0, treble: 0, level: 0, centroid: 0.4,
    kick: 0, snare: 0, kickHit: false, snareHit: false, beatPhase: 0, bpm: 0, confidence: 0
  };
  function rest() {
    const breath = 0.5 + 0.5 * Math.sin(time * 0.9);
    for (let i = 0; i < 64; i++) {
      resting.spectrum[i] = 0.18 + 0.16 * Math.sin(i * 0.35 + time * 0.8) + 0.08 * Math.sin(i * 1.3 - time * 0.5);
    }
    resting.bass = 0.2 + 0.18 * breath;
    resting.mid = 0.2; resting.treble = 0.12; resting.level = 0.2 + 0.1 * breath;
    resting.beatPhase = (time * 0.5) % 1;
    return resting;
  }

  let last = performance.now(), slow = 0, lastPhase = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const gap = (now - last) / 1000, dt = Math.min(0.1, gap);
    last = now;

    // Drop the resolution if this machine can't keep up
    if (gap < 0.25) slow += ((gap > 0.024 ? 1 : 0) - slow) * 0.02;
    if (slow > 0.6 && renderer.quality > 0.4) { renderer.quality *= 0.8; slow = 0; }

    let f;
    if (audio.kind && !audio.paused) {
      audio.analyzer.sensitivity = +gain.value;
      f = audio.read();
    } else f = rest();

    time += dt;
    travel += dt * (0.25 + 1.5 * f.level + 0.9 * f.kick) * (calm.matches ? 0.3 : 1);
    flash *= Math.exp(-dt / 0.11);
    if (f.snareHit && flashes.checked && time - lastFlash > FLASH_GAP) { flash = 1; lastFlash = time; }
    fade = Math.min(1, fade + dt / FADE_SECONDS);

    if (f.beatPhase < lastPhase - 0.5 && f.bpm) {
      beats++;
      if (auto.checked && beats >= 32) setEra((to + 1) % ERAS.length);
    }
    lastPhase = f.beatPhase;

    const on = dancer && dancing.checked;
    show = Math.min(1, Math.max(0, show + (on ? dt : -dt) / 0.6));
    const pose = dancer && show > 0 ? dancer.update(dt, f, f !== resting) : null;

    renderer.draw({ from: ERAS[from], to: ERAS[to], fade, time, travel, flash, waveform: audio.kind ? audio.time : null, features: f, pose, show });
    if (!$('hud').hidden) drawHud(f);
  }

  setEra(to, true);
  if (dancing.checked) loadDancer();
  if (!window.ERA_VIZ_MANUAL) requestAnimationFrame(frame);
})();
