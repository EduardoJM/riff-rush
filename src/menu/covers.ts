// Capas das músicas: a do álbum, quando há, sobre uma capa gerada com as iniciais.
import { isPlayable, type LibraryEntry } from '../chart/library.ts';
import { esc } from '../utils/html.ts';

/** Capa gerada: iniciais da música sobre um gradiente com a cor tirada do nome. */
export function coverOf(e: { name: string; artist: string }): { hue: number; initials: string } {
  let h = 0;
  for (const ch of e.name + e.artist) {
    h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  }
  const initials = e.name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean)
    .slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '♪';
  return { hue: h % 360, initials };
}

/** <img> da capa do álbum, se a música tiver uma no songs.json. */
export function coverImg(e: LibraryEntry): string {
  return isPlayable(e) && e.coverUrl
    ? `<img class="cover-img" src="${esc(e.coverUrl)}" alt="" loading="lazy" decoding="async">`
    : '';
}

/** Preenche um elemento .cover: iniciais e, se a música tiver, a capa do álbum por cima. */
export function fillCover(el: HTMLElement, e: LibraryEntry | null): void {
  const c = e ? coverOf(e) : { hue: 300, initials: '♪' };
  el.style.setProperty('--h', String(c.hue));
  el.textContent = c.initials;
  if (e && isPlayable(e) && e.coverUrl) {
    const img = document.createElement('img');
    img.className = 'cover-img';
    img.alt = '';
    img.decoding = 'async';
    // capa que não carregou: tira a imagem e ficam as iniciais por baixo
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = e.coverUrl;
    el.append(img);
  }
}
