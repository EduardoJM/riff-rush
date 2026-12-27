// Cena do fundo, atrás da pista. Cada cena tem a sua camada na página, que o
// SceneDirector mostra e esconde com um esmaecer cruzado. Só uma cena anima de
// cada vez: a que está entrando ou na tela.
import type { Rgb } from '../utils/colors.ts';

/** O que a cena precisa saber da tela e da música em cada frame. */
export interface SceneFrame {
  width: number;
  height: number;
  /** razão entre pixels do aparelho e pixels CSS (para canvas nítido) */
  pixelRatio: number;
  centerX: number;
  /** horizonte (y): onde a pista some ao longe */
  horizonY: number;
  /** tempo de animação (s) */
  time: number;
  /** tempo desde o frame anterior (s) */
  deltaSeconds: number;
  /** 1 logo na batida, caindo até 0 */
  pulse: number;
  /** 0 = luzes normais, 1 = luzes da energia */
  energyMix: number;
  energyRgb: Rgb;
}

/** Medidas que, quando mudam, pedem um novo `layout` (o centro, que desliza, não entra). */
const layoutKey = (frame: SceneFrame): string =>
  `${frame.width}x${frame.height}@${frame.pixelRatio}/${frame.horizonY}`;

export abstract class Scene {
  /** nome da cena (para depuração e para a classe CSS da camada) */
  abstract readonly name: string;
  /**
   * quanto tempo (s) a cena fica na tela; sem valor, vale o `interval` do
   * SceneDirector. Pode ser definido no `build` (o tempo de um vídeo, por exemplo).
   */
  duration?: number;
  /** camada da cena na página; null antes do primeiro `prepare` */
  protected root: HTMLElement | null = null;
  private built: Promise<void> | null = null;
  private running = false;
  private lastLayout = '';

  /**
   * Cria o conteúdo da cena dentro de `root`. Roda uma vez, antes da cena
   * aparecer pela primeira vez, e pode ser demorado (interpretar um SVG): o
   * diretor chama `prepare` com antecedência, fora do momento da troca.
   */
  protected abstract build(root: HTMLElement): void | Promise<void>;

  /** Anima um frame. Só é chamado enquanto a cena está na tela. */
  protected abstract animate(frame: SceneFrame): void;

  /** Ajusta a cena ao tamanho da tela e ao horizonte. Chamado quando eles mudam. */
  protected layout(_frame: SceneFrame): void {}

  /** Liga as animações que andam sozinhas (CSS, SMIL). */
  protected resume(): void {}

  /** Para as animações que andam sozinhas, para não gastar fora da tela. */
  protected pause(): void {}

  /** A cena está animando (entrando ou na tela). */
  get active(): boolean {
    return this.running;
  }

  /**
   * Cria a camada (escondida) e monta o conteúdo, sem mostrar. Roda uma vez só:
   * chamar de novo devolve a mesma promessa. Serve para adiantar o que é lento
   * (baixar um vídeo) para um momento de espera, como o carregamento da música.
   */
  load(container: HTMLElement): Promise<void> {
    if (!this.root) {
      const root = document.createElement('div');
      root.className = `scene-layer scene-${this.name}`;
      root.hidden = true;
      root.setAttribute('aria-hidden', 'true');
      container.append(root);
      this.root = root;
    }
    const root = this.root;
    this.built ??= Promise.resolve(this.build(root));
    return this.built;
  }

  /**
   * Deixa a cena pronta para entrar: monta o conteúdo (se o `load` ainda não
   * montou), ajusta ao frame e desenha o primeiro quadro, parado. A camada fica
   * quase transparente, já desenhada, até `show`.
   */
  async prepare(container: HTMLElement, frame: SceneFrame): Promise<void> {
    await this.load(container);
    const root = this.root;
    if (!root) {
      return;
    }
    root.hidden = false;
    this.lastLayout = layoutKey(frame);
    this.layout(frame);
    this.pause();
    this.animate(frame);
  }

  /** Começa a animar e a aparecer (o CSS faz o esmaecer), por cima da cena que sai. */
  show(): void {
    this.running = true;
    this.resume();
    this.root?.classList.add('scene-visible', 'scene-front');
  }

  /**
   * Para de animar e vai para baixo da cena que entra. Continua opaca até
   * `release`, para o fundo da página não aparecer no meio do esmaecer.
   */
  hide(): void {
    this.running = false;
    this.pause();
    this.root?.classList.remove('scene-front');
  }

  /** Depois de sumir: tira a camada da renderização. */
  release(): void {
    this.running = false;
    if (this.root) {
      this.root.hidden = true;
      this.root.classList.remove('scene-visible', 'scene-front');
    }
  }

  /** Um frame: ajusta o layout, se mudou, e anima. Fora da tela não faz nada. */
  update(frame: SceneFrame): void {
    if (!this.running) {
      return;
    }
    const key = layoutKey(frame);
    if (key !== this.lastLayout) {
      this.lastLayout = key;
      this.layout(frame);
    }
    this.animate(frame);
  }
}
