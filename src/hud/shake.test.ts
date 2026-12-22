import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ShakeModule from './shake.ts';

// o módulo consulta window.matchMedia ao ser carregado
let shake: typeof ShakeModule;
beforeAll(async () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  shake = await import('./shake.ts');
});

/** Maior deslocamento (px) e rotação (graus) da curva entre `from` e `to` (s). */
function peak(curve: (elapsed: number) => ShakeModule.ShakeOffset, from: number, to: number): { pixels: number; degrees: number } {
  let pixels = 0;
  let degrees = 0;
  for (let elapsed = from; elapsed < to; elapsed += 0.005) {
    const offset = curve(elapsed);
    pixels = Math.max(pixels, Math.abs(offset.x), Math.abs(offset.y));
    degrees = Math.max(degrees, Math.abs(offset.degrees));
  }
  return { pixels, degrees };
}

describe('applauseShake', () => {
  const applause = { start: 0, duration: 4, intensity: 1 };

  it('começa parado', () => {
    expect(shake.applauseShake(applause, 0)).toEqual({ x: 0, y: 0, degrees: 0 });
  });

  it('termina parado', () => {
    const offset = shake.applauseShake(applause, applause.duration);
    expect(Math.abs(offset.x) + Math.abs(offset.y) + Math.abs(offset.degrees)).toBeCloseTo(0);
  });

  it('não passa da amplitude máxima', () => {
    const { pixels, degrees } = peak((elapsed) => shake.applauseShake(applause, elapsed), 0, applause.duration);
    expect(pixels).toBeGreaterThan(1);
    expect(pixels).toBeLessThanOrEqual(5 * 1.35);
    expect(degrees).toBeLessThanOrEqual(0.35);
  });

  it('cresce com a intensidade', () => {
    const weak = peak((elapsed) => shake.applauseShake({ ...applause, intensity: 0.5 }, elapsed), 0, applause.duration);
    const strong = peak((elapsed) => shake.applauseShake(applause, elapsed), 0, applause.duration);
    expect(weak.pixels).toBeCloseTo(strong.pixels / 2);
  });
});

describe('celebrationShake', () => {
  it('começa e termina parado', () => {
    expect(shake.celebrationShake(0, 1.5, 1)).toEqual({ x: 0, y: 0, degrees: 0 });
    const end = shake.celebrationShake(1.5, 1.5, 1);
    expect(Math.abs(end.x) + Math.abs(end.y) + Math.abs(end.degrees)).toBeCloseTo(0);
  });

  it('é mais forte no começo do que no fim', () => {
    const curve = (elapsed: number): ShakeModule.ShakeOffset => shake.celebrationShake(elapsed, 1.5, 1);
    expect(peak(curve, 0, 0.3).pixels).toBeGreaterThan(peak(curve, 1.2, 1.5).pixels * 4);
  });
});

describe('applyShake', () => {
  it('desloca os elementos e volta ao normal com zeros', () => {
    const element = { style: { translate: '', rotate: '' } } as unknown as HTMLElement;
    shake.applyShake([element], 1.234, -2, 0.5);
    expect(element.style.translate).toBe('1.23px -2.00px');
    expect(element.style.rotate).toBe('0.500deg');
    shake.applyShake([element], 0, 0, 0);
    expect(element.style.translate).toBe('');
    expect(element.style.rotate).toBe('');
  });
});
