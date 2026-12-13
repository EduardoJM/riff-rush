// Web Audio só para efeitos sonoros do jogo (a música vem do YouTube).

// volume dos aplausos no primeiro marco (relativo aos demais efeitos)
const APPLAUSE_VOLUME = 1.2;

declare global {
  interface Window {
    /** Safari antigo */
    webkitAudioContext?: typeof AudioContext;
  }
}

/** Aplausos tocando agora (para poder cortar). */
interface ApplausePlayback {
  src: AudioBufferSourceNode;
  g: GainNode;
}

/** Nós do efeito de energia ativo. */
interface EnergyFx {
  out: GainNode;
  sources: AudioScheduledSourceNode[];
}

export class AudioEngine {
  /** criado no primeiro ensure() (o navegador exige um gesto do usuário) */
  ctx: AudioContext | null = null;
  /** volume geral dos efeitos; existe sempre que ctx existe */
  private sfx: GainNode | null = null;
  private _noise: AudioBuffer | null = null;
  private _longNoise: AudioBuffer | null = null;
  private _crackle: AudioBuffer | null = null;
  /** null se o arquivo não carregou */
  private _applauseBuf: Promise<AudioBuffer | null> | null = null;
  private _applauseNow: ApplausePlayback | null = null;
  private _energyFx: EnergyFx | null = null;

