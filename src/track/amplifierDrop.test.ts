import { describe, expect, it } from 'vitest';
import { AMPLIFIER_DROP, amplifierImpacts, amplifierPose } from './amplifierDrop.ts';

const { delay, fall, bounce } = AMPLIFIER_DROP;
const landing = delay + fall;

describe('amplifierPose', () => {
  it('fica no alto até a espera acabar e cai acelerando', () => {
    expect(amplifierPose(0).fall).toBe(1);
    const early = 1 - amplifierPose(delay + fall * 0.25).fall;
    const late = 1 - amplifierPose(delay + fall * 0.5).fall;
    expect(late).toBeCloseTo(early * 4);
  });

  it('bate no chão achatado, quica e se acomoda', () => {
    const impact = amplifierPose(landing + 1e-6);
    expect(impact.fall).toBeCloseTo(0);
    expect(impact.squash).toBeCloseTo(AMPLIFIER_DROP.squash);
    expect(amplifierPose(landing + bounce / 2).hop).toBeCloseTo(AMPLIFIER_DROP.bounceHeight);
    const settled = amplifierPose(landing + bounce + 3);
    expect(settled.hop).toBe(0);
    expect(Math.abs(settled.squash)).toBeLessThan(1e-3);
  });
});

describe('amplifierImpacts', () => {
  it('avisa cada batida uma vez, com a força dela', () => {
    expect(amplifierImpacts(0, landing - 0.01)).toBe(0);
    expect(amplifierImpacts(landing - 0.01, landing + 0.01)).toBe(AMPLIFIER_DROP.impacts[0]);
    expect(amplifierImpacts(landing + 0.01, landing + 0.02)).toBe(0);
    expect(amplifierImpacts(landing + bounce - 0.01, landing + bounce)).toBe(AMPLIFIER_DROP.impacts[1]);
  });

  it('soma as duas batidas num frame longo', () => {
    expect(amplifierImpacts(0, 10)).toBeCloseTo(AMPLIFIER_DROP.impacts[0] + AMPLIFIER_DROP.impacts[1]);
  });
});
