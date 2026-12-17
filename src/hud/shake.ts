// Balanço da tela: curvas de deslocamento/rotação e aplicação nos elementos.

/** Deslocamento da tela num instante. */
export interface ShakeOffset {
  /** px */
  x: number;
  /** px */
  y: number;
  /** graus */
  degrees: number;
}

/** Balanço da tela durante os aplausos. */
export interface Shake {
  /** início (s) */
  start: number;
  /** duração (s) */
  duration: number;
  /** intensidade */
  intensity: number;
}

const SHAKE_PIXELS = 5;      // amplitude do balanço da tela nos aplausos (px)
const SHAKE_DEGREES = 0.35;  // rotação máxima (graus)
const TAU = 2 * Math.PI;

export const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Balanço lento dos aplausos: sobe rápido, acompanha o fade-out.
 * `elapsed` = segundos desde o início (0 ≤ elapsed < shake.duration).
 */
export function applauseShake(shake: Shake, elapsed: number): ShakeOffset {
  const fade = Math.min(1.2, shake.duration * 0.4);
  const envelope = Math.min(1, elapsed / 0.25) * Math.min(1, (shake.duration - elapsed) / fade);
  const amplitude = SHAKE_PIXELS * shake.intensity * envelope;
  return {
    x: amplitude * Math.sin(TAU * 1.7 * elapsed) + amplitude * 0.35 * Math.sin(TAU * 3.1 * elapsed + 0.7),
    y: amplitude * 0.6 * Math.sin(TAU * 2.3 * elapsed + 1.3),
    degrees: SHAKE_DEGREES * shake.intensity * envelope * Math.sin(TAU * 1.1 * elapsed + 0.4),
  };
}

/**
 * Chacoalhão da comemoração: golpe forte no começo, que vai morrendo;
 * frequências altas = chacoalhar. `elapsed` = segundos desde o início (0 ≤ elapsed < duration).
 */
export function celebrationShake(elapsed: number, duration: number, power: number): ShakeOffset {
  const envelope = Math.min(1, elapsed / 0.08) * (1 - elapsed / duration) ** 2;
  const amplitude = 14 * power * envelope;
  return {
    x: amplitude * (Math.sin(TAU * 7.3 * elapsed) + 0.5 * Math.sin(TAU * 13.1 * elapsed + 1.7)),
    y: amplitude * 0.7 * Math.sin(TAU * 9.7 * elapsed + 0.6),
    degrees: 1.2 * power * envelope * Math.sin(TAU * 5.9 * elapsed + 2.1),
  };
}

/** Desloca os elementos; 0, 0, 0 volta ao normal. */
export function applyShake(elements: readonly HTMLElement[], x: number, y: number, degrees: number): void {
  const still = !x && !y && !degrees;
  const translate = still ? '' : `${x.toFixed(2)}px ${y.toFixed(2)}px`;
  const rotate = still ? '' : `${degrees.toFixed(3)}deg`;
  for (const element of elements) {
    element.style.translate = translate; // propriedades separadas: não brigam com `transform` do CSS
    element.style.rotate = rotate;
  }
}
