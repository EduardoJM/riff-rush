// Página de resultados do celular: nota da partida, recorde e comentários da plateia.
import type { LibraryEntry } from '../chart/library.ts';
import { $, find } from '../dom.ts';
import type { GameResult } from '../game.ts';
import { formatNumber, msg } from '../i18n/index.ts';
import { fillCover } from '../menu/covers.ts';
import { esc } from '../utils/html.ts';
import { audienceComments, formatAccuracy } from './audience.ts';

export interface ResultsPageInfo {
  entry: LibraryEntry | null;
  title: string;
  /** recorde antes desta partida (0 se não havia) */
  prev: number;
  record: boolean;
}

/** Preenche a página de resultados. */
export function renderResults(r: GameResult, { entry, title, prev, record }: ResultsPageInfo): void {
  fillCover($('resCover'), entry);
  $('resTitle').textContent = title;
  $('resMeta').textContent = [entry?.artist, msg().html[r.diffKey]].filter(Boolean).join(' · ');
  $('resAcc').textContent = formatAccuracy(r);
  $('resStars').innerHTML = '★'.repeat(r.stars) + '<span>' + '★'.repeat(5 - r.stars) + '</span>';
  $('resScore').textContent = formatNumber(r.score);
  const prevText = prev ? msg().results.record(prev) : '';
  $('resRecord').textContent = record ? msg().results.newRecord : prevText;
  const comments = audienceComments(r, record);
  $('resCount').textContent = `· ${comments.length}`;
  $('resFeed').innerHTML = comments.map((cm, i) => {
    const hue = [...cm.who].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
    const initials = cm.who.split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase();
    return `<li class="comment" style="--i:${i}">
      <span class="avatar" style="--h:${hue}">${esc(initials)}</span>
      <div class="comment-body">
        <div class="comment-head"><strong>${esc(cm.who)}</strong><small>${i ? msg().results.minutes(i) : msg().results.now}</small></div>
        <p>${esc(cm.text)}</p>
        <div class="comment-foot"><span class="tag">${esc(cm.tag)}</span><span class="likes">♥ ${formatNumber(cm.likes)}</span></div>
      </div></li>`;
  }).join('');
  find($('pageResults'), '.page-body').scrollTop = 0;
}
