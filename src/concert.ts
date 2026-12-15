// Cenário de show atrás da pista: treliça com refletores, palco com caixas de
// som e a plateia em silhueta na parte de baixo da tela.
import { LANE_COLORS } from './config.ts';
import { hexToRgb, mixRgb, rgba, type Rgb } from './utils/colors.ts';

const LIGHT_RGB = LANE_COLORS.map(hexToRgb);
const SPOT_COUNT = 8;
const CROWD_SIZE = 90;
/** tempo (s) que cada cor das luzes dura antes de passar para a próxima */
const COLOR_STEP = 2;
const SILHOUETTE = '#030008';
const METAL = 'rgba(110,90,140,0.55)';

/** Cor da paleta das luzes pelo índice, dando a volta (aceita índice negativo). */
function lightAt(i: number): Rgb {
  const n = LIGHT_RGB.length;
  return LIGHT_RGB[((i % n) + n) % n];
}

/** O que o cenário precisa saber da tela e da música em cada frame. */
export interface ConcertFrame {
  W: number;
  H: number;
  cx: number;
  /** horizonte (y): onde fica o fundo do palco */
  hy: number;
  /** tempo de animação (s) */
  time: number;
  /** 1 logo na batida, caindo até 0 */
  pulse: number;
  /** 0 = luzes normais, 1 = luzes da energia */
  energyMix: number;
  energyRgb: Rgb;
}

/** Refletor pendurado na treliça. */
interface Spotlight {
  /** posição ao longo da treliça (0–1) */
  x: number;
  phase: number;
  /** velocidade do balanço */
  speed: number;
  /** abertura máxima do balanço (rad) */
  swing: number;
}

/** Uma pessoa da plateia. */
interface Fan {
  /** posição horizontal (0–1) */
  x: number;
  /** altura dos ombros, em fração da tela */
  height: number;
  /** tamanho relativo (0,8–1,2) */
  size: number;
  phase: number;
  /** quanto pula na batida (0–1) */
  jump: number;
  /** braços levantados */
  arms: 0 | 1 | 2;
}

/** Braços levantados de uma pessoa, a partir de um sorteio de 0 a 1. */
function armsUp(r: number): Fan['arms'] {
  if (r < 0.25) {
    return 2;
  }
  return r < 0.5 ? 1 : 0;
}

export class ConcertBackdrop {
  private readonly spots: Spotlight[];
  private readonly crowd: Fan[];

  constructor() {
    this.spots = Array.from({ length: SPOT_COUNT }, (_, i) => ({
      x: (i + 0.5) / SPOT_COUNT,
      phase: Math.random() * Math.PI * 2,
      speed: 0.5 + Math.random() * 0.6,
      swing: 0.3 + Math.random() * 0.25,
    }));
    this.crowd = Array.from({ length: CROWD_SIZE }, (_, i) => {
      const r = Math.random();
      return {
        x: (i + Math.random() * 0.8) / CROWD_SIZE,
        height: 0.1 + Math.random() * 0.07,
        size: 0.8 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        jump: 0.3 + Math.random() * 0.7,
        arms: armsUp(r),
      };
    });
  }

  /** Fundo do palco: luzes, piso, caixas de som e treliça. Vai antes do sol/vídeo. */
  drawBack(g: CanvasRenderingContext2D, f: ConcertFrame): void {
    const trussY = Math.max(12, f.hy * 0.1);
    const trussH = Math.min(14, Math.max(6, f.hy * 0.06));
    const deckY = f.hy + (f.H - f.hy) * 0.1;
    const left = f.W * 0.04, right = f.W * 0.96;

    this._drawDeck(g, f, deckY);
    this._drawBeams(g, f, trussY + trussH * 2.2, left, right);
    this._drawSpeakers(g, f, deckY);
    this._drawTruss(g, trussY, trussH, left, right, deckY);
    this._drawCans(g, f, trussY + trussH, trussH, left, right);
  }

