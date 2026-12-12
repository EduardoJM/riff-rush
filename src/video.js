// Player do YouTube exibido acima da pista. É a fonte da música e do relógio
// do jogo: o tempo das notas é derivado do tempo do vídeo.

let apiPromise = null;

function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('Não foi possível carregar o YouTube (sem internet?)'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

/** Extrai o ID de um link do YouTube (watch, youtu.be, shorts, embed) ou ID puro. */
export function parseYouTubeId(input) {
  const s = (input || '').trim();
  if (!s) return null;
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s.startsWith('http') ? s : 'https://' + s);
    const host = u.hostname.replace(/^www\.|^m\.|^music\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1, 12) || null;
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v && /^[\w-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      if (m) return m[1];
    }
  } catch {
    /* não é URL */
  }
  return null;
}

export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

const PRELOAD_SECONDS = 8; // quanto do vídeo deixar no buffer antes da partida
const SNAP = 0.25;   // diferença (s) a partir da qual o relógio pula direto para o tempo do vídeo
const BLEND = 0.12;  // fração da diferença corrigida por amostra (suaviza o tremor)

export class VideoPlayer {
  constructor(wrap) {
    this.wrap = wrap;
    this.player = null;
    this.ready = false;
    this.videoId = null;
    this.error = null;
    this.anchor = 0;
    this.stamp = 0;
    this.prevRaw = -1;
    // quanto o player leva entre o pedido de play e começar a tocar (s);
    // estimativa inicial, ajustada a cada play
    this.playLatency = 0.3;
  }

  /**
   * Quanto o vídeo realmente levou para começar a tocar depois do pedido de play.
   * O YouTube avisa que está tocando com atraso: quando o aviso chega o vídeo já
   * andou um pouco a partir de `from`, e esse trecho é descontado do tempo total.
   */
  startDelay(elapsed, from) {
    const advanced = Math.max(0, this.player.getCurrentTime() - from);
    return Math.max(0, elapsed - advanced);
  }

  /** Atualiza a estimativa de latência do play (média móvel, com limites). */
  notePlayLatency(s) {
    if (!(s >= 0)) return;
    this.playLatency = Math.min(1.5, 0.6 * this.playLatency + 0.4 * s);
  }

  show() { this.wrap.classList.remove('hidden'); }
  hide() { this.wrap.classList.add('hidden'); }

  /** Deixa o vídeo clicável (necessário quando o navegador bloqueia o play automático). */
  setClickable(on) { this.wrap.classList.toggle('clickable', on); }

