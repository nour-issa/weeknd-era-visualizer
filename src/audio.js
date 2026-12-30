/*
 * Where the sound comes from: the demo loop, a file from the visitor's own
 * computer, or the microphone. Nothing is uploaded or recorded.
 */
(function (root) {
  class AudioInput {
    constructor() {
      this.kind = null;
      this.media = new Audio();
      this.media.loop = true;
    }

    /* Must run inside a click: browsers block sound until then. */
    async wake() {
      if (!this.ctx) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.node = this.ctx.createAnalyser();
        this.node.fftSize = 2048;
        this.node.smoothingTimeConstant = 0;
        this.freq = new Float32Array(this.node.frequencyBinCount);
        this.time = new Float32Array(this.node.fftSize);
        this.speakers = this.ctx.createGain();
        this.speakers.connect(this.ctx.destination);
        this.fileNode = this.ctx.createMediaElementSource(this.media);
        this.analyzer = new root.Analyzer(this.ctx.sampleRate, this.node.frequencyBinCount);
      }
      if (this.ctx.state !== 'running') await this.ctx.resume();
    }

    stop() {
      if (this.demo) { this.demo.stop(); this.demo = null; }
      this.media.pause();
      if (this.fileNode) this.fileNode.disconnect();
      if (this.mic) {
        this.mic.node.disconnect();
        this.mic.stream.getTracks().forEach((t) => t.stop());
        this.mic = null;
      }
      this.kind = null;
    }

    async playDemo(preset) {
      await this.wake();
      this.stop();
      const bus = this.ctx.createGain();
      bus.connect(this.node);
      bus.connect(this.speakers);
      this.demo = new root.DemoLoop(this.ctx, bus);
      this.demo.start(preset);
      this.begin('demo');
    }

    async playFile(file) {
      await this.wake();
      this.stop();
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(file);
      this.media.src = this.url;
      this.fileNode.connect(this.node);
      this.fileNode.connect(this.speakers);
      await this.media.play();
      this.begin('file');
    }

    async listen(onEnd) {
      // Ask first, so that refusing leaves the current sound playing.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      await this.wake();
      this.stop();
      const node = this.ctx.createMediaStreamSource(stream);
      node.connect(this.node); // not to the speakers: that would feed back
      this.mic = { stream, node };
      stream.getAudioTracks()[0].addEventListener('ended', onEnd);
      this.begin('mic');
    }

    begin(kind) {
      this.kind = kind;
      this.analyzer.reset();
    }

    get paused() {
      if (this.kind === 'file') return this.media.paused;
      return !this.ctx || this.ctx.state !== 'running';
    }

    async toggle() {
      if (this.kind === 'file') {
        if (this.media.paused) await this.media.play(); else this.media.pause();
      } else if (this.ctx.state === 'running') await this.ctx.suspend();
      else await this.ctx.resume();
    }

    read() {
      this.node.getFloatFrequencyData(this.freq);
      this.node.getFloatTimeDomainData(this.time);
      return this.analyzer.update(this.freq, this.time, this.ctx.currentTime);
    }
  }
  root.AudioInput = AudioInput;
})(window);
