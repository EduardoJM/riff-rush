// Onde pôr na tela uma arte de tamanho fixo (SVG, vídeo) que tem um horizonte
// próprio, para ele ficar em cima do horizonte da pista.

/** Onde a arte fica na tela: escala e deslocamento do canto de cima à esquerda. */
export interface ViewPlacement {
  scale: number;
  x: number;
  y: number;
}

/** Tamanho da arte e y do horizonte dela, no sistema de coordenadas da própria arte. */
export interface ViewSize {
  width: number;
  height: number;
  horizon: number;
}

/**
 * Escala e posição para a arte cobrir a largura da tela e todo o céu, com o
 * horizonte da arte em cima do horizonte da pista. O que fica abaixo da arte é
 * preenchido com a cor do chão.
 */
export function placeView(view: ViewSize, screen: { width: number; horizonY: number }): ViewPlacement {
  const scale = Math.max(screen.width / view.width, screen.horizonY / view.horizon);
  return {
    scale,
    x: (screen.width - view.width * scale) / 2,
    y: screen.horizonY - view.horizon * scale,
  };
}

/** Escala e posição para a arte cobrir a tela toda, centralizada (o que sobra é cortado). */
export function coverView(view: ViewSize, screen: { width: number; height: number }): ViewPlacement {
  const scale = Math.max(screen.width / view.width, screen.height / view.height);
  return {
    scale,
    x: (screen.width - view.width * scale) / 2,
    y: (screen.height - view.height * scale) / 2,
  };
}

/** O `transform` CSS que põe a arte (com origem no canto de cima à esquerda) no lugar. */
export function placementTransform(placement: ViewPlacement): string {
  return `translate(${placement.x}px, ${placement.y}px) scale(${placement.scale})`;
}
