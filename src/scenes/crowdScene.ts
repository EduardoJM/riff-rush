// Plateia de costas, com as mãos para cima, de frente para o palco iluminado
// (vídeo em loop). Um brilho por cima das luzes do palco pulsa na batida e
// muda de cor com a energia.
import { mixRgb, rgba, type Rgb } from '../utils/colors.ts';
import crowdVideo from './publico_costas_loop.mp4';
import type { SceneFrame } from './scene.ts';
import { VideoScene } from './videoScene.ts';

/** cor normal do brilho do palco (a das luzes do vídeo) */
const GLOW_RGB: Rgb = [255, 150, 70];

export class CrowdScene extends VideoScene {
  readonly name = 'crowd';
  private glow: HTMLElement | null = null;
  /** energia (arredondada) com que o brilho foi pintado, para não repintar à toa */
  private paintedEnergy = -1;

  constructor() {
    // no vídeo (1920x1080), o topo da plateia fica por volta de y = 520
    super(crowdVideo, { horizon: 520, ground: '#0d0504' });
  }

  protected async build(root: HTMLElement): Promise<void> {
    await super.build(root);
    const glow = document.createElement('div');
    glow.className = 'scene-crowd-glow';
    root.append(glow);
    this.glow = glow;
  }

  protected layout(frame: SceneFrame): void {
    super.layout(frame);
    if (this.glow) {
      // o brilho cobre o palco: do topo da tela até um pouco abaixo do horizonte
      this.glow.style.height = `${Math.round(frame.horizonY * 1.15)}px`;
    }
  }

  protected animate(frame: SceneFrame): void {
    if (!this.glow) {
      return;
    }
    // só a opacidade a cada frame: o navegador faz na composição
    this.glow.style.opacity = (0.15 + 0.45 * frame.pulse + 0.2 * frame.energyMix).toFixed(2);
    const energy = Math.round(frame.energyMix * 20) / 20;
    if (energy !== this.paintedEnergy) {
      this.paintedEnergy = energy;
      const color = mixRgb(GLOW_RGB, frame.energyRgb, energy);
      this.glow.style.background = `radial-gradient(ellipse 60% 70% at 50% 25%, ${rgba(color, 0.85)}, ${rgba(color, 0)} 75%)`;
    }
  }
}
