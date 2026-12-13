// Utilitários de cor.

/** Cor em RGB (0–255). */
export type Rgb = [number, number, number];

/** Converte uma cor hexadecimal ("#rrggbb") em RGB. */
export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Multiplica um canal de cor, limitando a 255 e descartando a parte fracionária. */
function scaleChannel(channel: number, factor: number): number {
  return Math.trunc(Math.min(255, channel * factor));
}

/**
 * Monta uma cor CSS "rgba(...)".
 * @param alpha opacidade (0–1)
 * @param brightness multiplica cada canal (acima de 1 clareia, abaixo escurece)
 */
export function rgba(rgb: Readonly<Rgb>, alpha = 1, brightness = 1): string {
  const [r, g, b] = rgb.map((channel) => scaleChannel(channel, brightness));
  return `rgba(${r},${g},${b},${alpha})`;
}
