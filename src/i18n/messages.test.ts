import { describe, expect, it } from 'vitest';
import { en } from './en.ts';
import { pt } from './pt.ts';

describe('mensagens', () => {
  it('mostra o tempo até a próxima nota com a unidade abreviada', () => {
    expect(pt.game.nextNote(11)).toBe('Próxima nota em 11 s');
    expect(en.game.nextNote(11)).toBe('Next note in 11 s');
  });

  it('usa singular e plural nas contagens', () => {
    expect(pt.menu.lanes(1)).toBe('1 pista');
    expect(pt.menu.lanes(5)).toBe('5 pistas');
    expect(en.menu.lanes(1)).toBe('1 lane');
    expect(en.menu.lanes(5)).toBe('5 lanes');
  });
});
