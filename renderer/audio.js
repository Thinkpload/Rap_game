// Источник времени для всей игры — часы AudioContext.
// Курсор в game.js считает позицию из ctx.currentTime, а не из таймеров,
// поэтому сетка не уезжает от бита сколько бы ни играла.

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;

export class Engine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;

    this.bpm = 85;
    this.running = false;
    this.startTime = 0;
    this.nextTick = 0;
    this.timer = null;

    this.mode = 'metronome'; // 'metronome' | 'track'
    this.buffer = null;
    this.offsetMs = 0;
    this.click = true;
    this.source = null;
  }

  _ensureCtx() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);

    const len = Math.floor(this.ctx.sampleRate * 0.5);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  get spb() {
    return 60 / this.bpm;
  }

  get elapsedBeats() {
    if (!this.running || !this.ctx) return 0;
    return Math.max(0, (this.ctx.currentTime - this.startTime) / this.spb);
  }

  setBpm(value) {
    const bpm = Math.min(200, Math.max(40, Math.round(value)));
    if (this.running && this.ctx) {
      const beats = this.elapsedBeats;
      this.bpm = bpm;
      this.startTime = this.ctx.currentTime - beats * this.spb;
      this.nextTick = Math.ceil((this.ctx.currentTime - this.startTime) / (this.spb / 2));
    } else {
      this.bpm = bpm;
    }
    return this.bpm;
  }

  async decode(arrayBuffer) {
    this._ensureCtx();
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  useMetronome() {
    this.mode = 'metronome';
    this.buffer = null;
  }

  useTrack(buffer, offsetMs) {
    this.mode = 'track';
    this.buffer = buffer;
    this.offsetMs = offsetMs || 0;
  }

  async start() {
    this._ensureCtx();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.stop();

    this.startTime = this.ctx.currentTime + 0.2;
    this.nextTick = 0;
    this.running = true;

    if (this.mode === 'track' && this.buffer) {
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      const from = Math.max(0, Math.min(this.offsetMs / 1000, this.buffer.duration - 0.1));
      src.buffer = this.buffer;
      src.loop = true;
      src.loopStart = from;
      src.loopEnd = this.buffer.duration;
      gain.gain.value = 0.85;
      src.connect(gain).connect(this.master);
      // Первая доля сетки совпадает с моментом, с которого начинается трек.
      src.start(this.startTime, from);
      this.source = src;
    }

    this.timer = setInterval(() => this._schedule(), LOOKAHEAD_MS);
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        /* уже остановлен */
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  _schedule() {
    const perTick = this.spb / 2; // восьмые
    const horizon = this.ctx.currentTime + SCHEDULE_AHEAD;
    while (this.startTime + this.nextTick * perTick < horizon) {
      this._voice(this.nextTick, this.startTime + this.nextTick * perTick);
      this.nextTick++;
    }
  }

  _voice(tick, at) {
    const beat = Math.floor(tick / 2) % 4;
    const onBeat = tick % 2 === 0;

    if (this.mode === 'metronome') {
      if (onBeat && (beat === 0 || beat === 2)) this._kick(at);
      if (onBeat && (beat === 1 || beat === 3)) this._snare(at);
      this._hat(at, onBeat ? 0.16 : 0.08);
    } else if (this.click && onBeat) {
      this._hat(at, beat === 0 ? 0.3 : 0.14);
    }
  }

  _kick(at) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.frequency.setValueAtTime(150, at);
    osc.frequency.exponentialRampToValueAtTime(48, at + 0.11);
    gain.gain.setValueAtTime(0.9, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.28);
    osc.connect(gain).connect(this.master);
    osc.start(at);
    osc.stop(at + 0.3);
  }

  _snare(at) {
    const noise = this.ctx.createBufferSource();
    const hp = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    noise.buffer = this.noiseBuf;
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    gain.gain.setValueAtTime(0.45, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
    noise.connect(hp).connect(gain).connect(this.master);
    noise.start(at);
    noise.stop(at + 0.2);

    const tone = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    tone.frequency.setValueAtTime(190, at);
    tg.gain.setValueAtTime(0.25, at);
    tg.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
    tone.connect(tg).connect(this.master);
    tone.start(at);
    tone.stop(at + 0.12);
  }

  _hat(at, level) {
    const noise = this.ctx.createBufferSource();
    const hp = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    noise.buffer = this.noiseBuf;
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    noise.connect(hp).connect(gain).connect(this.master);
    noise.start(at);
    noise.stop(at + 0.06);
  }
}
