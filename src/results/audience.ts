// Comentários da plateia no fim da música, tirados das estatísticas da partida.
import type { GameResult } from '../game.ts';
import { formatNumber, messages } from '../i18n/index.ts';

/** Acerto com uma casa decimal ("92,5%"). */
export const formatAccuracy = (result: GameResult): string =>
  formatNumber(result.accuracy * 100, { maximumFractionDigits: 1 }) + '%';

const pick = <T>(options: readonly T[]): T => options[Math.floor(Math.random() * options.length)];

/** Comentário de quem assistiu, tirado das estatísticas da partida. */
export interface AudienceComment {
  text: string;
  /** etiqueta com o número que inspirou o comentário */
  tag: string;
  /** quem comentou */
  who: string;
  likes: number;
}

/** Comentário sobre a maior sequência sem errar. */
function comboComment(maxCombo: number, result: GameResult): string {
  const texts = messages().audience;
  if (result.miss === 0 && maxCombo === result.total) {
    return texts.fullCombo(maxCombo);
  }
  if (maxCombo >= 100) {
    return pick(texts.comboHigh(maxCombo));
  }
  return maxCombo >= 30 ? texts.comboMid(maxCombo) : texts.comboLow(maxCombo);
}

/** Comentário sobre as notas no tempo exato. */
function perfectComment(perfect: number, total: number): string {
  const texts = messages().audience;
  if (perfect / total >= 0.6) {
    return pick(texts.perfectHigh(perfect));
  }
  return perfect / total >= 0.3 ? texts.perfectMid(perfect) : texts.perfectLow(perfect);
}

/** Comentário sobre as notas um pouco fora do tempo. */
function goodComment(good: number, total: number): string {
  const texts = messages().audience;
  if (good === 0) {
    return texts.goodNone;
  }
  return good / total >= 0.4 ? texts.goodMany(good) : texts.goodFew(good);
}

/** Comentário sobre as notas erradas. */
function missComment(misses: number, total: number): string {
  const texts = messages().audience;
  if (misses === 0) {
    return texts.missNone;
  }
  if (misses / total <= 0.05) {
    return texts.missFew(misses);
  }
  return misses / total <= 0.2 ? texts.missSome(misses) : texts.missMany(misses);
}

/** Comentários da plateia sobre a partida: um por estatística, mais um se bateu o recorde. */
export function audienceComments(result: GameResult, record: boolean): AudienceComment[] {
  const texts = messages().audience;
  const total = result.total || 1;
  const list: { text: string; tag: string }[] = [];
  const add = (text: string, tag: string): void => {
    list.push({ text, tag });
  };

  if (record) {
    add(pick(texts.record), texts.tagRecord(result.score));
  }

  const byStars: Record<number, string[]> = { 1: texts.stars1, 2: texts.stars2, 3: texts.stars3, 4: texts.stars4, 5: texts.stars5 };
  add(pick(byStars[result.stars]), texts.tagSatisfaction(formatAccuracy(result)));

  add(comboComment(result.maxCombo, result), texts.tagCombo(result.maxCombo));
  add(perfectComment(result.perfect, total), texts.tagPerfect(result.perfect));
  add(goodComment(result.good, total), texts.tagGood(result.good));
  add(missComment(result.miss, total), texts.tagMiss(result.miss));

  const names = [...texts.names].sort(() => Math.random() - 0.5);
  return list.map((comment, i) => ({
    ...comment,
    who: names[i % names.length],
    likes: Math.round((20 + result.stars * result.stars * 30) * (0.4 + Math.random()) * (i === 0 ? 2 : 1)),
  }));
}