  /** Plateia em silhueta na parte de baixo. Vai antes da pista, que fica por cima. */
  drawCrowd(g: CanvasRenderingContext2D, f: ConcertFrame): void {
    const base = Math.min(f.H * 0.034, f.W * 0.035);
    const bodies = new Path2D();
    const arms = new Path2D();
    for (const fan of this.crowd) {
      const r = base * fan.size;
      const sway = Math.sin(f.time * 1.3 + fan.phase) * r * 0.15;
      const bob = f.pulse * fan.jump * r * 0.6 + Math.sin(f.time * 2 + fan.phase) * r * 0.08;
      const x = fan.x * f.W + sway;
      const shoulders = f.H * (1 - fan.height) - bob;

      bodies.moveTo(x + 1.4 * r, shoulders);
      bodies.roundRect(x - 1.4 * r, shoulders, 2.8 * r, f.H - shoulders + 4, r * 0.8);
      bodies.moveTo(x + r, shoulders - r * 0.9);
      bodies.arc(x, shoulders - r * 0.9, r, 0, Math.PI * 2);

      const reach = shoulders - r * 2.6 - f.pulse * fan.jump * r * 0.6;
      if (fan.arms >= 1) {
        arms.moveTo(x + 1.1 * r, shoulders + r * 0.3);
        arms.lineTo(x + 1.6 * r + sway, reach);
      }
      if (fan.arms === 2) {
        arms.moveTo(x - 1.1 * r, shoulders + r * 0.3);
        arms.lineTo(x - 1.6 * r + sway, reach);
      }
    }

    const armW = base * 0.55;
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // contorno colorido: a luz do palco batendo nas bordas
    g.strokeStyle = rgba(this._lightColor(f), 0.25 + 0.35 * f.pulse);
    g.lineWidth = 3;
    g.stroke(bodies);
    g.lineWidth = armW + 3;
    g.stroke(arms);
    // silhueta escura por cima
    g.fillStyle = SILHOUETTE;
    g.fill(bodies);
    g.strokeStyle = SILHOUETTE;
    g.lineWidth = armW;
    g.stroke(arms);
    g.restore();
  }

  /** Cor geral das luzes agora: passa pelas cores das pistas, ou a da energia. */
  private _lightColor(f: ConcertFrame): Rgb {
    const step = f.time / COLOR_STEP;
    const i = Math.floor(step);
    const k = step - i;
    const smooth = k * k * (3 - 2 * k);
    const base = mixRgb(lightAt(i), lightAt(i + 1), smooth);
    return mixRgb(base, f.energyRgb, f.energyMix);
  }

  /** Cor de um refletor: cada um fica uma cor à frente do vizinho. */
  private _spotColor(f: ConcertFrame, i: number): Rgb {
    const step = Math.floor(f.time / COLOR_STEP) + i;
    return mixRgb(lightAt(step), f.energyRgb, f.energyMix);
  }

  private _spotX(spot: Spotlight, left: number, right: number): number {
    return left + (right - left) * spot.x;
  }

