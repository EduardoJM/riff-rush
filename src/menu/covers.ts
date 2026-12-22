// Capas das músicas: a do álbum, quando há, sobre uma capa gerada com as iniciais.
import { isPlayable, type LibraryEntry } from '../chart/library.ts';
import { escapeHtml } from '../utils/html.ts';

/** Capa gerada: iniciais da música sobre um gradiente com a cor tirada do nome. */
export function coverOf(song: { name: string; artist: string }): { hue: number; initials: string } {
  let hash = 0;
  for (const character of song.name + song.artist) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  const initials = song.name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean)
    .slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '♪';
  return { hue: hash % 360, initials };
}

/** <img> da capa do álbum, se a música tiver uma no songs.json. */
export function coverImage(entry: LibraryEntry): string {
  return isPlayable(entry) && entry.coverUrl
    ? `<img class="cover-img" src="${escapeHtml(entry.coverUrl)}" alt="" loading="lazy" decoding="async">`
    : '';
}

/** Preenche um elemento .cover: iniciais e, se a música tiver, a capa do álbum por cima. */
export function fillCover(element: HTMLElement, entry: LibraryEntry | null): void {
  const cover = entry ? coverOf(entry) : { hue: 300, initials: '♪' };
  element.style.setProperty('--h', String(cover.hue));
  element.textContent = cover.initials;
  if (entry && isPlayable(entry) && entry.coverUrl) {
    const image = document.createElement('img');
    image.className = 'cover-img';
    image.alt = '';
    image.decoding = 'async';
    // capa que não carregou: tira a imagem e ficam as iniciais por baixo
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = entry.coverUrl;
    element.append(image);
  }
}
