// Cena feita de um SVG. O SVG vai direto na página (com ids e classes
// prefixados), para que as animações CSS e SMIL dele rodem, e a subclasse
// controla o resto a cada frame (batida, energia).
//
// Combinações com o desenho:
// - `data-horizon` no <svg>: y do horizonte do desenho, no sistema do viewBox.
//   A cena é ajustada para esse y ficar no horizonte da pista.
// - `data-ground` no <svg>: cor do chão, que preenche o que sobra abaixo do
//   desenho quando a tela é mais alta que ele.
import { scopeSvg } from '../utils/svg.ts';
import { placementTransform, placeView } from './placement.ts';
import { Scene, type SceneFrame } from './scene.ts';

export abstract class SvgScene extends Scene {
  /** o SVG na página, depois do `build` */
  protected svg: SVGSVGElement | null = null;
  private view = { width: 1920, height: 1080, horizon: 640 };

  /**
   * `source`: o texto do SVG. `prefix`: prefixo dos ids e classes, único por
   * cena. `extraClasses`: classes que a subclasse põe e o `<style>` usa.
   */
  constructor(
    private readonly source: string,
    private readonly prefix: string,
    private readonly extraClasses: string[] = [],
  ) {
    super();
  }

  protected build(root: HTMLElement): void {
    const parsed = new DOMParser().parseFromString(scopeSvg(this.source, this.prefix, this.extraClasses), 'image/svg+xml');
    const svg = document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
    svg.querySelectorAll('script, title').forEach((element) => element.remove());
    const [, , width, height] = (svg.getAttribute('viewBox') ?? '0 0 1920 1080').split(/[\s,]+/).map(Number);
    this.view = { width, height, horizon: Number(svg.dataset.horizon ?? height) };
    // o tamanho fica o do viewBox; a escala vem do transform (só compõe, sem refazer o desenho)
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.classList.add('scene-svg');
    root.style.backgroundColor = svg.dataset.ground ?? '#07020f';
    root.append(svg);
    this.svg = svg;
  }

  protected layout(frame: SceneFrame): void {
    if (!this.svg) {
      return;
    }
    this.svg.style.transform = placementTransform(placeView(this.view, frame));
  }

  protected resume(): void {
    this.svg?.unpauseAnimations();
    this.root?.classList.remove('scene-paused');
  }

  protected pause(): void {
    this.svg?.pauseAnimations();
    this.root?.classList.add('scene-paused');
  }

  /** Elemento do desenho pelo id original (sem o prefixo). */
  protected part<T extends Element = SVGElement>(id: string): T | null {
    return this.svg?.querySelector<T>(`#${this.prefix}-${id}`) ?? null;
  }

  /** Elementos do desenho pela classe original (sem o prefixo). */
  protected parts<T extends Element = SVGElement>(className: string): T[] {
    return this.svg ? [...this.svg.querySelectorAll<T>(`.${this.prefix}-${className}`)] : [];
  }

  /** Nome de uma classe com o prefixo da cena (para pôr pelo código). */
  protected className(name: string): string {
    return `${this.prefix}-${name}`;
  }
}
