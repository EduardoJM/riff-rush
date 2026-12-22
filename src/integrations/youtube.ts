// Integração com a API de iframe do YouTube: carregamento do script, leitura
// de links e os estados do player.

import { messages, UserError } from '../i18n/index.ts';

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
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      apiPromise = null;
      reject(new UserError(() => messages().errors.youtubeApi));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

/** Extrai o ID de um link do YouTube (watch, youtu.be, shorts, embed) ou ID puro. */
export function parseYouTubeId(input: string | null | undefined): string | null {
  const text = (input || '').trim();
  if (!text) {
    return null;
  }
  if (/^[\w-]{11}$/.test(text)) {
    return text;
  }
  try {
    const url = new URL(text.startsWith('http') ? text : 'https://' + text);
    const host = url.hostname.replace(/^www\.|^m\.|^music\./, '');
    if (host === 'youtu.be') {
      return url.pathname.slice(1, 12) || null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const videoId = url.searchParams.get('v');
      if (videoId && /^[\w-]{11}$/.test(videoId)) {
        return videoId;
      }
      const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      if (match) {
        return match[1];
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
