// Amplificador valvulado no pé da pista: as quatro válvulas mostram o combo
// atual do jogador. A arte vem de amplifier.svg; as camadas fixas viram
// imagens e os dígitos são desenhados no canvas, entre o corpo e a grade.
import amplifierSvg from './amplifier.svg?raw';

/** Quantas válvulas (dígitos) o contador tem. */
export const COUNTER_TUBES = 4;
/** Maior valor que cabe nas válvulas. */
export const COUNTER_MAXIMUM = 10 ** COUNTER_TUBES - 1;
/** Opacidade dos zeros à esquerda (válvula apagada), igual ao CSS do SVG. */
const UNLIT_OPACITY = 0.16;

export interface CounterDigit {
  digit: number;
  /** false nos zeros à esquerda: a válvula fica apagada */
  lit: boolean;
}

/** Dígitos das válvulas para um valor: 128 vira 0 1 2 8, com o primeiro zero apagado. */
export function counterDigits(count: number): CounterDigit[] {
  const value = Math.max(0, Math.min(COUNTER_MAXIMUM, Math.floor(count) || 0));
  const significant = String(value).length;
  return [...String(value).padStart(COUNTER_TUBES, '0')].map((digit, index) => ({
    digit: Number(digit),
    lit: index >= COUNTER_TUBES - significant,
  }));
}

/** Um traço de um dígito (cada dígito tem várias camadas de brilho). */
interface DigitStroke {
  path: Path2D;
  color: string;
  width: number;
  opacity: number;
}

interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface AmplifierArt {
  viewBox: ViewBox;
  /** corpo e válvulas, um por quantidade de válvulas acesas (1 a 4, da direita para a esquerda) */
  backLayers: HTMLImageElement[];
  /** grade, painel e botões, por cima dos dígitos */
  frontLayer: HTMLImageElement;
  /** traços de cada dígito (0 a 9) de cada válvula */
  digits: DigitStroke[][][];
}

function svgImage(element: Element): HTMLImageElement {
  const text = new XMLSerializer().serializeToString(element);
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  return image;
}

function parseArt(): AmplifierArt {
  const root = new DOMParser().parseFromString(amplifierSvg, 'image/svg+xml').documentElement;
  root.querySelector('script')?.remove();
  root.querySelector('title')?.remove();
  const [x, y, width, height] = (root.getAttribute('viewBox') ?? '0 0 1 1').split(/\s+/).map(Number);

  // tira os dígitos do SVG e guarda cada um como traços para o canvas
  const digits: DigitStroke[][][] = [];
  for (let tube = 0; tube < COUNTER_TUBES; tube++) {
    const tubeDigits: DigitStroke[][] = [];
    for (const group of root.querySelectorAll(`#digito-${tube + 1} [data-n]`)) {
      tubeDigits[Number(group.getAttribute('data-n'))] = [...group.querySelectorAll('path')].map((path) => ({
        path: new Path2D(path.getAttribute('d') ?? ''),
        color: path.getAttribute('stroke') ?? '#fff',
        width: Number(path.getAttribute('stroke-width') ?? 1),
        opacity: Number(path.getAttribute('stroke-opacity') ?? 1),
      }));
      group.remove();
    }
    digits.push(tubeDigits);
  }

  // o que vem depois do contador (grade, painel, botões) fica por cima dos dígitos
  const counter = root.querySelector('#contador');
  const children = [...root.children];
  const counterIndex = counter ? children.indexOf(counter) : children.length - 1;
  const isShared = (element: Element): boolean => element.tagName === 'defs' || element.tagName === 'style';
  const inFront = children.filter((element, index) => index > counterIndex && !isShared(element));
  const front = root.cloneNode(true) as Element;
  [...front.children].forEach((element, index) => {
    if (index <= counterIndex && !isShared(element)) {
      element.remove();
    }
  });
  inFront.forEach((element) => element.remove());

  // válvulas apagadas (zeros à esquerda) não têm brilho em volta
  const backLayers: HTMLImageElement[] = [];
  for (let litTubes = 1; litTubes <= COUNTER_TUBES; litTubes++) {
    for (let tube = 0; tube < COUNTER_TUBES; tube++) {
      root.querySelector(`#digito-${tube + 1}`)?.setAttribute('class', tube < COUNTER_TUBES - litTubes ? 'apagado' : '');
    }
    backLayers.push(svgImage(root));
  }

  return { viewBox: { x, y, width, height }, backLayers, frontLayer: svgImage(front), digits };
}

export class AmplifierCounter {
  private art: AmplifierArt | null = null;

  /** Proporção largura/altura do desenho. */
  get aspect(): number {
    return this.loadArt().viewBox.width / this.loadArt().viewBox.height;
  }

  private loadArt(): AmplifierArt {
    this.art ??= parseArt();
    return this.art;
  }

  private ready(art: AmplifierArt): boolean {
    return [...art.backLayers, art.frontLayer].every((image) => image.complete && image.naturalWidth > 0);
  }

  /** Desenha o amplificador no retângulo dado (a altura pode achatar o desenho). */
  draw(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, count: number): void {
    const art = this.loadArt();
    if (!this.ready(art)) {
      return;
    }
    const { viewBox } = art;
    const digits = counterDigits(count);
    const litTubes = digits.filter((digit) => digit.lit).length;

    context.drawImage(art.backLayers[litTubes - 1], x, y, width, height);

    context.save();
    const scaleX = width / viewBox.width, scaleY = height / viewBox.height;
    context.translate(x - viewBox.x * scaleX, y - viewBox.y * scaleY);
    context.scale(scaleX, scaleY);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    digits.forEach(({ digit, lit }, tube) => {
      for (const stroke of art.digits[tube]?.[digit] ?? []) {
        context.globalAlpha = stroke.opacity * (lit ? 1 : UNLIT_OPACITY);
        context.strokeStyle = stroke.color;
        context.lineWidth = stroke.width;
        context.stroke(stroke.path);
      }
    });
    context.restore();

    context.drawImage(art.frontLayer, x, y, width, height);
  }
}