  ensure(): AudioContext {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx({ latencyHint: 'interactive' });
      const sfx = ctx.createGain();
      sfx.gain.value = 0.25;
      sfx.connect(ctx.destination);
      this.ctx = ctx;
      this.sfx = sfx;
      // carrega os aplausos já agora, para estarem prontos no primeiro marco
      this._loadApplause(ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Baquetas batendo uma na outra (contagem 3, 2, 1).
   * Estalo de ruído filtrado + ressonância curta da madeira.
   */
  playSticks(): void {
    const { ctx, sfx } = this;
    if (!ctx || !sfx) {
      return;
    }
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 1.6;
    out.connect(sfx);

    // estalo: rajada curta de ruído em banda alta
    if (!this._noise) {
      const len = Math.floor(ctx.sampleRate * 0.05);
      this._noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this._noise.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = Math.random() * 2 - 1;
      }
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

  /**
   * Pista subindo no começo da partida: "whoosh" de ruído que sobe de tom,
   * zumbido grave de motor junto e uma batida seca quando ela trava no lugar.
   * @param duration duração da subida (s); a batida cai no fim
   */
  playRise(duration: number): void {
    const { ctx, sfx } = this;
    if (!ctx || !sfx) {
      return;
    }
    const t = ctx.currentTime;
    const end = t + duration;
    const out = ctx.createGain();
    out.gain.value = 1.2;
    out.connect(sfx);

    // whoosh: ruído em banda que vai do grave ao agudo, crescendo até o fim
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(250, t);
    bp.frequency.exponentialRampToValueAtTime(2600, end);
    const whoosh = ctx.createGain();
    whoosh.gain.setValueAtTime(0.001, t);
    whoosh.gain.exponentialRampToValueAtTime(0.9, end - 0.05);
    whoosh.gain.exponentialRampToValueAtTime(0.001, end + 0.25);
    const noise = ctx.createBufferSource();
    noise.buffer = this._whiteNoise(ctx);
    noise.connect(bp).connect(whoosh).connect(out);
    noise.start(t, Math.random() * 0.2);
    noise.stop(end + 0.3);

    // motor: dente de serra grave abafado, subindo junto com a pista
    const motor = ctx.createOscillator();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(55, t);
    motor.frequency.exponentialRampToValueAtTime(140, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    const motorGain = ctx.createGain();
    motorGain.gain.setValueAtTime(0.001, t);
    motorGain.gain.exponentialRampToValueAtTime(0.35, t + 0.15);
    motorGain.gain.setValueAtTime(0.35, end - 0.05);
    motorGain.gain.exponentialRampToValueAtTime(0.001, end + 0.08);
    motor.connect(lp).connect(motorGain).connect(out);
    motor.start(t);
    motor.stop(end + 0.1);

    // batida: tom grave caindo, quando a pista chega no lugar
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(150, end);
    thud.frequency.exponentialRampToValueAtTime(45, end + 0.2);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(1.2, end);
    thudGain.gain.exponentialRampToValueAtTime(0.001, end + 0.3);
    thud.connect(thudGain).connect(out);
    thud.start(end);
    thud.stop(end + 0.32);
  }

  /** Carrega public/effects/applause.mp3 (uma vez). */
  private _loadApplause(ctx: AudioContext): void {
    const base = import.meta.env?.BASE_URL ?? '/';
    this._applauseBuf = fetch(base + 'effects/applause.mp3')
      .then((r) => r.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .catch((e: unknown) => {
        console.warn('não foi possível carregar os aplausos', e);
        return null;
      });
  }

  /**
   * Plateia aplaudindo (marcos de combo). level 0, 1, 2… deixa os aplausos
   * mais altos e mais longos a cada marco. Resolve com a duração tocada
   * (0 se o arquivo não carregou).
   */
  async playApplause(level = 0): Promise<number> {
    const { ctx, sfx } = this;
    if (!ctx || !sfx || !this._applauseBuf) {
      return 0;
    }
    const buf = await this._applauseBuf;
    if (!buf) {
      return 0;
    }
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
    src.connect(g).connect(sfx);
    src.start(t);
    src.stop(t + len + 0.05);
    this._applauseNow = { src, g };
    src.onended = () => {
      if (this._applauseNow?.src === src) {
        this._applauseNow = null;
      }
    };
    return len;
  }

  /** Corta os aplausos que estiverem tocando (com um fade curto). */
  stopApplause(): void {
    const a = this._applauseNow;
    if (!a || !this.ctx) {
      return;
    }
    const t = this.ctx.currentTime;
    a.g.gain.cancelScheduledValues(t);
    a.g.gain.setValueAtTime(a.g.gain.value, t);
    a.g.gain.linearRampToValueAtTime(0, t + 0.15);
    a.src.stop(t + 0.2);
    this._applauseNow = null;
  }

  /** Buffer de ruído branco reaproveitado pelos efeitos (1,5 s). */
  private _whiteNoise(ctx: AudioContext): AudioBuffer {
    if (!this._longNoise) {
      const len = Math.floor(ctx.sampleRate * 1.5);
      this._longNoise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this._longNoise.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = Math.random() * 2 - 1;
      }
    }
    return this._longNoise;
  }

  /**
   * Raio: estalo elétrico seco (ruído agudo picotado) seguido de um
   * estrondo grave curto. Curto o bastante para não brigar com a música.
   */
  playThunder(): void {
    const { ctx, sfx } = this;
    if (!ctx || !sfx) {
      return;
    }
    const t = ctx.currentTime;
    const noise = this._whiteNoise(ctx);
    const out = ctx.createGain();
    out.gain.value = 1.4;
    out.connect(sfx);

    // estalo: 3–5 rajadas agudas bem curtas, como o raio tremulando
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const crack = ctx.createGain();
    crack.gain.setValueAtTime(0, t);
    let at = t;
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const peak = (i === 0 ? 1 : 0.4 + Math.random() * 0.5) * (1 - i / (n + 1));
      crack.gain.setValueAtTime(peak, at);
      crack.gain.exponentialRampToValueAtTime(0.001, at + 0.035);
      at += 0.04 + Math.random() * 0.05;
    }
    const cs = ctx.createBufferSource();
    cs.buffer = noise;
    cs.connect(hp).connect(crack).connect(out);
    cs.start(t, Math.random() * 0.5);
    cs.stop(at + 0.05);

    // estalo tonal: um "zap" descendente
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(2400, t);
    o.frequency.exponentialRampToValueAtTime(180, t + 0.12);
    og.gain.setValueAtTime(0.18, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(og).connect(out);
    o.start(t);
    o.stop(t + 0.13);

    // estrondo: ruído grave, sobe rápido e some em ~1 s
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 1);
    const rumble = ctx.createGain();
    rumble.gain.setValueAtTime(0.001, t);
    rumble.gain.exponentialRampToValueAtTime(1.3, t + 0.04);
    rumble.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    const rs = ctx.createBufferSource();
    rs.buffer = noise;
    rs.connect(lp).connect(rumble).connect(out);
    rs.start(t, Math.random() * 0.3);
    rs.stop(t + 1.15);
  }

  /** Curva de saturação suave (tanh) para o WaveShaper. */
  private _softClip(k: number): Float32Array<ArrayBuffer> {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      c[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return c;
  }

  /** Buffer de estalos esparsos (amplificador "fritando"), em loop. */
  private _crackleBuffer(ctx: AudioContext): AudioBuffer {
    if (!this._crackle) {
      const len = Math.floor(ctx.sampleRate * 2);
      this._crackle = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this._crackle.getChannelData(0);
      for (let i = 0; i < len; i++) {
        if (Math.random() < 0.0006) {
          const amp = (0.3 + Math.random() * 0.7) * (Math.random() < 0.5 ? -1 : 1);
          const w = 20 + Math.floor(Math.random() * 60);
          for (let j = 0; j < w && i + j < len; j++) {
            d[i + j] += amp * Math.exp(-j / (w * 0.25)) * (Math.random() * 2 - 1);
          }
        }
      }
    }
    return this._crackle;
  }

  /**
   * Distorção leve enquanto a energia está ativa: zumbido de amplificador
   * saturado + chiado de fuzz + estalos. Não tem nota definida, para não
   * desafinar com a música. Chamar a cada quadro é seguro (só age na troca).
   */
  setEnergyFx(on: boolean): void {
    const { ctx, sfx } = this;
    const fx = this._energyFx;
    if (!ctx || !sfx || on === !!fx) {
      return;
    }
    const t = ctx.currentTime;

    if (fx) {
      // desligando
      this._energyFx = null;
      fx.out.gain.cancelScheduledValues(t);
      fx.out.gain.setValueAtTime(fx.out.gain.value, t);
      fx.out.gain.linearRampToValueAtTime(0, t + 0.4);
      for (const src of fx.sources) {
        src.stop(t + 0.45);
      }
      return;
    }

    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.3, t + 0.25);
    out.connect(sfx);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this._softClip(5);
    shaper.oversample = '2x';
    const tone = ctx.createBiquadFilter();   // tira o agudo áspero do clip
    tone.type = 'lowpass';
    tone.frequency.value = 1600;
    tone.Q.value = 0.8;
    shaper.connect(tone).connect(out);

    // zumbido elétrico grave (60 Hz + harmônicos), saturado
    const hum = ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 60;
    const humG = ctx.createGain();
    humG.gain.value = 0.35;
    hum.connect(humG).connect(shaper);

    // chiado de fuzz: ruído em banda média, com o filtro "respirando" devagar
    const fuzz = ctx.createBufferSource();
    fuzz.buffer = this._whiteNoise(ctx);
    fuzz.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 0.9;
    const fuzzG = ctx.createGain();
    fuzzG.gain.value = 0.22;
    fuzz.connect(bp).connect(fuzzG).connect(shaper);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.35;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 500;
    lfo.connect(lfoG).connect(bp.frequency);

    // estalos esparsos, também passando pela saturação
    const crk = ctx.createBufferSource();
    crk.buffer = this._crackleBuffer(ctx);
    crk.loop = true;
    const crkG = ctx.createGain();
    crkG.gain.value = 0.7;
    crk.connect(crkG).connect(shaper);

    const sources = [hum, fuzz, lfo, crk];
    for (const src of sources) {
      src.start(t);
    }
    this._energyFx = { out, sources };
  }

  /** Som de "erro" quando o jogador aperta a pista errada. */
  playMiss(): void {
    const { ctx, sfx } = this;
    if (!ctx || !sfx) {
      return;
    }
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
    o.connect(f).connect(g).connect(sfx);
    o.start(t);
    o.stop(t + 0.2);
  }
}
