// Relógio da partida guiado pelo vídeo do YouTube.
//
// Tempo da música (songTime) = tempo do vídeo − startInVideo, onde startInVideo é o ponto
// do vídeo em que o tempo 0 do chart acontece.
//
// Fases:
//   loading   carregando o vídeo (songTime parado em −leadIn)
//   preroll   contagem até o ponto em que o vídeo começa; o play é pedido
//             antes, descontando a latência do player
//   starting  pediu play ao YouTube e espera ele começar de fato (songTime parado)
//   playing   songTime segue o vídeo (para junto se o vídeo carregar/pausar)

import type { VideoPlayer } from './video.ts';

const BLOCKED_AFTER = 4;    // s esperando play antes de pedir um clique
const RETRY_PLAY = 0.75;    // o YouTube às vezes ignora o play durante transições
const SNAP = 1;             // diferença (s) a partir da qual o relógio pula direto para o vídeo
const SLEW = 0.5;           // abaixo disso, corrige variando a velocidade em até ±50%
// O YouTube só avisa que começou a tocar ~0,25 s depois de começar de fato. Na
// hora marcada o relógio segue andando por até GRACE s, supondo que o vídeo já
// começou, em vez de parar as notas esperando o aviso.
const GRACE = 0.5;

export type ClockPhase = 'loading' | 'preroll' | 'starting' | 'playing' | 'stopped';

export interface VideoClockOptions {
  /** ponto do vídeo (s) em que acontece o tempo 0 do chart */
  startInVideo: number;
  /** segundos de contagem antes do tempo 0 */
  leadIn: number;
  /** o navegador bloqueou o play: precisa de um clique no vídeo */
  onBlocked?: () => void;
  /** o vídeo começou a tocar de fato */
  onPlaying?: () => void;
}

export class VideoClock {
  readonly video: VideoPlayer;
  readonly startInVideo: number;
  readonly leadIn: number;
  onBlocked?: () => void;
  onPlaying?: () => void;
  readonly videoFrom: number;
  readonly prerollEnd: number;
  /** tempo da música (s); negativo durante a contagem */
  songTime: number;
  phase: ClockPhase;
  paused: boolean;
  last: number;
  blockedShown: boolean;
  loadProgress: number;
  playRequested: boolean;
  startReq = 0;
  lastPlayReq = 0;

  constructor(video: VideoPlayer, { startInVideo, leadIn, onBlocked, onPlaying }: VideoClockOptions) {
    this.video = video;
    this.startInVideo = startInVideo;
    this.leadIn = leadIn;
    this.onBlocked = onBlocked;
    this.onPlaying = onPlaying;
    // o vídeo começa leadIn segundos antes da música (ou no 0, se não der)
    this.videoFrom = Math.max(0, startInVideo - leadIn);
    this.prerollEnd = this.videoFrom - startInVideo; // ≥ −leadIn
    this.songTime = -leadIn;
    this.phase = 'loading';
    this.paused = false;
    this.last = performance.now() / 1000;
    this.blockedShown = false;
    this.loadProgress = 0;
    this.playRequested = false;
  }

  async load(videoId: string, volume: number): Promise<void> {
    await this.video.prepare(videoId, this.videoFrom, volume, (p) => (this.loadProgress = p));
    if (this.phase !== 'loading') {
      return;
    } // partida encerrada no meio do carregamento
    this.phase = 'preroll';
    this.last = performance.now() / 1000;
  }

  get ended(): boolean {
    return this.phase === 'playing' && this.video.ended;
  }

  get blocked(): boolean {
    return this.phase === 'starting' && this.blockedShown;
  }

  get waiting(): boolean {
    return this.phase === 'loading' || this.phase === 'starting' ||
      (this.phase === 'playing' && this.video.isBuffering);
  }

  private _requestPlay(now: number, phase: ClockPhase = 'starting'): void {
    this.phase = phase;
    this.playRequested = true;
    this.startReq = now;
    this.lastPlayReq = now;
    this.blockedShown = false;
    this.video.play();
  }

  /** Confere se o vídeo já começou; se não, insiste e, no limite, pede um clique. */
  private _checkStarted(now: number): boolean {
    const v = this.video;
    // só confia no tempo do vídeo quando ele já está no ponto pedido
    if (v.isPlaying && v.time() >= this.videoFrom - 1) {
      this.phase = 'playing';
      v.notePlayLatency(v.startDelay(now - this.startReq, this.videoFrom));
      v.setClickable(false);
      this.onPlaying?.();
      return true;
    }
    if (!v.isPlaying && !v.isBuffering) {
      if (now - this.lastPlayReq > RETRY_PLAY) {
        this.lastPlayReq = now;
        v.play();
      }
      if (now - this.startReq > BLOCKED_AFTER && !this.blockedShown) {
        // navegador bloqueou o play com som: precisa de um clique no vídeo
        this.blockedShown = true;
        v.setClickable(true);
        this.onBlocked?.();
      }
    }
    return false;
  }

  /** Avança o relógio; chamar uma vez por frame. */
  tick(): number {
    const now = performance.now() / 1000;
    const dt = now - this.last;
    this.last = now;
    if (this.paused) {
      return this.songTime;
    }

    switch (this.phase) {
      case 'preroll':
        this.songTime = Math.min(this.prerollEnd + GRACE, this.songTime + dt);
        // pede o play antes da hora, descontando o tempo que o player leva
        // para reagir: assim o vídeo já está rodando quando a contagem chega lá
        if (!this.playRequested && this.songTime >= this.prerollEnd - this.video.playLatency) {
          this._requestPlay(now, 'preroll');
        }
        if (this.playRequested && this._checkStarted(now)) {
          break;
        }
        // passou da hora e o vídeo não começou mesmo: espera parado
        if (this.songTime >= this.prerollEnd + GRACE) {
          this.phase = 'starting';
        }
        break;

      case 'starting':
        this._checkStarted(now);
        break;

      case 'playing': {
        const target = this.video.time() - this.startInVideo;
        if (Math.abs(target - this.songTime) > SNAP) {
          this.songTime = target; // seek ou vídeo travou muito: pula
        } else if (this.video.isPlaying) {
          // segue o vídeo sem saltos: anda dt e corrige a diferença aos poucos,
          // nunca parando nem pulando as notas na tela
          const err = target - (this.songTime + dt);
          this.songTime += dt + Math.max(-dt * SLEW, Math.min(dt * SLEW, err));
        }
        // vídeo pausado/carregando: as notas esperam paradas
        break;
      }
    }
    return this.songTime;
  }

  time(): number {
    return this.songTime;
  }

  /** Tempo exato agora (para julgar teclas entre dois frames). */
  peek(): number {
    // mesmo andamento das notas na tela (inclusive durante a correção suave)
    if (this.paused || this.phase !== 'playing' || !this.video.isPlaying) {
      return this.songTime;
    }
    return this.songTime + Math.min(0.1, performance.now() / 1000 - this.last);
  }

  pause(): void {
    this.paused = true;
    if (this.phase === 'playing' || this.phase === 'starting') {
      this.video.pause();
    }
  }

  resume(): void {
    if (!this.paused) {
      return;
    }
    this.paused = false;
    const now = performance.now() / 1000;
    this.last = now;
    if (this.phase === 'playing' || this.phase === 'starting') {
      this._requestPlay(now);
    }
  }

  stop(): void {
    this.phase = 'stopped';
    this.video.stop();
  }
}
