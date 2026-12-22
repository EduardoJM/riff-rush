// Tremor da pista (canvas): trancos rápidos e aleatórios que decaem sozinhos.

/** Intensidade do tremor da pista em cada evento, em unidades da escala da pista. */
export const TRACK_SHAKE = {
  miss: 0.06,
  rise: 0.1,
  amplifier: 0.16,
  lightning: 0.12,
  energy: 0.25,
} as const;

const TRACK_SHAKE_DECAY = 0.8; // quanto a intensidade cai por segundo

/**
 * Tremor rápido e aleatório da pista: cada evento dá um tranco e a
 * intensidade vai caindo sozinha. Desloca tudo em até ±intensidade/2 · escala.
 */
export class TrackShake {
  /** intensidade atual (em unidades da escala da pista) */
  private intensity = 0;

  /** Dá um tranco; não diminui um tremor mais forte em andamento. */
  kick(amount: number): void {
    this.intensity = Math.max(this.intensity, amount);
  }

  reset(): void {
    this.intensity = 0;
  }

  /** Avança o tempo e devolve o deslocamento (px) deste frame. */
  update(deltaSeconds: number, trackScale: number): { x: number; y: number } {
    this.intensity = Math.max(0, this.intensity - deltaSeconds * TRACK_SHAKE_DECAY);
    const maxOffset = this.intensity * trackScale;
    return { x: (Math.random() - 0.5) * maxOffset, y: (Math.random() - 0.5) * maxOffset };
  }
}
