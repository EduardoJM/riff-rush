// Utilitários de cor.

/** Cor em RGB (0–255). */
export type Rgb = [number, number, number];

/** Converte uma cor hexadecimal ("#rrggbb") em RGB. */
export function hexToRgb(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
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

/** Mistura duas cores: amount = 0 dá `from`, amount = 1 dá `to`. */
export function mixRgb(from: Readonly<Rgb>, to: Readonly<Rgb>, amount: number): Rgb {
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ];
}
