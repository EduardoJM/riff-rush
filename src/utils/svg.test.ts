import { describe, expect, it } from 'vitest';
import { scopeSvg } from './svg.ts';

describe('scopeSvg', () => {
  const source = `<svg><defs><radialGradient id="luz"/><pattern id="grade"/></defs>
<style>.seg{fill:#ff4a2a;animation:seg 2.6s}@keyframes seg{0%{opacity:.14}}
.manual .seg.on{opacity:1}#luz-g{opacity:.6}#luz{opacity:1}</style>
<rect id="luz-g" fill="url(#luz)"/><rect fill="url(#grade)"/><path class="seg"/></svg>`;
  const scoped = scopeSvg(source, 'p', ['manual', 'on']);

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
});

