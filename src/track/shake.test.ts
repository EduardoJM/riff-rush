import { afterEach, describe, expect, it, vi } from 'vitest';
import { TrackShake } from './shake.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Confere que o deslocamento é zero (o sorteio pode dar −0). */
function expectStill(offset: { x: number; y: number }): void {
  expect(offset.x).toBeCloseTo(0);
  expect(offset.y).toBeCloseTo(0);
}

describe('TrackShake', () => {
  it('fica parado sem trancos', () => {
    expectStill(new TrackShake().update(0.016, 100));
  });

  it('desloca até metade da intensidade vezes a escala', () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const trackShake = new TrackShake();
    trackShake.kick(0.2);
    const offset = trackShake.update(0, 100);
    expect(offset.x).toBeCloseTo(10);
    expect(offset.y).toBeCloseTo(10);
  });

  it('perde intensidade com o tempo até parar', () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const trackShake = new TrackShake();
    trackShake.kick(0.2);
    expect(trackShake.update(0.125, 100).x).toBeCloseTo(5); // 0,2 − 0,125 · 0,8 = 0,1
    expect(trackShake.update(1, 100).x).toBe(0);
  });

  it('um tranco fraco não diminui um tremor mais forte', () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const trackShake = new TrackShake();
    trackShake.kick(0.25);
    trackShake.kick(0.06);
    expect(trackShake.update(0, 100).x).toBeCloseTo(12.5);
  });

  it('reset para o tremor', () => {
    const trackShake = new TrackShake();
    trackShake.kick(0.25);
    trackShake.reset();
    expectStill(trackShake.update(0, 100));
  });
});
