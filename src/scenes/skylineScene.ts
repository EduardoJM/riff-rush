// Cidade à noite: estrelas, lua, holofotes e janelas acendendo (animações do
// próprio SVG). O brilho do horizonte pulsa na batida e muda de cor com a
// energia; os fachos dos holofotes ficam mais fortes na batida.
import { mixRgb, rgba, type Rgb } from '../utils/colors.ts';
import type { SceneFrame } from './scene.ts';
import skylineSvg from './skyline.svg?raw';
import { SvgScene } from './svgScene.ts';

/** cor normal do brilho do horizonte (a do desenho) */
const GLOW_RGB: Rgb = [255, 47, 154];

export class SkylineScene extends SvgScene {
  readonly name = 'skyline';
  private glow: SVGElement | null = null;
  private beams: SVGElement | null = null;
  private glowStops: SVGElement[] = [];
  /** energia (arredondada) com que as cores foram pintadas, para não repintar à toa */
  private paintedEnergy = -1;

  constructor() {
    super(skylineSvg, 'scene-skyline');
  }

  protected build(root: HTMLElement): void {
    super.build(root);
    this.glow = this.part('brilho');
    this.beams = this.part('fachos');
    this.glowStops = [this.part('brilho-centro'), this.part('brilho-borda')].filter((stop) => stop !== null);
  }

  protected animate(frame: SceneFrame): void {
    // só atributos de poucos elementos: não recalcula o estilo do desenho todo
    this.glow?.setAttribute('opacity', (0.4 + 0.55 * frame.pulse).toFixed(2));
    this.beams?.setAttribute('opacity', (0.6 + 0.4 * frame.pulse).toFixed(2));
    const energy = Math.round(frame.energyMix * 20) / 20;
    if (energy !== this.paintedEnergy) {
      this.paintedEnergy = energy;
      const color = rgba(mixRgb(GLOW_RGB, frame.energyRgb, energy), 1);
      for (const stop of this.glowStops) {
        stop.setAttribute('stop-color', color);
      }
    }
  }
}
