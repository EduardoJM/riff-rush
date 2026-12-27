// Cenário de show atrás da pista: treliça com refletores, palco com caixas de
// som e a plateia em silhueta na parte de baixo da tela.
import { LANE_COLORS } from '../config.ts';
import { hexToRgb, mixRgb, rgba, type Rgb } from '../utils/colors.ts';

const LIGHT_RGB = LANE_COLORS.map(hexToRgb);
const SPOT_COUNT = 8;
const CROWD_SIZE = 90;
/** tempo (s) que cada cor das luzes dura antes de passar para a próxima */
const COLOR_STEP = 2;
const SILHOUETTE = '#030008';
const METAL = 'rgba(110,90,140,0.55)';

/** Cor da paleta das luzes pelo índice, dando a volta (aceita índice negativo). */
function lightAt(i: number): Rgb {
  const count = LIGHT_RGB.length;
  return LIGHT_RGB[((i % count) + count) % count];
}

/** O que o cenário precisa saber da tela e da música em cada frame. */
export interface ConcertFrame {
  width: number;
  height: number;
  centerX: number;
  /** horizonte (y): onde fica o fundo do palco */
  horizonY: number;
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
function armsUp(draw: number): Fan['arms'] {
  if (draw < 0.25) {
    return 2;
  }
  return draw < 0.5 ? 1 : 0;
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
      const draw = Math.random();
      return {
        x: (i + Math.random() * 0.8) / CROWD_SIZE,
        height: 0.1 + Math.random() * 0.07,
        size: 0.8 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        jump: 0.3 + Math.random() * 0.7,
        arms: armsUp(draw),
      };
    });
  }

  /** Fundo do palco: luzes, piso, caixas de som e treliça. Vai antes do sol/vídeo. */
  drawBack(context: CanvasRenderingContext2D, frame: ConcertFrame): void {
    const trussY = Math.max(12, frame.horizonY * 0.1);
    const trussHeight = Math.min(14, Math.max(6, frame.horizonY * 0.06));
    const deckY = frame.horizonY + (frame.height - frame.horizonY) * 0.1;
    const left = frame.width * 0.04, right = frame.width * 0.96;

    this._drawDeck(context, frame, deckY);
    this._drawBeams(context, frame, trussY + trussHeight * 2.2, left, right);
    this._drawSpeakers(context, frame, deckY);
    this._drawTruss(context, trussY, trussHeight, left, right, deckY);
    this._drawCans(context, frame, trussY + trussHeight, trussHeight, left, right);
  }

  /** Plateia em silhueta na parte de baixo. Vai antes da pista, que fica por cima. */
  drawCrowd(context: CanvasRenderingContext2D, frame: ConcertFrame): void {
    const base = Math.min(frame.height * 0.034, frame.width * 0.035);
    const bodies = new Path2D();
    const arms = new Path2D();
    for (const fan of this.crowd) {
      const radius = base * fan.size;
      const sway = Math.sin(frame.time * 1.3 + fan.phase) * radius * 0.15;
      const bounce = frame.pulse * fan.jump * radius * 0.6 + Math.sin(frame.time * 2 + fan.phase) * radius * 0.08;
      const x = fan.x * frame.width + sway;
      const shoulders = frame.height * (1 - fan.height) - bounce;

      bodies.moveTo(x + 1.4 * radius, shoulders);
      bodies.roundRect(x - 1.4 * radius, shoulders, 2.8 * radius, frame.height - shoulders + 4, radius * 0.8);
      bodies.moveTo(x + radius, shoulders - radius * 0.9);
      bodies.arc(x, shoulders - radius * 0.9, radius, 0, Math.PI * 2);

      const reach = shoulders - radius * 2.6 - frame.pulse * fan.jump * radius * 0.6;
      if (fan.arms >= 1) {
        arms.moveTo(x + 1.1 * radius, shoulders + radius * 0.3);
        arms.lineTo(x + 1.6 * radius + sway, reach);
      }
      if (fan.arms === 2) {
        arms.moveTo(x - 1.1 * radius, shoulders + radius * 0.3);
        arms.lineTo(x - 1.6 * radius + sway, reach);
      }
    }

    const armWidth = base * 0.55;
    context.save();
    context.lineCap = 'round';
    context.lineJoin = 'round';
    // contorno colorido: a luz do palco batendo nas bordas
    context.strokeStyle = rgba(this._lightColor(frame), 0.25 + 0.35 * frame.pulse);
    context.lineWidth = 3;
    context.stroke(bodies);
    context.lineWidth = armWidth + 3;
    context.stroke(arms);
    // silhueta escura por cima
    context.fillStyle = SILHOUETTE;
    context.fill(bodies);
    context.strokeStyle = SILHOUETTE;
    context.lineWidth = armWidth;
    context.stroke(arms);
    context.restore();
  }

  /** Cor geral das luzes agora: passa pelas cores das pistas, ou a da energia. */
  private _lightColor(frame: ConcertFrame): Rgb {
    const step = frame.time / COLOR_STEP;
    const i = Math.floor(step);
    const blend = step - i;
    const smooth = blend * blend * (3 - 2 * blend);
    const base = mixRgb(lightAt(i), lightAt(i + 1), smooth);
    return mixRgb(base, frame.energyRgb, frame.energyMix);
  }

  /** Cor de um refletor: cada um fica uma cor à frente do vizinho. */
  private _spotColor(frame: ConcertFrame, i: number): Rgb {
    const step = Math.floor(frame.time / COLOR_STEP) + i;
    return mixRgb(lightAt(step), frame.energyRgb, frame.energyMix);
  }

  private _spotX(spot: Spotlight, left: number, right: number): number {
    return left + (right - left) * spot.x;
  }

  private _drawBeams(context: CanvasRenderingContext2D, frame: ConcertFrame, y: number, left: number, right: number): void {
    const beamLength = frame.height * 1.2;
    const strength = 0.16 + 0.14 * frame.pulse;
    context.save();
    context.globalCompositeOperation = 'lighter';
    this.spots.forEach((spot, i) => {
      const x = this._spotX(spot, left, right);
      const angle = Math.PI / 2 + Math.sin(frame.time * spot.speed + spot.phase) * spot.swing;
      const directionX = Math.cos(angle), directionY = Math.sin(angle);
      const endX = x + directionX * beamLength, endY = y + directionY * beamLength;
      const spread = beamLength * 0.11;
      const color = this._spotColor(frame, i);
      const gradient = context.createLinearGradient(x, y, endX, endY);
      gradient.addColorStop(0, rgba(color, strength));
      gradient.addColorStop(1, rgba(color, 0));
      context.fillStyle = gradient;
      context.beginPath();
      context.moveTo(x - directionY * 3, y + directionX * 3);
      context.lineTo(endX - directionY * spread, endY + directionX * spread);
      context.lineTo(endX + directionY * spread, endY - directionX * spread);
      context.lineTo(x + directionY * 3, y - directionX * 3);
      context.closePath();
      context.fill();
    });
    context.restore();
  }

  private _drawDeck(context: CanvasRenderingContext2D, frame: ConcertFrame, deckY: number): void {
    const color = this._lightColor(frame);
    // piso do palco
    const floor = context.createLinearGradient(0, frame.horizonY, 0, deckY);
    floor.addColorStop(0, '#1d0b2c');
    floor.addColorStop(1, '#0e0518');
    context.fillStyle = floor;
    context.fillRect(-20, frame.horizonY, frame.width + 40, deckY - frame.horizonY);

    // luz batendo no fundo do palco
    context.save();
    context.globalCompositeOperation = 'lighter';
    context.translate(frame.centerX, frame.horizonY);
    context.scale(1, 0.18);
    const glow = context.createRadialGradient(0, 0, 0, 0, 0, frame.width * 0.55);
    glow.addColorStop(0, rgba(color, 0.22 + 0.18 * frame.pulse));
    glow.addColorStop(1, rgba(color, 0));
    context.fillStyle = glow;
    context.beginPath();
    context.arc(0, 0, frame.width * 0.55, 0, Math.PI * 2);
    context.fill();
    context.restore();

    // fita de LED na borda da frente
    context.save();
    context.globalCompositeOperation = 'lighter';
    context.strokeStyle = rgba(color, 0.15 + 0.2 * frame.pulse);
    context.lineWidth = 6;
    context.beginPath();
    context.moveTo(-20, deckY);
    context.lineTo(frame.width + 20, deckY);
    context.stroke();
    context.strokeStyle = rgba(color, 0.55 + 0.35 * frame.pulse);
    context.lineWidth = 1.5;
    context.stroke();
    context.restore();
  }

  private _drawSpeakers(context: CanvasRenderingContext2D, frame: ConcertFrame, deckY: number): void {
    const boxWidth = Math.min(90, Math.max(26, frame.width * 0.07));
    const boxHeight = boxWidth * 0.75;
    const ring = rgba(this._lightColor(frame), 0.25 + 0.3 * frame.pulse);
    for (const x of [frame.width * 0.1, frame.width * 0.9 - boxWidth]) {
      for (let stack = 0; stack < 2; stack++) {
        const y = deckY - boxHeight * (stack + 1);
        context.fillStyle = '#0d0714';
        context.fillRect(x, y, boxWidth, boxHeight);
        context.strokeStyle = METAL;
        context.lineWidth = 1;
        context.strokeRect(x + 0.5, y + 0.5, boxWidth - 1, boxHeight - 1);
        // alto-falante: pulsa na batida
        const radius = boxHeight * 0.32 * (1 + frame.pulse * 0.08);
        context.fillStyle = '#050208';
        context.beginPath();
        context.arc(x + boxWidth / 2, y + boxHeight * 0.55, radius, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = ring;
        context.lineWidth = 1.5;
        context.stroke();
      }
    }
  }

  private _drawTruss(
    context: CanvasRenderingContext2D, y: number, cell: number, left: number, right: number, floorY: number,
  ): void {
    context.save();
    context.strokeStyle = METAL;
    context.lineWidth = 1.2;
    context.beginPath();
    // viga de cima
    context.moveTo(left - cell, y);
    context.lineTo(right + cell, y);
    context.moveTo(left - cell, y + cell);
    context.lineTo(right + cell, y + cell);
    for (let x = left - cell, up = true; x < right + cell; x += cell, up = !up) {
      context.moveTo(x, up ? y : y + cell);
      context.lineTo(x + cell, up ? y + cell : y);
    }
    // torres dos lados
    for (const towerX of [left, right]) {
      context.moveTo(towerX - cell / 2, y);
      context.lineTo(towerX - cell / 2, floorY);
      context.moveTo(towerX + cell / 2, y);
      context.lineTo(towerX + cell / 2, floorY);
      for (let towerY = y, flip = true; towerY < floorY; towerY += cell, flip = !flip) {
        context.moveTo(flip ? towerX - cell / 2 : towerX + cell / 2, towerY);
        context.lineTo(flip ? towerX + cell / 2 : towerX - cell / 2, Math.min(towerY + cell, floorY));
      }
    }
    context.stroke();
    context.restore();
  }

  private _drawCans(
    context: CanvasRenderingContext2D, frame: ConcertFrame, y: number, size: number, left: number, right: number,
  ): void {
    this.spots.forEach((spot, i) => {
      const x = this._spotX(spot, left, right);
      context.fillStyle = '#1a1024';
      context.fillRect(x - size / 2, y, size, size * 1.2);
      // lente acesa
      context.save();
      context.globalCompositeOperation = 'lighter';
      const color = this._spotColor(frame, i);
      const lens = context.createRadialGradient(x, y + size * 1.2, 0, x, y + size * 1.2, size * 1.6);
      lens.addColorStop(0, rgba(color, 0.9));
      lens.addColorStop(1, rgba(color, 0));
      context.fillStyle = lens;
      context.beginPath();
      context.arc(x, y + size * 1.2, size * 1.6, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
  }
}
