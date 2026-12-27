import { describe, expect, it } from 'vitest';
import { coverView, placementTransform, placeView } from './placement.ts';

describe('placeView', () => {
  const view = { width: 1920, height: 1080, horizon: 640 };

  it('cobre a largura da tela e põe o horizonte do desenho no da pista', () => {
    const placement = placeView(view, { width: 1600, horizonY: 270 });
    expect(placement.scale).toBeCloseTo(1600 / 1920);
    expect(placement.x).toBeCloseTo(0);
    expect(placement.y + view.horizon * placement.scale).toBeCloseTo(270);
  });

  it('em tela em pé, cresce até o céu caber e centraliza na largura', () => {
    const placement = placeView(view, { width: 400, horizonY: 189 });
    expect(placement.scale).toBeCloseTo(189 / 640);
    expect(placement.y).toBeCloseTo(0);
    expect(placement.x).toBeCloseTo((400 - 1920 * placement.scale) / 2);
  });

  it('cobre a tela toda, centralizado, cortando o que sobra', () => {
    const wide = coverView(view, { width: 1600, height: 1200 });
    expect(wide.scale).toBeCloseTo(1200 / 1080);
    expect(wide.y).toBeCloseTo(0);
    expect(wide.x).toBeCloseTo((1600 - 1920 * wide.scale) / 2);
    const tall = coverView(view, { width: 3840, height: 1080 });
    expect(tall.scale).toBeCloseTo(2);
    expect(tall.x).toBeCloseTo(0);
    expect(tall.y).toBeCloseTo((1080 - 2160) / 2);
  });

  it('monta o transform com o deslocamento e a escala', () => {
    expect(placementTransform({ scale: 0.5, x: -10, y: 20 })).toBe('translate(-10px, 20px) scale(0.5)');
  });
});
