// Player do YouTube exibido acima da pista. É a fonte da música e do relógio
// do jogo: o tempo das notas é derivado do tempo do vídeo.

import { messages, UserError } from './i18n/index.ts';
import type { Rect } from './utils/math/rect.ts';
import { loadApi, parseYouTubeId, YouTubeState } from './integrations/youtube.ts';

const PRELOAD_SECONDS = 8; // quanto do vídeo deixar no buffer antes da partida
// Às vezes o player falha ao buscar o vídeo e fica preto para sempre; só um
// player novo resolve. Espera (ms) pelo começo do vídeo em cada tentativa:
const START_TIMEOUTS: readonly number[] = [8000, 12000, 16000];
const CREATE_TIMEOUT = 15000; // ms esperando o player do YouTube abrir
/** erros do YouTube em que tentar de novo não adianta: vídeo não existe ou não pode ser incorporado */
const FATAL_ERRORS: readonly number[] = [100, 101, 150];
const SNAP = 0.25;   // diferença (s) a partir da qual o relógio pula direto para o tempo do vídeo
const BLEND = 0.12;  // fração da diferença corrigida por amostra (suaviza o tremor)

/** O preparo foi abandonado: a partida acabou ou outra começou. */
export class PrepareCancelled extends Error {
  constructor() {
    super('Carregamento do vídeo cancelado');
  }
}

