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
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/** Nós do efeito de energia ativo. */
interface EnergyEffect {
  output: GainNode;
  sources: AudioScheduledSourceNode[];
}

export class AudioEngine {
  /** criado no primeiro ensure() (o navegador exige um gesto do usuário) */
  context: AudioContext | null = null;
  /** volume geral dos efeitos; existe sempre que context existe */
  private effectsGain: GainNode | null = null;
  private _noise: AudioBuffer | null = null;
  private _longNoise: AudioBuffer | null = null;
  private _crackle: AudioBuffer | null = null;
  /** null se o arquivo não carregou */
  private _applauseBuffer: Promise<AudioBuffer | null> | null = null;
  private _applausePlaying: ApplausePlayback | null = null;
  private _energyEffect: EnergyEffect | null = null;

  ensure(): AudioContext {
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const context = new AudioContextClass({ latencyHint: 'interactive' });
      const effectsGain = context.createGain();
      effectsGain.gain.value = 0.25;
      effectsGain.connect(context.destination);
      this.context = context;
      this.effectsGain = effectsGain;
      // carrega os aplausos já agora, para estarem prontos no primeiro marco
      this._loadApplause(context);
    }
    if (this.context.state === 'suspended') {
      void this.context.resume();
    }
    return this.context;
  }

  /**
   * Baquetas batendo uma na outra (contagem 3, 2, 1).
   * Estalo de ruído filtrado + ressonância curta da madeira.
   */
  playSticks(): void {
    const { context, effectsGain } = this;
    if (!context || !effectsGain) {
      return;
    }
    const now = context.currentTime;
    const output = context.createGain();
    output.gain.value = 1.6;
    output.connect(effectsGain);

    // estalo: rajada curta de ruído em banda alta
    if (!this._noise) {
      const length = Math.floor(context.sampleRate * 0.05);
      this._noise = context.createBuffer(1, length, context.sampleRate);
      const samples = this._noise.getChannelData(0);
      for (let i = 0; i < length; i++) {
        samples[i] = Math.random() * 2 - 1;
      }
    }
    const burst = context.createBufferSource();
    burst.buffer = this._noise;
    const bandpass = context.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 3200;
    bandpass.Q.value = 1.2;
    const burstGain = context.createGain();
    burstGain.gain.setValueAtTime(0.9, now);
    burstGain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    burst.connect(bandpass).connect(burstGain).connect(output);
    burst.start(now);
    burst.stop(now + 0.05);

    // corpo: dois modos inarmônicos da madeira, decaindo rápido
    for (const [frequency, amplitude, decay] of [[1850, 0.5, 0.06], [2780, 0.3, 0.04]]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency * 1.04, now);
      oscillator.frequency.exponentialRampToValueAtTime(frequency, now + 0.02);
      gain.gain.setValueAtTime(amplitude, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + decay);
      oscillator.connect(gain).connect(output);
      oscillator.start(now);
      oscillator.stop(now + decay + 0.01);
    }
  }

  /**
   * Pista subindo no começo da partida: "whoosh" de ruído que sobe de tom,
   * zumbido grave de motor junto e uma batida seca quando ela trava no lugar.
   * @param duration duração da subida (s); a batida cai no fim
   */
  playRise(duration: number): void {
    const { context, effectsGain } = this;
    if (!context || !effectsGain) {
      return;
    }
    const now = context.currentTime;
    const end = now + duration;
    const output = context.createGain();
    output.gain.value = 1.2;
    output.connect(effectsGain);

    // whoosh: ruído em banda que vai do grave ao agudo, crescendo até o fim
    const bandpass = context.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.Q.value = 1.4;
    bandpass.frequency.setValueAtTime(250, now);
    bandpass.frequency.exponentialRampToValueAtTime(2600, end);
    const whoosh = context.createGain();
    whoosh.gain.setValueAtTime(0.001, now);
    whoosh.gain.exponentialRampToValueAtTime(0.9, end - 0.05);
    whoosh.gain.exponentialRampToValueAtTime(0.001, end + 0.25);
    const noise = context.createBufferSource();
    noise.buffer = this._whiteNoise(context);
    noise.connect(bandpass).connect(whoosh).connect(output);
    noise.start(now, Math.random() * 0.2);
    noise.stop(end + 0.3);

    // motor: dente de serra grave abafado, subindo junto com a pista
    const motor = context.createOscillator();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(55, now);
    motor.frequency.exponentialRampToValueAtTime(140, end);
    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 400;
    const motorGain = context.createGain();
    motorGain.gain.setValueAtTime(0.001, now);
    motorGain.gain.exponentialRampToValueAtTime(0.35, now + 0.15);
    motorGain.gain.setValueAtTime(0.35, end - 0.05);
    motorGain.gain.exponentialRampToValueAtTime(0.001, end + 0.08);
    motor.connect(lowpass).connect(motorGain).connect(output);
    motor.start(now);
    motor.stop(end + 0.1);

    // batida: tom grave caindo, quando a pista chega no lugar
    const thud = context.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(150, end);
    thud.frequency.exponentialRampToValueAtTime(45, end + 0.2);
    const thudGain = context.createGain();
    thudGain.gain.setValueAtTime(1.2, end);
    thudGain.gain.exponentialRampToValueAtTime(0.001, end + 0.3);
    thud.connect(thudGain).connect(output);
    thud.start(end);
    thud.stop(end + 0.32);
  }

  /** Carrega public/effects/applause.mp3 (uma vez). */
  private _loadApplause(context: AudioContext): void {
    const base = import.meta.env?.BASE_URL ?? '/';
    this._applauseBuffer = fetch(base + 'effects/applause.mp3')
      .then((response) => response.arrayBuffer())
      .then((data) => context.decodeAudioData(data))
      .catch((error: unknown) => {
        console.warn('não foi possível carregar os aplausos', error);
        return null;
      });
  }

  /**
   * Plateia aplaudindo (marcos de combo). level 0, 1, 2… deixa os aplausos
   * mais altos e mais longos a cada marco. Resolve com a duração tocada
   * (0 se o arquivo não carregou).
   */
  async playApplause(level = 0): Promise<number> {
    const { context, effectsGain } = this;
    if (!context || !effectsGain || !this._applauseBuffer) {
      return 0;
    }
    const buffer = await this._applauseBuffer;
    if (!buffer) {
      return 0;
    }
    const cappedLevel = Math.min(level, 4);
    const now = context.currentTime;
    const volume = APPLAUSE_VOLUME * (1 + cappedLevel * 0.25);  // mais alto a cada marco
    const duration = Math.min(buffer.duration, 2.5 + cappedLevel);  // e mais longo
    const fade = Math.min(1.2, duration * 0.4);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.08);
    gain.gain.setValueAtTime(volume, now + duration - fade);
    gain.gain.linearRampToValueAtTime(0, now + duration);
    source.connect(gain).connect(effectsGain);
    source.start(now);
    source.stop(now + duration + 0.05);
    this._applausePlaying = { source, gain };
    source.onended = () => {
      if (this._applausePlaying?.source === source) {
        this._applausePlaying = null;
      }
    };
    return duration;
  }

  /** Corta os aplausos que estiverem tocando (com um fade curto). */
  stopApplause(): void {
    const playing = this._applausePlaying;
    if (!playing || !this.context) {
      return;
    }
    const now = this.context.currentTime;
    playing.gain.gain.cancelScheduledValues(now);
    playing.gain.gain.setValueAtTime(playing.gain.gain.value, now);
    playing.gain.gain.linearRampToValueAtTime(0, now + 0.15);
    playing.source.stop(now + 0.2);
    this._applausePlaying = null;
  }

  /** Buffer de ruído branco reaproveitado pelos efeitos (1,5 s). */
  private _whiteNoise(context: AudioContext): AudioBuffer {
    if (!this._longNoise) {
      const length = Math.floor(context.sampleRate * 1.5);
      this._longNoise = context.createBuffer(1, length, context.sampleRate);
      const samples = this._longNoise.getChannelData(0);
      for (let i = 0; i < length; i++) {
        samples[i] = Math.random() * 2 - 1;
      }
    }
    return this._longNoise;
  }

  /**
   * Raio: estalo elétrico seco (ruído agudo picotado) seguido de um
   * estrondo grave curto. Curto o bastante para não brigar com a música.
   */
  playThunder(): void {
    const { context, effectsGain } = this;
    if (!context || !effectsGain) {
      return;
    }
    const now = context.currentTime;
    const noise = this._whiteNoise(context);
    const output = context.createGain();
    output.gain.value = 1.4;
    output.connect(effectsGain);

    // estalo: 3–5 rajadas agudas bem curtas, como o raio tremulando
    const highpass = context.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 1800;
    const crack = context.createGain();
    crack.gain.setValueAtTime(0, now);
    let burstTime = now;
    const bursts = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < bursts; i++) {
      const peak = (i === 0 ? 1 : 0.4 + Math.random() * 0.5) * (1 - i / (bursts + 1));
      crack.gain.setValueAtTime(peak, burstTime);
      crack.gain.exponentialRampToValueAtTime(0.001, burstTime + 0.035);
      burstTime += 0.04 + Math.random() * 0.05;
    }
    const crackSource = context.createBufferSource();
    crackSource.buffer = noise;
    crackSource.connect(highpass).connect(crack).connect(output);
    crackSource.start(now, Math.random() * 0.5);
    crackSource.stop(burstTime + 0.05);

    // estalo tonal: um "zap" descendente
    const zap = context.createOscillator();
    const zapGain = context.createGain();
    zap.type = 'square';
    zap.frequency.setValueAtTime(2400, now);
    zap.frequency.exponentialRampToValueAtTime(180, now + 0.12);
    zapGain.gain.setValueAtTime(0.18, now);
    zapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    zap.connect(zapGain).connect(output);
    zap.start(now);
    zap.stop(now + 0.13);

    // estrondo: ruído grave, sobe rápido e some em ~1 s
    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(900, now);
    lowpass.frequency.exponentialRampToValueAtTime(120, now + 1);
    const rumble = context.createGain();
    rumble.gain.setValueAtTime(0.001, now);
    rumble.gain.exponentialRampToValueAtTime(1.3, now + 0.04);
    rumble.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    const rumbleSource = context.createBufferSource();
    rumbleSource.buffer = noise;
    rumbleSource.connect(lowpass).connect(rumble).connect(output);
    rumbleSource.start(now, Math.random() * 0.3);
    rumbleSource.stop(now + 1.15);
  }

  /**
   * Amplificador batendo no chão: baque grave que afunda, pancada seca da
   * caixa e as molas do reverb chacoalhando. `strength` (0 a 1) é a força da batida.
   */
  playThud(strength: number): void {
    const { context, effectsGain } = this;
    if (!context || !effectsGain || strength <= 0) {
      return;
    }
    const now = context.currentTime;
    const output = context.createGain();
    output.gain.value = 1.6 * strength;
    output.connect(effectsGain);

    // baque: senoide grave que cai de tom, como um peso no palco
    const boom = context.createOscillator();
    const boomGain = context.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(130, now);
    boom.frequency.exponentialRampToValueAtTime(42, now + 0.25);
    boomGain.gain.setValueAtTime(0.001, now);
    boomGain.gain.exponentialRampToValueAtTime(1.2, now + 0.008);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    boom.connect(boomGain).connect(output);
    boom.start(now);
    boom.stop(now + 0.5);

    // pancada da caixa: ruído curto em torno de 500 Hz
    const knock = context.createBiquadFilter();
    knock.type = 'bandpass';
    knock.frequency.value = 520;
    knock.Q.value = 1.2;
    const knockGain = context.createGain();
    knockGain.gain.setValueAtTime(0.9, now);
    knockGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    const knockSource = context.createBufferSource();
    knockSource.buffer = this._whiteNoise(context);
    knockSource.connect(knock).connect(knockGain).connect(output);
    knockSource.start(now, Math.random() * 0.5);
    knockSource.stop(now + 0.14);

    // molas do reverb: tons metálicos desafinados, tremendo e sumindo
    const springGain = context.createGain();
    springGain.gain.setValueAtTime(0.12 * strength, now + 0.01);
    springGain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    springGain.connect(output);
    const wobble = context.createOscillator();
    const wobbleDepth = context.createGain();
    wobble.frequency.value = 23;
    wobbleDepth.gain.value = 18;
    wobble.connect(wobbleDepth);
    for (const frequency of [233, 311, 467]) {
      const spring = context.createOscillator();
      spring.type = 'triangle';
      spring.frequency.value = frequency * (0.98 + Math.random() * 0.04);
      wobbleDepth.connect(spring.frequency);
      spring.connect(springGain);
      spring.start(now);
      spring.stop(now + 0.75);
    }
    wobble.start(now);
    wobble.stop(now + 0.75);
  }

  /** Curva de saturação suave (tanh) para o WaveShaper. */
  private _softClip(drive: number): Float32Array<ArrayBuffer> {
    const size = 1024, curve = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const x = (i / (size - 1)) * 2 - 1;
      curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
    }
    return curve;
  }

  /** Buffer de estalos esparsos (amplificador "fritando"), em loop. */
  private _crackleBuffer(context: AudioContext): AudioBuffer {
    if (!this._crackle) {
      const length = Math.floor(context.sampleRate * 2);
      this._crackle = context.createBuffer(1, length, context.sampleRate);
      const samples = this._crackle.getChannelData(0);
      for (let i = 0; i < length; i++) {
        if (Math.random() < 0.0006) {
          const amplitude = (0.3 + Math.random() * 0.7) * (Math.random() < 0.5 ? -1 : 1);
          const width = 20 + Math.floor(Math.random() * 60);
          for (let j = 0; j < width && i + j < length; j++) {
            samples[i + j] += amplitude * Math.exp(-j / (width * 0.25)) * (Math.random() * 2 - 1);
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
  setEnergyEffect(enabled: boolean): void {
    const { context, effectsGain } = this;
    const effect = this._energyEffect;
    if (!context || !effectsGain || enabled === !!effect) {
      return;
    }
    const now = context.currentTime;

    if (effect) {
      // desligando
      this._energyEffect = null;
      effect.output.gain.cancelScheduledValues(now);
      effect.output.gain.setValueAtTime(effect.output.gain.value, now);
      effect.output.gain.linearRampToValueAtTime(0, now + 0.4);
      for (const source of effect.sources) {
        source.stop(now + 0.45);
      }
      return;
    }

    const output = context.createGain();
    output.gain.setValueAtTime(0, now);
    output.gain.linearRampToValueAtTime(0.3, now + 0.25);
    output.connect(effectsGain);

    const shaper = context.createWaveShaper();
    shaper.curve = this._softClip(5);
    shaper.oversample = '2x';
    const tone = context.createBiquadFilter();   // tira o agudo áspero do clip
    tone.type = 'lowpass';
    tone.frequency.value = 1600;
    tone.Q.value = 0.8;
    shaper.connect(tone).connect(output);

    // zumbido elétrico grave (60 Hz + harmônicos), saturado
    const hum = context.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 60;
    const humGain = context.createGain();
    humGain.gain.value = 0.35;
    hum.connect(humGain).connect(shaper);

    // chiado de fuzz: ruído em banda média, com o filtro "respirando" devagar
    const fuzz = context.createBufferSource();
    fuzz.buffer = this._whiteNoise(context);
    fuzz.loop = true;
    const bandpass = context.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1100;
    bandpass.Q.value = 0.9;
    const fuzzGain = context.createGain();
    fuzzGain.gain.value = 0.22;
    fuzz.connect(bandpass).connect(fuzzGain).connect(shaper);
    const wobble = context.createOscillator();
    wobble.frequency.value = 0.35;
    const wobbleGain = context.createGain();
    wobbleGain.gain.value = 500;
    wobble.connect(wobbleGain).connect(bandpass.frequency);

    // estalos esparsos, também passando pela saturação
    const crackle = context.createBufferSource();
    crackle.buffer = this._crackleBuffer(context);
    crackle.loop = true;
    const crackleGain = context.createGain();
    crackleGain.gain.value = 0.7;
    crackle.connect(crackleGain).connect(shaper);

    const sources = [hum, fuzz, wobble, crackle];
    for (const source of sources) {
      source.start(now);
    }
    this._energyEffect = { output, sources };
  }

  /** Som de "erro" quando o jogador aperta a pista errada. */
  playMiss(): void {
    const { context, effectsGain } = this;
    if (!context || !effectsGain) {
      return;
    }
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    oscillator.type = 'sawtooth';
    oscillator.frequency.setValueAtTime(110, now);
    oscillator.frequency.exponentialRampToValueAtTime(55, now + 0.15);
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    gain.gain.setValueAtTime(0.6, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    oscillator.connect(filter).connect(gain).connect(effectsGain);
    oscillator.start(now);
    oscillator.stop(now + 0.2);
  }
}
