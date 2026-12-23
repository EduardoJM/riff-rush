import { describe, expect, it } from 'vitest';
import loadingSvg from './loadingScreen.svg?raw';
import { LOADING_PREFIX, litSegments, scopeSvg } from './loadingScreen.ts';

describe('scopeSvg', () => {
  const source = `<svg><defs><radialGradient id="luz"/><pattern id="grade"/></defs>
<style>.seg{fill:#ff4a2a;animation:seg 2.6s}@keyframes seg{0%{opacity:.14}}
.manual .seg.on{opacity:1}#luz-g{opacity:.6}#luz{opacity:1}</style>
<rect id="luz-g" fill="url(#luz)"/><rect fill="url(#grade)"/><path class="seg"/></svg>`;
  const scoped = scopeSvg(source, 'p');

  it('prefixa ids e referências url(#…)', () => {
    expect(scoped).toContain('id="p-luz"');
    expect(scoped).toContain('id="p-luz-g"');
    expect(scoped).toContain('fill="url(#p-luz)"');
    expect(scoped).toContain('fill="url(#p-grade)"');
  });

  it('prefixa os seletores sem pegar nomes que só começam igual', () => {
    expect(scoped).toContain('#p-luz-g{');
    expect(scoped).toContain('#p-luz{');
    expect(scoped).not.toContain('#p-p-');
  });

  it('prefixa classes, inclusive as do progresso manual, e os keyframes', () => {
    expect(scoped).toContain('class="p-seg"');
    expect(scoped).toContain('.p-manual .p-seg.p-on{');
    expect(scoped).toContain('@keyframes p-seg');
    expect(scoped).toContain('animation:p-seg 2.6s');
  });

  it('não mexe em cores nem em números', () => {
    expect(scoped).toContain('fill:#ff4a2a');
    expect(scoped).toContain('opacity:.14');
  });

  it('no desenho real, não sobra id nem classe sem prefixo', () => {
    const real = scopeSvg(loadingSvg, LOADING_PREFIX);
    for (const match of real.matchAll(/\b(?:id|class)="([^"]+)"/g)) {
      for (const name of match[1].split(/\s+/)) {
        expect(name.startsWith(`${LOADING_PREFIX}-`)).toBe(true);
      }
    }
    expect(real).toContain(`id="${LOADING_PREFIX}-carregamento"`);
  });
});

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