  private _drawBeams(g: CanvasRenderingContext2D, f: ConcertFrame, y: number, left: number, right: number): void {
    const len = f.H * 1.2;
    const strength = 0.16 + 0.14 * f.pulse;
    g.save();
    g.globalCompositeOperation = 'lighter';
    this.spots.forEach((spot, i) => {
      const x = this._spotX(spot, left, right);
      const angle = Math.PI / 2 + Math.sin(f.time * spot.speed + spot.phase) * spot.swing;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const ex = x + dx * len, ey = y + dy * len;
      const spread = len * 0.11;
      const col = this._spotColor(f, i);
      const grad = g.createLinearGradient(x, y, ex, ey);
      grad.addColorStop(0, rgba(col, strength));
      grad.addColorStop(1, rgba(col, 0));
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x - dy * 3, y + dx * 3);
      g.lineTo(ex - dy * spread, ey + dx * spread);
      g.lineTo(ex + dy * spread, ey - dx * spread);
      g.lineTo(x + dy * 3, y - dx * 3);
      g.closePath();
      g.fill();
    });
    g.restore();
  }

  private _drawDeck(g: CanvasRenderingContext2D, f: ConcertFrame, deckY: number): void {
    const col = this._lightColor(f);
    // piso do palco
    const floor = g.createLinearGradient(0, f.hy, 0, deckY);
    floor.addColorStop(0, '#1d0b2c');
    floor.addColorStop(1, '#0e0518');
    g.fillStyle = floor;
    g.fillRect(-20, f.hy, f.W + 40, deckY - f.hy);

    // luz batendo no fundo do palco
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.translate(f.cx, f.hy);
    g.scale(1, 0.18);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, f.W * 0.55);
    glow.addColorStop(0, rgba(col, 0.22 + 0.18 * f.pulse));
    glow.addColorStop(1, rgba(col, 0));
    g.fillStyle = glow;
    g.beginPath();
    g.arc(0, 0, f.W * 0.55, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // fita de LED na borda da frente
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = rgba(col, 0.15 + 0.2 * f.pulse);
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(-20, deckY);
    g.lineTo(f.W + 20, deckY);
    g.stroke();
    g.strokeStyle = rgba(col, 0.55 + 0.35 * f.pulse);
    g.lineWidth = 1.5;
    g.stroke();
    g.restore();
  }

  private _drawSpeakers(g: CanvasRenderingContext2D, f: ConcertFrame, deckY: number): void {
    const w = Math.min(90, Math.max(26, f.W * 0.07));
    const h = w * 0.75;
    const ring = rgba(this._lightColor(f), 0.25 + 0.3 * f.pulse);
    for (const x of [f.W * 0.1, f.W * 0.9 - w]) {
      for (let k = 0; k < 2; k++) {
        const y = deckY - h * (k + 1);
        g.fillStyle = '#0d0714';
        g.fillRect(x, y, w, h);
        g.strokeStyle = METAL;
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        // alto-falante: pulsa na batida
        const r = h * 0.32 * (1 + f.pulse * 0.08);
        g.fillStyle = '#050208';
        g.beginPath();
        g.arc(x + w / 2, y + h * 0.55, r, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = ring;
        g.lineWidth = 1.5;
        g.stroke();
      }
    }
  }

  private _drawTruss(
    g: CanvasRenderingContext2D, y: number, h: number, left: number, right: number, floorY: number,
  ): void {
    g.save();
    g.strokeStyle = METAL;
    g.lineWidth = 1.2;
    g.beginPath();
    // viga de cima
    g.moveTo(left - h, y);
    g.lineTo(right + h, y);
    g.moveTo(left - h, y + h);
    g.lineTo(right + h, y + h);
    for (let x = left - h, up = true; x < right + h; x += h, up = !up) {
      g.moveTo(x, up ? y : y + h);
      g.lineTo(x + h, up ? y + h : y);
    }
    // torres dos lados
    for (const cx of [left, right]) {
      g.moveTo(cx - h / 2, y);
      g.lineTo(cx - h / 2, floorY);
      g.moveTo(cx + h / 2, y);
      g.lineTo(cx + h / 2, floorY);
      for (let ty = y, flip = true; ty < floorY; ty += h, flip = !flip) {
        g.moveTo(flip ? cx - h / 2 : cx + h / 2, ty);
        g.lineTo(flip ? cx + h / 2 : cx - h / 2, Math.min(ty + h, floorY));
      }
    }
    g.stroke();
    g.restore();
  }

  private _drawCans(
    g: CanvasRenderingContext2D, f: ConcertFrame, y: number, size: number, left: number, right: number,
  ): void {
    this.spots.forEach((spot, i) => {
      const x = this._spotX(spot, left, right);
      g.fillStyle = '#1a1024';
      g.fillRect(x - size / 2, y, size, size * 1.2);
      // lente acesa
      g.save();
      g.globalCompositeOperation = 'lighter';
      const col = this._spotColor(f, i);
      const lens = g.createRadialGradient(x, y + size * 1.2, 0, x, y + size * 1.2, size * 1.6);
      lens.addColorStop(0, rgba(col, 0.9));
      lens.addColorStop(1, rgba(col, 0));
      g.fillStyle = lens;
      g.beginPath();
      g.arc(x, y + size * 1.2, size * 1.6, 0, Math.PI * 2);
      g.fill();
      g.restore();
    });
  }
}
