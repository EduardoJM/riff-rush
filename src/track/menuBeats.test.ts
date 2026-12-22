import { describe, expect, it } from 'vitest';
import { menuBeatsAround } from './menuBeats.ts';

describe('menuBeatsAround', () => {
  it('tem batidas antes e depois do tempo atual', () => {
    for (const time of [0, 10, 2000, 100000]) {
      const beats = menuBeatsAround(time);
      expect(beats[0].time).toBeLessThan(time - 2);
      expect(beats[beats.length - 1].time).toBeGreaterThan(time + 10);
    }
  });

  it('marca como forte uma batida a cada quatro, sempre no mesmo lugar', () => {
    const beats = menuBeatsAround(5000);
    for (const beat of beats) {
      expect(beat.strong).toBe(Math.round(beat.time / 0.5) % 4 === 0);
    }
  });

  it('não refaz a lista enquanto o tempo não passa para a próxima batida', () => {
    expect(menuBeatsAround(30.1)).toBe(menuBeatsAround(30.4));
  });
});
