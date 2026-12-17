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
const STALL_AFTER = 0.5;    // s com o vídeo parado sozinho antes de pedir o play de novo
const STABLE_AFTER = 5;     // s tocando sem parar para esquecer as paradas anteriores
const MAX_STALLS = 3;       // paradas seguidas até pedir um clique no vídeo
const BUFFER_LIMIT = 20;    // s carregando sem parar até desistir do player e abrir outro
const MAX_DRIFT = 3;        // diferença (s) que indica vídeo no ponto errado: volta o vídeo, não as notas
const RETRY_SEEK = 1.5;     // s de espera entre pedidos para voltar o vídeo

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
  /** o vídeo falhou no meio da partida e não deu para carregar de novo */
  onError?: (err: unknown) => void;
}

export class VideoClock {
  readonly video: VideoPlayer;
  readonly startInVideo: number;
  readonly leadIn: number;
  onBlocked?: () => void;
  onPlaying?: () => void;
  onError?: (err: unknown) => void;
  /** vídeo e volume pedidos em load(), para poder carregar de novo */
  private source: { id: string; volume: number } | null = null;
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
  private lastSeekReq = -Infinity;
  /** quando o vídeo começou a tocar (s) */
  private playingSince = 0;
  /** desde quando o vídeo está parado sem ninguém pedir, ou null */
  private stalledAt: number | null = null;
  private stalls = 0;
  /** desde quando o vídeo está carregando dados, ou null */
  private bufferingAt: number | null = null;

  constructor(video: VideoPlayer, { startInVideo, leadIn, onBlocked, onPlaying, onError }: VideoClockOptions) {
    this.video = video;
    this.startInVideo = startInVideo;
    this.leadIn = leadIn;
    this.onBlocked = onBlocked;
    this.onPlaying = onPlaying;
    this.onError = onError;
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
    this.source = { id: videoId, volume };
    await this.video.prepare(videoId, this.videoFrom, volume, (p) => (this.loadProgress = p));
    if (this.phase !== 'loading') {
      return;
    } // partida encerrada no meio do carregamento
    this.phase = 'preroll';
    this.last = performance.now() / 1000;
  }

  /** O player quebrou no meio da partida: carrega o vídeo de novo e continua de onde as notas pararam. */
  private async _reload(): Promise<void> {
    if (!this.source) {
      return;
    }
    console.log('[DBG] RELOAD', 'song', this.songTime.toFixed(2), 'err', String(this.video.error));
    this.phase = 'loading';
    this.bufferingAt = null;
    this.loadProgress = 0;
    this.playRequested = false;
    this.video.setClickable(false);
    this.video.discardPlayer(); // já se sabe que este não responde
    const from = Math.max(this.videoFrom, this.songTime + this.startInVideo);
    try {
      await this.video.prepare(this.source.id, from, this.source.volume, (p) => (this.loadProgress = p));
    } catch (e) {
      if (this.phase === 'loading') {
        this.onError?.(e);
      }
      return;
    }
    if (this.phase !== 'loading') {
      return;
    } // partida encerrada no meio do carregamento
    this.phase = 'starting';
    this.playRequested = true; // pausado: o resume() pede o play
    if (!this.paused) {
      this._requestPlay(performance.now() / 1000);
    }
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
    if (v.isPlaying) {
      // só começa com o vídeo no ponto certo; senão as notas pulariam junto com ele
      const expected = Math.max(this.videoFrom, this.songTime + this.startInVideo);
      if (Math.abs(v.time() - expected) > MAX_DRIFT) {
        this._seekBack(now, expected);
        return false;
      }
      this.phase = 'playing';
      this.playingSince = now;
      this.stalledAt = null;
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
      if (now - this.startReq > BLOCKED_AFTER && v.broken) {
        // não é bloqueio do navegador: o player está sem vídeo, clicar não adianta
        void this._reload();
        return false;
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

  /** Leva o vídeo de volta ao ponto das notas (com intervalo entre os pedidos). */
  private _seekBack(now: number, to: number): void {
    if (now - this.lastSeekReq > RETRY_SEEK) {
      this.lastSeekReq = now;
      console.log('[DBG] seekBack', to.toFixed(2), 'vid', this.video.time().toFixed(2), 'song', this.songTime.toFixed(2));
      this.video.seek(to);
    }
  }

  /**
   * O vídeo parou sem o jogo pedir (navegador, YouTube): pede o play de novo.
   * Se continuar parando, mostra o aviso para clicar no vídeo.
   */
  private _checkStalled(now: number): void {
    const v = this.video;
    if (v.isPlaying || v.isBuffering || v.ended) {
      this.stalledAt = null;
      if (v.isPlaying && now - this.playingSince > STABLE_AFTER) {
        this.stalls = 0;
      }
      return;
    }
    this.stalledAt ??= now;
    if (now - this.stalledAt < STALL_AFTER) {
      return;
    }
    this.stalledAt = null;
    this.stalls++;
    console.log('[DBG] stall', this.stalls, 'state', v.state);
    this._requestPlay(now);
    if (this.stalls >= MAX_STALLS && !v.broken) {
      this.blockedShown = true;
      v.setClickable(true);
      this.onBlocked?.();
    }
  }

  private _bufferingTooLong(now: number): boolean {
    if ((this.phase !== 'playing' && this.phase !== 'starting') || !this.video.isBuffering) {
      this.bufferingAt = null;
      return false;
    }
    this.bufferingAt ??= now;
    return now - this.bufferingAt > BUFFER_LIMIT;
  }

  /** Avança o relógio; chamar uma vez por frame. */
  tick(): number {
    const now = performance.now() / 1000;
    const dbg = `${this.phase}|${this.video.state}`;
    if (dbg !== (this as any)._dbg) { (this as any)._dbg = dbg; console.log('[DBG] phase', dbg, 'song', this.songTime.toFixed(2), 'vid', this.video.player?.getCurrentTime?.()?.toFixed(2)); }
    const dt = now - this.last;
    this.last = now;
    if (this.paused) {
      return this.songTime;
    }

    if (this._bufferingTooLong(now)) {
      void this._reload();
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
        this._checkStalled(now);
        if (this.phase !== 'playing') {
          break;
        }
        const target = this.video.time() - this.startInVideo;
        // dt entra na conta porque, se a aba engasgou, o vídeo andou esse tempo de verdade
        if (Math.abs(target - this.songTime) - dt > MAX_DRIFT) {
          this.phase = 'starting'; // as notas esperam o vídeo voltar para o lugar
          this.startReq = this.lastPlayReq = now;
          this.blockedShown = false;
          this._seekBack(now, Math.max(0, this.songTime + this.startInVideo));
        } else if (Math.abs(target - this.songTime) > SNAP) {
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
    if (this.playRequested) { // inclui o play pedido ainda durante a contagem
      this.video.pause();
    }
  }

  resume(): void {
    if (!this.paused) {
      return;
    }
    this.paused = false;
    this.bufferingAt = null;
    const now = performance.now() / 1000;
    this.last = now;
    if (this.playRequested) {
      this._requestPlay(now, this.phase === 'preroll' ? 'preroll' : 'starting');
    }
  }

  stop(): void {
    this.phase = 'stopped';
    this.video.stop();
  }
}
