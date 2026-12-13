// Web Audio só para efeitos sonoros do jogo (a música vem do YouTube).

// volume dos aplausos no primeiro marco (relativo aos demais efeitos)
const APPLAUSE_VOLUME = 1.2;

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
      // carrega os aplausos já agora, para estarem prontos no primeiro marco
      this._loadApplause();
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

  /** Carrega public/effects/applause.mp3 (uma vez). */
  _loadApplause() {
    const base = import.meta.env?.BASE_URL ?? '/';
    this._applauseBuf = fetch(base + 'effects/applause.mp3')
      .then((r) => r.arrayBuffer())
      .then((data) => this.ctx.decodeAudioData(data))
      .catch((e) => {
        console.warn('não foi possível carregar os aplausos', e);
        return null;
      });
  }

  /**
   * Plateia aplaudindo (marcos de combo). level 0, 1, 2… deixa os aplausos
   * mais altos e mais longos a cada marco. Resolve com a duração tocada
   * (0 se o arquivo não carregou).
   */
  async playApplause(level = 0) {
    const ctx = this.ctx;
    if (!ctx || !this._applauseBuf) return 0;
    const buf = await this._applauseBuf;
    if (!buf) return 0;
    const lv = Math.min(level, 4);
    const t = ctx.currentTime;
    const vol = APPLAUSE_VOLUME * (1 + lv * 0.25);           // mais alto a cada marco
    const len = Math.min(buf.duration, 2.5 + lv);            // e mais longo
    const fade = Math.min(1.2, len * 0.4);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.08);
    g.gain.setValueAtTime(vol, t + len - fade);
    g.gain.linearRampToValueAtTime(0, t + len);
    src.connect(g).connect(this.sfx);
    src.start(t);
    src.stop(t + len + 0.05);
    this._applauseNow = { src, g };
    src.onended = () => { if (this._applauseNow?.src === src) this._applauseNow = null; };
    return len;
  }

  /** Corta os aplausos que estiverem tocando (com um fade curto). */
  stopApplause() {
    const a = this._applauseNow;
    if (!a) return;
    const t = this.ctx.currentTime;
    a.g.gain.cancelScheduledValues(t);
    a.g.gain.setValueAtTime(a.g.gain.value, t);
    a.g.gain.linearRampToValueAtTime(0, t + 0.15);
    a.src.stop(t + 0.2);
    this._applauseNow = null;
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
