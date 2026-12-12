// Web Audio só para efeitos sonoros do jogo (a música vem do YouTube).

export class AudioEngine {
  constructor() {
    this.ctx = null;
  }

  ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = 0.25;
      this.sfx.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  /**
   * Baquetas batendo uma na outra (contagem 3, 2, 1).
   * Estalo de ruído filtrado + ressonância curta da madeira.
   */
  playSticks() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 1.6;
    out.connect(this.sfx);

    // estalo: rajada curta de ruído em banda alta
    if (!this._noise) {
      const len = Math.floor(ctx.sampleRate * 0.05);
      this._noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this._noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    const n = ctx.createBufferSource();
    n.buffer = this._noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200;
    bp.Q.value = 1.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.9, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    n.connect(bp).connect(ng).connect(out);
    n.start(t);
    n.stop(t + 0.05);

    // corpo: dois modos inarmônicos da madeira, decaindo rápido
    for (const [freq, amp, decay] of [[1850, 0.5, 0.06], [2780, 0.3, 0.04]]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq * 1.04, t);
      o.frequency.exponentialRampToValueAtTime(freq, t + 0.02);
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + decay + 0.01);
    }
  }

  /** Som de "erro" quando o jogador aperta a pista errada. */
  playMiss() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.15);
    f.type = 'lowpass';
    f.frequency.value = 900;
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(f).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.2);
  }
}