export class VideoPlayer {
  readonly container: HTMLElement;
  player: YT.Player | null;
  ready: boolean;
  videoId: string | null;
  error: UserError | null;
  /** o erro é do próprio vídeo: não adianta tentar de novo */
  private fatal = false;
  /** último tempo suavizado do vídeo (s) */
  anchor: number;
  /** momento (s, performance.now) em que anchor foi calculado */
  stamp: number;
  /** último tempo bruto informado pelo YouTube */
  previousRawTime: number;
  playLatency: number;
  /** criação do player em andamento ou concluída (um só para o jogo todo) */
  private creating: Promise<YT.Player> | null = null;
  /**
   * Preparo atual. Cada prepare() e stop() troca o número; um preparo antigo
   * percebe e para, em vez de pausar e voltar o vídeo da partida seguinte.
   */
  private preparation = 0;
  /** o vídeo estava tocando na última leitura do tempo */
  private wasPlaying = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.player = null;
    this.ready = false;
    this.videoId = null;
    this.error = null;
    this.anchor = 0;
    this.stamp = 0;
    this.previousRawTime = -1;
    // quanto o player leva entre o pedido de play e começar a tocar (s);
    // estimativa inicial, ajustada a cada play
    this.playLatency = 0.3;
  }

  /**
   * Quanto o vídeo realmente levou para começar a tocar depois do pedido de play.
   * O YouTube avisa que está tocando com atraso: quando o aviso chega o vídeo já
   * andou um pouco a partir de `from`, e esse trecho é descontado do tempo total.
   */
  startDelay(elapsed: number, from: number): number {
    const advanced = Math.max(0, (this.player?.getCurrentTime() ?? from) - from);
    return Math.max(0, elapsed - advanced);
  }

  /** Atualiza a estimativa de latência do play (média móvel, com limites). */
  notePlayLatency(seconds: number): void {
    if (!(seconds >= 0)) {
      return;
    }
    this.playLatency = Math.min(1.5, 0.6 * this.playLatency + 0.4 * seconds);
  }

  show(): void { this.container.classList.remove('hidden'); }
  hide(): void { this.container.classList.add('hidden'); }

  /** Deixa o vídeo clicável (necessário quando o navegador bloqueia o play automático). */
  setClickable(clickable: boolean): void { this.container.classList.toggle('clickable', clickable); }

  /** Interrompe o preparo `preparation` se ele não for mais o atual. */
  private _checkPreparation(preparation: number): void {
    if (preparation !== this.preparation) {
      throw new PrepareCancelled();
    }
  }

  /** Espera uma condição (verificada a cada 50 ms); falha se o vídeo der erro ou o preparo for cancelado. */
  private async _waitFor(preparation: number, condition: () => boolean, milliseconds: number, step = 50): Promise<boolean> {
    const startTime = performance.now();
    while (performance.now() - startTime < milliseconds) {
      if (this.error) {
        throw this.error;
      }
      if (condition()) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, step));
      this._checkPreparation(preparation);
    }
    if (this.error) {
      throw this.error;
    }
    return false;
  }

  /**
   * Carrega o vídeo e deixa ele pronto para tocar na hora, parado em startSeconds.
   * Falha com PrepareCancelled se stop() ou outro prepare() for chamado antes do fim.
   * @param onProgress progresso do pré-carregamento (0–1)
   */
  async prepare(
    videoId: string,
    startSeconds: number,
    volume: number,
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    const preparation = ++this.preparation;
    this.show();
    for (const timeout of START_TIMEOUTS) {
      try {
        if (await this._tryPrepare(preparation, videoId, startSeconds, volume, timeout, onProgress)) {
          return;
        }
      } catch (error) {
        if (error instanceof PrepareCancelled || this.fatal) {
          throw error;
        }
        console.warn('o vídeo não carregou', error);
      }
      this._checkPreparation(preparation);
      this.discardPlayer();
    }
    throw new UserError(() => messages().errors.videoNotLoaded);
  }

  /** O player não tem vídeo nenhum para mostrar: falhou ao carregar ou deu erro. */
  get broken(): boolean {
    return !!this.error || this.state === YouTubeState.Unstarted || this.state === YouTubeState.Cued;
  }

  /** Joga fora o player que falhou; o próximo _getPlayer() cria outro. */
  discardPlayer(): void {
    try {
      this.player?.destroy();
    } catch (error) {
      console.warn('falha ao fechar o player do YouTube', error);
    }
    this.player = null;
    this.creating = null;
    this.ready = false;
    const target = document.createElement('div');
    target.className = 'yt-target';
    this.container.replaceChildren(target);
  }

  /** Uma tentativa de prepare(); false se o vídeo não chegou a tocar em `timeout` ms. */
  private async _tryPrepare(
    preparation: number,
    videoId: string,
    startSeconds: number,
    volume: number,
    timeout: number,
    onProgress?: (fraction: number) => void,
  ): Promise<boolean> {
    this.error = null;
    this.fatal = false;
    const player = await this._getPlayer();
    this._checkPreparation(preparation);
    this.videoId = videoId;
    this.setVolume(volume);
    player.cueVideoById({ videoId, startSeconds: Math.max(0, startSeconds) });
    // espera ESTE vídeo ficar pronto (o player vazio também diz "cued")
    await this._waitFor(preparation, () => this.state === YouTubeState.Cued && this.loadedId() === videoId, 5000);
    if (!await this._preload(preparation, player, Math.max(0, startSeconds), volume, timeout, onProgress)) {
      return false;
    }
    this.anchor = Math.max(0, startSeconds);
    this.stamp = performance.now() / 1000;
    this.previousRawTime = -1;
    this.wasPlaying = false;
    return true;
  }

  /** Cria o player na primeira vez; depois devolve sempre o mesmo. */
  private _getPlayer(): Promise<YT.Player> {
    this.creating ??= this._createPlayer().catch((error: unknown) => {
      this.creating = null; // sem internet: a próxima partida tenta de novo
      throw error;
    });
    return this.creating;
  }

  private async _createPlayer(): Promise<YT.Player> {
    const youTube = await loadApi();
    const target = this.container.querySelector<HTMLElement>('.yt-target');
    if (!target) {
      throw new Error('Elemento .yt-target não encontrado');
    }
    return new Promise<YT.Player>((resolve, reject) => {
      const timer = setTimeout(() => reject(new UserError(() => messages().errors.youtubeSilent)), CREATE_TIMEOUT);
      const player: YT.Player = new youTube.Player(target, {
        width: '100%',
        height: '100%',
        playerVars: {
          controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1,
          iv_load_policy: 3, fs: 0,
        },
        events: {
          onReady: () => {
            clearTimeout(timer);
            if (this.player === player) { // não foi descartado enquanto abria
              this.ready = true;
              resolve(player);
            }
          },
          onError: (event) => {
            if (this.player !== player) {
              return;
            }
            // 101 e 150: o dono do vídeo bloqueou a exibição incorporada
            const code: number = event.data;
            this.fatal = FATAL_ERRORS.includes(code);
            this.error = new UserError(() => code === 101 || code === 150
              ? messages().errors.videoNotEmbeddable
              : messages().errors.videoFailed);
          },
        },
      });
      this.player = player;
    });
  }

  /**
   * Pré-carregamento: toca o vídeo mudo e invisível a partir do ponto inicial
   * até ter alguns segundos no buffer, pausa e volta ao ponto inicial. Assim o
   * play da partida começa na hora, sem o jogo ficar parado esperando dados.
   * (Play mudo é sempre permitido pelos navegadores, mesmo sem clique.)
   */
  private async _preload(
    preparation: number,
    player: YT.Player,
    from: number,
    volume: number,
    timeout: number,
    onProgress?: (fraction: number) => void,
  ): Promise<boolean> {
    this.container.classList.add('preloading');
    try {
      player.mute();
      player.playVideo();
      onProgress?.(0);
      // 1) começa a tocar = primeiros dados chegaram. Mudo o navegador nunca
      //    bloqueia o play: se não tocou, é porque o vídeo não carregou
      if (!await this._waitFor(preparation, () => this.isPlaying, timeout)) {
        return false;
      }
      // 2) enche o buffer alguns segundos à frente
      const duration = player.getDuration() || 0;
      const target = duration ? Math.min(duration, from + PRELOAD_SECONDS) : from + PRELOAD_SECONDS;
      await this._waitFor(preparation, () => {
        const loaded = (player.getVideoLoadedFraction?.() || 0) * duration;
        onProgress?.(Math.max(0, Math.min(1, (loaded - from) / (target - from))));
        return !duration || loaded >= target - 0.25;
      }, 8000);
      // 3) pausa e volta ao ponto inicial (dentro do que já está no buffer)
      await this._rewind(preparation, player, from);
      // 4) mede quanto o play leva para reagir com o buffer cheio; o relógio
      //    usa isso para pedir o play da partida com antecedência
      const playRequestedAt = performance.now();
      player.playVideo();
      if (await this._waitFor(preparation, () => this.isPlaying, 3000, 10)) {
        this.playLatency = Math.min(1.5, this.startDelay((performance.now() - playRequestedAt) / 1000, from));
      }
      await this._rewind(preparation, player, from);
      onProgress?.(1);
      return true;
    } finally {
      // cancelado: o player já é da próxima partida (ou foi parado), não mexe nele
      if (preparation === this.preparation) {
        player.unMute();
        player.setVolume(Math.round(volume));
        this.container.classList.remove('preloading');
      }
    }
  }

  /** Pausa e volta a `from`; insiste, porque o YouTube às vezes ignora o pedido. */
  private async _rewind(preparation: number, player: YT.Player, from: number): Promise<void> {
    for (let i = 0; i < 4; i++) {
      player.pauseVideo();
      player.seekTo(from, true);
      const done = await this._waitFor(
        preparation,
        () => !this.isPlaying && !this.isBuffering && Math.abs(player.getCurrentTime() - from) < 0.3,
        1500,
      );
      if (done) {
        return;
      }
    }
  }

  /** ID do vídeo carregado no player (pela URL que o próprio player informa). */
  loadedId(): string | null {
    const url = this.player?.getVideoUrl?.() || '';
    return parseYouTubeId(url);
  }

  setVolume(volume: number): void {
    if (!this.ready || !this.player) {
      return;
    }
    this.player.unMute();
    this.player.setVolume(Math.round(volume));
  }

  get state(): YouTubeState {
    if (!this.ready) {
      return YouTubeState.Unstarted;
    }
    // YT.PlayerState (dos tipos do YouTube) tem os mesmos valores numéricos
    return (this.player?.getPlayerState?.() as number | undefined) ?? YouTubeState.Unstarted;
  }

  get isPlaying(): boolean { return this.state === YouTubeState.Playing; }
  get isBuffering(): boolean { return this.state === YouTubeState.Buffering; }
  get ended(): boolean { return this.state === YouTubeState.Ended; }

  play(): void {
    if (this.ready) {
      this.player?.playVideo();
    }
  }
  pause(): void {
    if (this.ready) {
      this.player?.pauseVideo();
    }
    this.wasPlaying = false;
  }

  /** Leva o vídeo para um ponto (s). */
  seek(to: number): void {
    if (this.ready) {
      this.player?.seekTo(to, true);
    }
  }

  stop(): void {
    this.preparation++; // cancela o preparo em andamento
    this.container.classList.remove('preloading');
    if (this.ready) {
      this.player?.pauseVideo();
    }
    this.setClickable(false);
    this.hide();
  }

  /**
   * Tempo atual do vídeo, suavizado. O valor que o YouTube informa chega em
   * saltos; entre eles o relógio avança sozinho e é corrigido aos poucos.
   * Fica parado enquanto o vídeo não está tocando (pausa, carregamento).
   */
  time(): number {
    const now = performance.now() / 1000;
    if (!this.ready || !this.player) {
      return this.anchor;
    }
    const current = this.player.getCurrentTime();
    const rawTime = Number.isFinite(current) ? current : this.anchor; // durante trocas o player pode não saber
    if (!this.isPlaying) {
      this.wasPlaying = false;
      this.anchor = rawTime;
      this.stamp = now;
      this.previousRawTime = rawTime;
      return rawTime;
    }
    if (!this.wasPlaying) {
      // acabou de (re)começar: o tempo parado desde a última leitura não conta
      this.wasPlaying = true;
      this.anchor = rawTime;
      this.stamp = now;
      this.previousRawTime = rawTime;
      return rawTime;
    }
    const rate = this.player.getPlaybackRate?.() || 1;
    const estimate = this.anchor + (now - this.stamp) * rate;
    this.stamp = now;
    if (rawTime !== this.previousRawTime) {
      this.previousRawTime = rawTime;
      const difference = rawTime - estimate;
      this.anchor = Math.abs(difference) > SNAP ? rawTime : estimate + difference * BLEND;
    } else {
      this.anchor = estimate;
    }
    return this.anchor;
  }

  /** Posiciona a moldura do vídeo (coordenadas CSS da tela). */
  place(rect: Rect): void {
    const style = this.container.style;
    style.left = rect.x + 'px';
    style.top = rect.y + 'px';
    style.width = rect.width + 'px';
    style.height = rect.height + 'px';
  }
}
