import { describe, expect, it } from 'vitest';
import { COUNTER_MAXIMUM, counterDigits } from './amplifier.ts';

const shown = (count: number): string =>
  counterDigits(count).map(({ digit, lit }) => (lit ? String(digit) : '.')).join('');

describe('counterDigits', () => {
  it('acende só os dígitos do número, da direita para a esquerda', () => {
    expect(shown(128)).toBe('.128');
    expect(shown(7)).toBe('...7');
    expect(shown(4096)).toBe('4096');
  });

  it('mostra um zero aceso quando nenhuma nota foi acertada', () => {
    expect(shown(0)).toBe('...0');
    expect(counterDigits(0).map(({ digit }) => digit)).toEqual([0, 0, 0, 0]);
  });

  it('para no máximo e ignora valores inválidos', () => {
    expect(shown(COUNTER_MAXIMUM + 500)).toBe('9999');
    expect(shown(-3)).toBe('...0');
    expect(shown(Number.NaN)).toBe('...0');
    expect(shown(12.9)).toBe('..12');
  });
});
