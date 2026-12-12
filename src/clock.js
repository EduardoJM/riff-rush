// Relógio da partida guiado pelo vídeo do YouTube.
//
// Tempo da música t = tempo do vídeo − startInVideo, onde startInVideo é o ponto
// do vídeo em que o tempo 0 do chart acontece.
//
// Fases:
//   loading   carregando o vídeo (t parado em −leadIn)
//   preroll   contagem até o ponto em que o vídeo começa; o play é pedido
//             antes, descontando a latência do player
//   starting  pediu play ao YouTube e espera ele começar de fato (t parado)
//   playing   t segue o vídeo (para junto se o vídeo carregar/pausar)

const BLOCKED_AFTER = 4;    // s esperando play antes de pedir um clique
const RETRY_PLAY = 0.75;    // o YouTube às vezes ignora o play durante transições
const SNAP = 1;             // diferença (s) a partir da qual o relógio pula direto para o vídeo
const SLEW = 0.5;           // abaixo disso, corrige variando a velocidade em até ±50%
// O YouTube só avisa que começou a tocar ~0,25 s depois de começar de fato. Na
// hora marcada o relógio segue andando por até GRACE s, supondo que o vídeo já
// começou, em vez de parar as notas esperando o aviso.
const GRACE = 0.5;

export class VideoClock {
  /**
   * @param {import('./video.js').VideoPlayer} video
   * @param {{ startInVideo:number, leadIn:number, onBlocked?:()=>void, onPlaying?:()=>void }} o
   */
  constructor(video, { startInVideo, leadIn, onBlocked, onPlaying }) {
    this.video = video;
    this.startInVideo = startInVideo;
    this.leadIn = leadIn;
    this.onBlocked = onBlocked;
    this.onPlaying = onPlaying;
    // o vídeo começa leadIn segundos antes da música (ou no 0, se não der)
    this.videoFrom = Math.max(0, startInVideo - leadIn);
    this.prerollEnd = this.videoFrom - startInVideo; // ≥ −leadIn
    this.t = -leadIn;
    this.phase = 'loading';
    this.paused = false;
    this.last = performance.now() / 1000;
    this.blockedShown = false;
    this.loadProgress = 0;
    this.playRequested = false;
  }

  async load(videoId, volume) {
    await this.video.prepare(videoId, this.videoFrom, volume, (p) => (this.loadProgress = p));
    if (this.phase !== 'loading') return; // partida encerrada no meio do carregamento
    this.phase = 'preroll';
    this.last = performance.now() / 1000;
  }

  get ended() {
    return this.phase === 'playing' && this.video.ended;
  }

  get blocked() {
    return this.phase === 'starting' && this.blockedShown;
  }

  get waiting() {
    return this.phase === 'loading' || this.phase === 'starting' ||
      (this.phase === 'playing' && this.video.isBuffering);
  }

  _requestPlay(now, phase = 'starting') {
    this.phase = phase;
    this.playRequested = true;
    this.startReq = now;
    this.lastPlayReq = now;
    this.blockedShown = false;
    this.video.play();
  }

  /** Confere se o vídeo já começou; se não, insiste e, no limite, pede um clique. */
  _checkStarted(now) {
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
  tick() {
    const now = performance.now() / 1000;
    const dt = now - this.last;
    this.last = now;
    if (this.paused) return this.t;

    switch (this.phase) {
      case 'preroll':
        this.t = Math.min(this.prerollEnd + GRACE, this.t + dt);
        // pede o play antes da hora, descontando o tempo que o player leva
        // para reagir: assim o vídeo já está rodando quando a contagem chega lá
        if (!this.playRequested && this.t >= this.prerollEnd - this.video.playLatency) {
          this._requestPlay(now, 'preroll');
        }
        if (this.playRequested && this._checkStarted(now)) break;
        // passou da hora e o vídeo não começou mesmo: espera parado
        if (this.t >= this.prerollEnd + GRACE) this.phase = 'starting';
        break;

      case 'starting':
        this._checkStarted(now);
        break;

      case 'playing': {
        const target = this.video.time() - this.startInVideo;
        if (Math.abs(target - this.t) > SNAP) {
          this.t = target; // seek ou vídeo travou muito: pula
        } else if (this.video.isPlaying) {
          // segue o vídeo sem saltos: anda dt e corrige a diferença aos poucos,
          // nunca parando nem pulando as notas na tela
          const err = target - (this.t + dt);
          this.t += dt + Math.max(-dt * SLEW, Math.min(dt * SLEW, err));
        }
        // vídeo pausado/carregando: as notas esperam paradas
        break;
      }
    }
    return this.t;
  }

  time() {
    return this.t;
  }

  /** Tempo exato agora (para julgar teclas entre dois frames). */
  peek() {
    // mesmo andamento das notas na tela (inclusive durante a correção suave)
    if (this.paused || this.phase !== 'playing' || !this.video.isPlaying) return this.t;
    return this.t + Math.min(0.1, performance.now() / 1000 - this.last);
  }

  pause() {
    this.paused = true;
    if (this.phase === 'playing' || this.phase === 'starting') this.video.pause();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    const now = performance.now() / 1000;
    this.last = now;
    if (this.phase === 'playing' || this.phase === 'starting') this._requestPlay(now);
  }

  stop() {
    this.phase = 'stopped';
    this.video.stop();
  }
}
