import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameResult } from '../game.ts';
import { messages } from '../i18n/index.ts';
import { audienceComments, formatAccuracy } from './audience.ts';

const RESULT: GameResult = {
  score: 12000, accuracy: 0.925, stars: 4, maxCombo: 120, total: 200,
  perfect: 150, good: 35, miss: 15, songId: 'lib:x.chart', difficulty: 'expert',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('formatAccuracy', () => {
  it('mostra o acerto com uma casa decimal', () => {
    expect(formatAccuracy(RESULT)).toBe('92.5%');
  });
});

describe('audienceComments', () => {
  it('faz um comentário por estatística, cada um com autor e curtidas', () => {
    const comments = audienceComments(RESULT, false);
    expect(comments).toHaveLength(5);
    for (const comment of comments) {
      expect(comment.text).not.toBe('');
      expect(messages().audience.names).toContain(comment.who);
      expect(comment.likes).toBeGreaterThan(0);
    }
  });

  it('comenta o recorde primeiro', () => {
    const comments = audienceComments(RESULT, true);
    expect(comments).toHaveLength(6);
    expect(comments[0].tag).toBe(messages().audience.tagRecord(RESULT.score));
  });

  it('reconhece a partida sem erros', () => {
    const perfectRun = { ...RESULT, miss: 0, maxCombo: RESULT.total };
    const texts = audienceComments(perfectRun, false).map((comment) => comment.text);
    expect(texts).toContain(messages().audience.fullCombo(RESULT.total));
    expect(texts).toContain(messages().audience.missNone);
  });
});
