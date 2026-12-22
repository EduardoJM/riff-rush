// Página de resultados do celular: nota da partida, recorde e comentários da plateia.
import type { LibraryEntry } from '../chart/library.ts';
import { $, find } from '../dom.ts';
import type { GameResult } from '../game.ts';
import { formatNumber, messages } from '../i18n/index.ts';
import { fillCover } from '../menu/covers.ts';
import { escapeHtml } from '../utils/html.ts';
import { audienceComments, formatAccuracy } from './audience.ts';

export interface ResultsPageInfo {
  entry: LibraryEntry | null;
  title: string;
  /** recorde antes desta partida (0 se não havia) */
  previousBest: number;
  record: boolean;
}

/** Cor (0–359) tirada do nome, para o avatar de quem comentou. */
const hueOf = (name: string): number => [...name].reduce((hue, character) => (hue * 31 + character.charCodeAt(0)) % 360, 7);

/** Preenche a página de resultados. */
export function renderResults(result: GameResult, { entry, title, previousBest, record }: ResultsPageInfo): void {
  fillCover($('resCover'), entry);
  $('resTitle').textContent = title;
  $('resMeta').textContent = [entry?.artist, messages().html[result.difficulty]].filter(Boolean).join(' · ');
  $('resAcc').textContent = formatAccuracy(result);
  $('resStars').innerHTML = '★'.repeat(result.stars) + '<span>' + '★'.repeat(5 - result.stars) + '</span>';
  $('resScore').textContent = formatNumber(result.score);
  const previousText = previousBest ? messages().results.record(previousBest) : '';
  $('resRecord').textContent = record ? messages().results.newRecord : previousText;
  const comments = audienceComments(result, record);
  $('resCount').textContent = `· ${comments.length}`;
  $('resFeed').innerHTML = comments.map((comment, i) => {
    const initials = comment.who.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
    return `<li class="comment" style="--i:${i}">
      <span class="avatar" style="--h:${hueOf(comment.who)}">${escapeHtml(initials)}</span>
      <div class="comment-body">
        <div class="comment-head"><strong>${escapeHtml(comment.who)}</strong><small>${i ? messages().results.minutes(i) : messages().results.now}</small></div>
        <p>${escapeHtml(comment.text)}</p>
        <div class="comment-foot"><span class="tag">${escapeHtml(comment.tag)}</span><span class="likes">♥ ${formatNumber(comment.likes)}</span></div>
      </div></li>`;
  }).join('');
  find($('pageResults'), '.page-body').scrollTop = 0;
}
