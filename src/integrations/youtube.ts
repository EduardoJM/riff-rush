// Integração com a API de iframe do YouTube: carregamento do script, leitura
// de links e os estados do player.

import { msg, UserError } from '../i18n/index.ts';

declare global {
  interface Window {
    YT?: typeof YT;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<typeof YT> | null = null;

/** Carrega o script da API de iframe do YouTube (uma vez só) e devolve o objeto YT. */
export function loadApi(): Promise<typeof YT> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (apiPromise) {
    return apiPromise;
  }
  apiPromise = new Promise<typeof YT>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      apiPromise = null;
      reject(new UserError(() => msg().errors.youtubeApi));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

/** Extrai o ID de um link do YouTube (watch, youtu.be, shorts, embed) ou ID puro. */
export function parseYouTubeId(input: string | null | undefined): string | null {
  const s = (input || '').trim();
  if (!s) {
    return null;
  }
  if (/^[\w-]{11}$/.test(s)) {
    return s;
  }
  try {
    const u = new URL(s.startsWith('http') ? s : 'https://' + s);
    const host = u.hostname.replace(/^www\.|^m\.|^music\./, '');
    if (host === 'youtu.be') {
      return u.pathname.slice(1, 12) || null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v && /^[\w-]{11}$/.test(v)) {
        return v;
      }
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      if (m) {
        return m[1];
      }
    }
  } catch {
    /* não é URL */
  }
  return null;
}

/** Estados do player do YouTube (mesmos valores que getPlayerState() retorna). */
export enum YouTubeState {
  Unstarted = -1,
  Ended = 0,
  Playing = 1,
  Paused = 2,
  Buffering = 3,
  Cued = 5,
}
