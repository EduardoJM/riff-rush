// Tela de carregamento: a guitarra soltando raios, em tela cheia, com uma barra
// de segmentos. Sem progresso conhecido, a barra anima em ciclo; com ele, acende
// a fração carregada.
import loadingSvg from './loadingScreen.svg?raw';

/** prefixo dos ids e classes do SVG, para não colidir com os da página */
export const LOADING_PREFIX = 'loading-screen';

/** tempo do esmaecer ao esconder (igual ao do CSS) */
const FADE_MILLISECONDS = 400;

/**
 * Prefixa os ids e as classes do SVG, nos atributos, nas referências `url(#…)`
 * e nos seletores do `<style>`. O SVG vai direto na página, e nomes como
 * `grade`, `luz` ou `on` poderiam pegar o CSS ou os ids do jogo.
 */
export function scopeSvg(source: string, prefix: string): string {
  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const classes = new Set(
    [...source.matchAll(/\bclass="([^"]+)"/g)].flatMap((match) => match[1].split(/\s+/)),
  );
  // classes que só o script do SVG punha (o progresso manual)
  classes.add('manual');
  classes.add('on');
  const name = (original: string): string => `${prefix}-${original}`;
  const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

  let scoped = source
    .replace(/\bid="([^"]+)"/g, (_match, id: string) => `id="${name(id)}"`)
    .replace(/\bclass="([^"]+)"/g, (_match, list: string) =>
      `class="${list.split(/\s+/).map(name).join(' ')}"`)
    .replace(/url\(#([^)]+)\)/g, (_match, id: string) => `url(#${name(id)})`);

  // seletores dentro do <style>: #id e .classe, sem pegar cores (#fff0dc) nem
  // números (.6) nem nomes que só começam igual (#luz em #luz-g)
  scoped = scoped.replace(/<style>([\s\S]*?)<\/style>/, (_match, css: string) => {
    let result = css;
    for (const id of ids) {
      result = result.replace(new RegExp(`#${escape(id)}(?![\\w-])`, 'g'), `#${name(id)}`);
    }
    for (const className of classes) {
      result = result.replace(new RegExp(`\\.${escape(className)}(?![\\w-])`, 'g'), `.${name(className)}`);
    }
    // os @keyframes também são globais
    result = result.replace(/@keyframes ([\w-]+)/g, (_keyframesMatch, keyframes: string) => `@keyframes ${name(keyframes)}`)
      .replace(/animation:([\w-]+)/g, (_animationMatch, keyframes: string) => `animation:${name(keyframes)}`);
    return `<style>${result}</style>`;
  });
  return scoped;
}

/** Quantos segmentos acender para a fração carregada (0 a 1). */
export function litSegments(progress: number, total: number): number {
  const fraction = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  return Math.round(fraction * total);
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** o desenho inteiro, e o recorte para telas em pé (guitarra, raios e barra) */
const FULL_VIEW = '0 0 1920 1080';
const NARROW_VIEW = '380 60 1160 1000';

export class LoadingScreen {
  private readonly bar: SVGGElement;
  private readonly segments: SVGElement[];
  private readonly label: SVGTextElement;
  private readonly svg: SVGSVGElement;
  private visible = false;
  private hideTimer: number | undefined;
  /** último estado da barra (evita mexer no DOM à toa) */
  private shownSegments: number | null = -1;

  constructor(private readonly container: HTMLElement) {
    const parsed = new DOMParser().parseFromString(scopeSvg(loadingSvg, LOADING_PREFIX), 'image/svg+xml');
    const svg = parsed.documentElement as unknown as SVGSVGElement;
    // o script do SVG não roda (inserido por DOM) e o progresso é feito aqui
    svg.querySelectorAll('script, title').forEach((element) => element.remove());
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('aria-hidden', 'true');
    svg.removeAttribute('role');

    const bar = svg.querySelector<SVGGElement>(`#${LOADING_PREFIX}-carregamento`);
    if (!bar) {
      throw new Error('loadingScreen.svg: falta o grupo #carregamento');
    }
    // o "CARREGANDO" do desenho é um contorno fixo: vira texto, para traduzir
    bar.querySelector('path[fill="#fff0dc"]')?.remove();
    const label = document.createElementNS(SVG_NAMESPACE, 'text');
    label.setAttribute('x', '1072');
    label.setAttribute('y', '976');
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('fill', '#fff0dc');
    label.setAttribute('font-size', '52');
    label.setAttribute('font-weight', '900');
    label.setAttribute('letter-spacing', '2');
    label.setAttribute('font-family', 'Impact, Haettenschweiler, "Arial Narrow Bold", system-ui, sans-serif');
    bar.insertBefore(label, bar.querySelector(`.${LOADING_PREFIX}-ponto`));

    this.svg = document.importNode(svg, true);
    this.bar = this.svg.querySelector<SVGGElement>(`#${LOADING_PREFIX}-carregamento`)!;
    this.label = this.bar.querySelector('text')!;
    this.segments = [...this.bar.querySelectorAll<SVGElement>(`.${LOADING_PREFIX}-seg`)];
    container.append(this.svg);
    this._fit();
    window.addEventListener('resize', () => this._fit());
  }

  /**
   * Mostra a tela. `progress` de 0 a 1 acende a parte carregada da barra; sem
   * ele (ou 0), a barra anima em ciclo.
   */
  show(label: string, progress?: number): void {
    if (this.label.textContent !== label) {
      this.label.textContent = label;
    }
    this._progress(progress && progress > 0 ? litSegments(progress, this.segments.length) : null);
    if (this.visible) {
      return;
    }
    this.visible = true;
    clearTimeout(this.hideTimer);
    this.container.hidden = false;
    this.container.classList.remove('leaving');
  }

  /** Esconde a tela, esmaecendo. */
  hide(): void {
    if (!this.visible) {
      return;
    }
    this.visible = false;
    this.container.classList.add('leaving');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.container.hidden = true;
      this.container.classList.remove('leaving');
    }, FADE_MILLISECONDS);
  }

  /** null: barra em ciclo; número: quantos segmentos acesos. */
  private _progress(lit: number | null): void {
    if (lit === this.shownSegments) {
      return;
    }
    this.shownSegments = lit;
    this.bar.classList.toggle(`${LOADING_PREFIX}-manual`, lit !== null);
    this.segments.forEach((segment, i) => {
      segment.classList.toggle(`${LOADING_PREFIX}-on`, lit !== null && i < lit);
    });
  }

  /**
   * Tela larga: o desenho cobre tudo (corta as bordas). Tela estreita (celular
   * em pé): só a parte com a guitarra, os raios e a barra, inteira, para a
   * barra de baixo não ser cortada.
   */
  private _fit(): void {
    const wide = window.innerWidth / Math.max(1, window.innerHeight) >= 4 / 3;
    this.svg.setAttribute('viewBox', wide ? FULL_VIEW : NARROW_VIEW);
    this.svg.setAttribute('preserveAspectRatio', wide ? 'xMidYMid slice' : 'xMidYMid meet');
  }
}