  /** Espera uma condição (verificada a cada 50 ms); falha só se o vídeo der erro. */
  async _waitFor(cond, ms, step = 50) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (this.error) throw new Error(this.error);
      if (cond()) return true;
      await new Promise((r) => setTimeout(r, step));
    }
    if (this.error) throw new Error(this.error);
    return false;
  }

  /**
   * Carrega o vídeo e deixa ele pronto para tocar na hora, parado em startSeconds.
   * @param {(p:number) => void} [onProgress] progresso do pré-carregamento (0–1)
   */
  async prepare(videoId, startSeconds, volume, onProgress) {
    this.error = null;
    this.show();
    const YT = await loadApi();
    if (!this.player) {
      await new Promise((resolve) => {
        this.player = new YT.Player(this.wrap.querySelector('.yt-target'), {
          width: '100%',
          height: '100%',
          playerVars: {
            controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1,
            iv_load_policy: 3, fs: 0,
          },
          events: {
            onReady: () => { this.ready = true; resolve(); },
            onError: (e) => {
              this.error = e.data === 101 || e.data === 150
                ? 'O dono desse vídeo não permite que ele seja exibido em outros sites.'
                : 'Não foi possível tocar esse vídeo do YouTube.';
            },
          },
        });
      });
    }
    this.videoId = videoId;
    this.setVolume(volume);
    this.player.cueVideoById({ videoId, startSeconds: Math.max(0, startSeconds) });
    // espera ESTE vídeo ficar pronto (o player vazio também diz "cued")
    await this._waitFor(() => this.state === YT_STATE.CUED && this.loadedId() === videoId, 10000);
    await this._preload(Math.max(0, startSeconds), volume, onProgress);
    this.anchor = Math.max(0, startSeconds);
    this.stamp = performance.now() / 1000;
    this.prevRaw = -1;
  }

  /**
   * Pré-carregamento: toca o vídeo mudo e invisível a partir do ponto inicial
   * até ter alguns segundos no buffer, pausa e volta ao ponto inicial. Assim o
   * play da partida começa na hora, sem o jogo ficar parado esperando dados.
   * (Play mudo é sempre permitido pelos navegadores, mesmo sem clique.)
   */
  async _preload(from, volume, onProgress) {
    const p = this.player;
    this.wrap.classList.add('preloading');
    try {
      p.mute();
      p.playVideo();
      onProgress?.(0);
      // 1) começa a tocar = primeiros dados chegaram
      await this._waitFor(() => this.isPlaying, 10000);
      // 2) enche o buffer alguns segundos à frente
      const dur = p.getDuration() || 0;
      const target = dur ? Math.min(dur, from + PRELOAD_SECONDS) : from + PRELOAD_SECONDS;
      await this._waitFor(() => {
        const loaded = (p.getVideoLoadedFraction?.() || 0) * dur;
        onProgress?.(Math.max(0, Math.min(1, (loaded - from) / (target - from))));
        return !dur || loaded >= target - 0.25;
      }, 8000);
      // 3) pausa e volta ao ponto inicial (dentro do que já está no buffer)
      await this._rewind(from);
      // 4) mede quanto o play leva para reagir com o buffer cheio; o relógio
      //    usa isso para pedir o play da partida com antecedência
      const t1 = performance.now();
      p.playVideo();
      if (await this._waitFor(() => this.isPlaying, 3000, 10)) {
        this.playLatency = Math.min(1.5, this.startDelay((performance.now() - t1) / 1000, from));
      }
      await this._rewind(from);
      onProgress?.(1);
    } finally {
      p.unMute();
      p.setVolume(Math.round(volume));
      this.wrap.classList.remove('preloading');
    }
  }

  async _rewind(from) {
    this.player.pauseVideo();
    this.player.seekTo(from, true);
    await this._waitFor(
      () => !this.isPlaying && !this.isBuffering && Math.abs(this.player.getCurrentTime() - from) < 0.3,
      4000,
    );
  }

  /** ID do vídeo carregado no player (pela URL que o próprio player informa). */
  loadedId() {
    const url = this.player?.getVideoUrl?.() || '';
    return parseYouTubeId(url);
  }

  setVolume(v) {
    if (!this.ready) return;
    this.player.unMute();
    this.player.setVolume(Math.round(v));
  }

  get state() {
    return this.ready ? this.player.getPlayerState?.() ?? YT_STATE.UNSTARTED : YT_STATE.UNSTARTED;
  }

  get isPlaying() { return this.state === YT_STATE.PLAYING; }
  get isBuffering() { return this.state === YT_STATE.BUFFERING; }
  get ended() { return this.state === YT_STATE.ENDED; }

  play() { if (this.ready) this.player.playVideo(); }
  pause() { if (this.ready) this.player.pauseVideo(); }

  stop() {
    if (this.ready) this.player.pauseVideo();
    this.setClickable(false);
    this.hide();
  }

  /**
   * Tempo atual do vídeo, suavizado. O valor que o YouTube informa chega em
   * saltos; entre eles o relógio avança sozinho e é corrigido aos poucos.
   * Fica parado enquanto o vídeo não está tocando (pausa, carregamento).
   */
  time() {
    const now = performance.now() / 1000;
    if (!this.ready) return this.anchor;
    const raw = this.player.getCurrentTime();
    if (!this.isPlaying) {
      this.anchor = raw;
      this.stamp = now;
      this.prevRaw = raw;
      return raw;
    }
    const rate = this.player.getPlaybackRate?.() || 1;
    const est = this.anchor + (now - this.stamp) * rate;
    this.stamp = now;
    if (raw !== this.prevRaw) {
      this.prevRaw = raw;
      const diff = raw - est;
      this.anchor = Math.abs(diff) > SNAP ? raw : est + diff * BLEND;
    } else {
      this.anchor = est;
    }
    return this.anchor;
  }

  /** Posiciona a moldura do vídeo (coordenadas CSS da tela). */
  place(rect) {
    const s = this.wrap.style;
    s.left = rect.x + 'px';
    s.top = rect.y + 'px';
    s.width = rect.w + 'px';
    s.height = rect.h + 'px';
  }
}
