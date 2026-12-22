// Comentários da plateia no fim da música, tirados das estatísticas da partida.
import type { GameResult } from '../game.ts';
import { formatNumber, msg } from '../i18n/index.ts';

/** Acerto com uma casa decimal ("92,5%"). */
export const formatAccuracy = (r: GameResult): string => formatNumber(r.accuracy * 100, { maximumFractionDigits: 1 }) + '%';

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** Transforma as estatísticas da partida em comentários de quem assistiu. */
export interface AudienceComment {
  text: string;
  /** etiqueta com o número que inspirou o comentário */
  tag: string;
  /** quem comentou */
  who: string;
  likes: number;
}

/** Comentário sobre a maior sequência sem errar. */
function comboComment(n: number, r: GameResult): string {
  const a = msg().audience;
  if (r.miss === 0 && n === r.total) {
    return a.fullCombo(n);
  }
  if (n >= 100) {
    return pick(a.comboHigh(n));
  }
  return n >= 30 ? a.comboMid(n) : a.comboLow(n);
}

/** Comentário sobre as notas no tempo exato. */
function perfectComment(p: number, total: number): string {
  const a = msg().audience;
  if (p / total >= 0.6) {
    return pick(a.perfectHigh(p));
  }
  return p / total >= 0.3 ? a.perfectMid(p) : a.perfectLow(p);
}

/** Comentário sobre as notas um pouco fora do tempo. */
function goodComment(g: number, total: number): string {
  const a = msg().audience;
  if (g === 0) {
    return a.goodNone;
  }
  return g / total >= 0.4 ? a.goodMany(g) : a.goodFew(g);
}

/** Comentário sobre as notas erradas. */
function missComment(m: number, total: number): string {
  const a = msg().audience;
  if (m === 0) {
    return a.missNone;
  }
  if (m / total <= 0.05) {
    return a.missFew(m);
  }
  return m / total <= 0.2 ? a.missSome(m) : a.missMany(m);
}

export function audienceComments(r: GameResult, record: boolean): AudienceComment[] {
  const a = msg().audience;
  const total = r.total || 1;
  const list: { text: string; tag: string }[] = [];
  const add = (text: string, tag: string): void => {
    list.push({ text, tag });
  };

  if (record) {
    add(pick(a.record), a.tagRecord(r.score));
  }

  const byStars: Record<number, string[]> = { 1: a.stars1, 2: a.stars2, 3: a.stars3, 4: a.stars4, 5: a.stars5 };
  add(pick(byStars[r.stars]), a.tagSatisfaction(formatAccuracy(r)));

  add(comboComment(r.maxCombo, r), a.tagCombo(r.maxCombo));
  add(perfectComment(r.perfect, total), a.tagPerfect(r.perfect));
  add(goodComment(r.good, total), a.tagGood(r.good));
  add(missComment(r.miss, total), a.tagMiss(r.miss));

  const names = [...a.names].sort(() => Math.random() - 0.5);
  return list.map((c, i) => ({
    ...c,
    who: names[i % names.length],
    likes: Math.round((20 + r.stars * r.stars * 30) * (0.4 + Math.random()) * (i === 0 ? 2 : 1)),
  }));
}
