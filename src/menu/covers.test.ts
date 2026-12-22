import { describe, expect, it } from 'vitest';
import { coverOf } from './covers.ts';

describe('coverOf', () => {
  it('usa as iniciais das duas primeiras palavras', () => {
    expect(coverOf({ name: 'Smooth Criminal', artist: 'Michael Jackson' }).initials).toBe('SC');
    expect(coverOf({ name: 'Jump', artist: 'Van Halen' }).initials).toBe('J');
  });

  it('ignora pontuação', () => {
    expect(coverOf({ name: '(I Can\'t Get No) Satisfaction', artist: '' }).initials).toBe('IC');
  });

  it('usa uma nota musical quando não sobra letra', () => {
    expect(coverOf({ name: '!!!', artist: '' }).initials).toBe('♪');
  });

  it('dá sempre a mesma cor para a mesma música', () => {
    const song = { name: 'Iron Man', artist: 'Black Sabbath' };
    expect(coverOf(song).hue).toBe(coverOf({ ...song }).hue);
    expect(coverOf(song).hue).toBeGreaterThanOrEqual(0);
    expect(coverOf(song).hue).toBeLessThan(360);
  });
});
