// Queda do amplificador no começo da partida: cai do alto da tela, bate no
// chão, quica uma vez e se acomoda, achatando um pouco a cada batida.

export const AMPLIFIER_DROP = {
  /** espera (s) depois que a pista chega no lugar */
  delay: 0.15,
  /** duração (s) da queda até a primeira batida */
  fall: 0.42,
  /** duração (s) do quique depois da primeira batida */
  bounce: 0.24,
  /** altura do quique, em alturas do amplificador */
  bounceHeight: 0.18,
  /** achatamento máximo na batida (fração da altura) */
  squash: 0.16,
  /** força de cada batida no chão: a primeira e a do quique */
  impacts: [1, 0.35],
} as const;

export interface AmplifierPose {
  /** quanto falta cair: 1 = no alto (fora da tela), 0 = no chão */
  fall: number;
  /** altura do quique, em alturas do amplificador */
  hop: number;
  /** achatamento: >0 achata (mais largo e mais baixo), <0 estica */
  squash: number;
}

const impactTimes = (): number[] => [
  AMPLIFIER_DROP.delay + AMPLIFIER_DROP.fall,
  AMPLIFIER_DROP.delay + AMPLIFIER_DROP.fall + AMPLIFIER_DROP.bounce,
];

/** Pose do amplificador `elapsed` segundos depois que a pista chegou no lugar. */
export function amplifierPose(elapsed: number): AmplifierPose {
  const { delay, fall, bounce, bounceHeight, squash } = AMPLIFIER_DROP;
  if (elapsed < delay) {
    return { fall: 1, hop: 0, squash: 0 };
  }
  const falling = (elapsed - delay) / fall;
  if (falling < 1) {
    // cai acelerando (gravidade) e se estica um pouco perto do chão
    return { fall: 1 - falling * falling, hop: 0, squash: -0.04 * falling };
  }
  const sinceImpact = elapsed - delay - fall;
  const bouncing = sinceImpact / bounce;
  const hop = bouncing < 1 ? bounceHeight * 4 * bouncing * (1 - bouncing) : 0;
  // mola amortecida a partir de cada batida no chão
  const spring = (time: number, strength: number): number =>
    time < 0 ? 0 : squash * strength * Math.exp(-time * 9) * Math.cos(time * 26);
  const [first, second] = AMPLIFIER_DROP.impacts;
  return { fall: 0, hop, squash: spring(sinceImpact, first) + spring(sinceImpact - bounce, second) };
}

/** Soma da força das batidas no chão que aconteceram entre `previous` e `current` (s). */
export function amplifierImpacts(previous: number, current: number): number {
  return impactTimes().reduce(
    (total, time, index) => total + (previous < time && current >= time ? AMPLIFIER_DROP.impacts[index] : 0),
    0,
  );
}
