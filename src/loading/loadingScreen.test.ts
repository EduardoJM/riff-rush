import { describe, expect, it } from 'vitest';
import loadingSvg from './loadingScreen.svg?raw';
import { scopeSvg } from '../utils/svg.ts';
import { LOADING_EXTRA_CLASSES, LOADING_PREFIX, litSegments } from './loadingScreen.ts';

describe('litSegments', () => {
  it('acende a fração carregada, arredondada', () => {
    expect(litSegments(0, 24)).toBe(0);
    expect(litSegments(0.5, 24)).toBe(12);
    expect(litSegments(1, 24)).toBe(24);
  });

  it('limita valores fora de 0 a 1 e ignora valores inválidos', () => {
    expect(litSegments(-1, 24)).toBe(0);
    expect(litSegments(3, 24)).toBe(24);
    expect(litSegments(Number.NaN, 24)).toBe(0);
  });
});

describe('desenho da tela de carregamento', () => {
  it('no desenho real, não sobra id nem classe sem prefixo', () => {
    const real = scopeSvg(loadingSvg, LOADING_PREFIX, LOADING_EXTRA_CLASSES);
    for (const match of real.matchAll(/\b(?:id|class)="([^"]+)"/g)) {
      for (const name of match[1].split(/\s+/)) {
        expect(name.startsWith(`${LOADING_PREFIX}-`)).toBe(true);
      }
    }
    expect(real).toContain(`id="${LOADING_PREFIX}-carregamento"`);
  });
});
