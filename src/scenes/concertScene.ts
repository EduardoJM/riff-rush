// O show: céu estrelado, treliça com refletores, palco com caixas de som e a
// plateia em silhueta. Desenhado num canvas próprio, atrás da pista.
import { Scene, type SceneFrame } from './scene.ts';
import { ConcertBackdrop } from './concertBackdrop.ts';

const BACKGROUND = '#07020f';
const STAR_COUNT = 240;

interface Star {
  x: number;
  y: number;
  size: number;
  /** fase do brilho */
  twinklePhase: number;
}

export class ConcertScene extends Scene {
  readonly name = 'concert';
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private readonly backdrop = new ConcertBackdrop();
  private readonly stars: Star[] = Array.from({ length: STAR_COUNT }, () => ({
    x: Math.random(), y: Math.random(), size: 0.4 + Math.random() * 1.2, twinklePhase: Math.random() * 6,
  }));

  protected build(root: HTMLElement): void {
    const canvas = document.createElement('canvas');
    canvas.className = 'scene-canvas';
    root.append(canvas);
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
  }

  protected layout(frame: SceneFrame): void {
    if (!this.canvas) {
      return;
    }
    this.canvas.width = Math.round(frame.width * frame.pixelRatio);
    this.canvas.height = Math.round(frame.height * frame.pixelRatio);
  }

  protected animate(frame: SceneFrame): void {
    const context = this.context;
    if (!context) {
      return;
    }
    context.setTransform(frame.pixelRatio, 0, 0, frame.pixelRatio, 0, 0);
    this._drawSky(context, frame);
    this.backdrop.drawBack(context, frame);
    this.backdrop.drawCrowd(context, frame);
  }

  private _drawSky(context: CanvasRenderingContext2D, frame: SceneFrame): void {
    const { width, height, horizonY } = frame;
    const sky = context.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, BACKGROUND);
    sky.addColorStop(1, '#2a0b3e');
    context.fillStyle = sky;
    context.fillRect(0, 0, width, horizonY);
    const ground = context.createLinearGradient(0, horizonY, 0, height);
    ground.addColorStop(0, '#1a0626');
    ground.addColorStop(0.25, BACKGROUND);
    context.fillStyle = ground;
    context.fillRect(0, horizonY, width, height - horizonY);

    for (const star of this.stars) {
      const y = star.y * horizonY * 0.95;
      context.globalAlpha = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(frame.time * 2 + star.twinklePhase)) * (1 - y / horizonY);
      context.fillStyle = '#fff';
      context.fillRect(star.x * width, y, star.size, star.size);
    }
    context.globalAlpha = 1;
  }
}
