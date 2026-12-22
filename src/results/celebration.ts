// Fim da música: aplausos, tela chacoalhando e raios.
import type { AudioEngine } from '../audio/engine.ts';
import { $ } from '../dom.ts';
import { REDUCED_MOTION, applyShake, celebrationShake } from '../hud/shake.ts';
import type { Point } from '../utils/math/point.ts';

export class Celebration {
  private readonly engine: AudioEngine;
  private current: { stop(): void } | null = null; // comemoração em andamento

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /**
   * Comemoração quando o celular abre no fim da música: aplausos, tela
   * chacoalhando e raios. Mais estrelas = mais forte.
   */
  start(stars: number): void {
    this.stop();
    const power = 0.6 + stars * 0.1; // 0,7 … 1,1
    void this.engine.playApplause(4);
    if (REDUCED_MOTION.matches) {
      return;
    }

    const timers: number[] = [];
    let animationFrame = 0;
    const shakingElements = [$('scene'), $('menu')];
    const startTime = performance.now() / 1000;
    const DELAY = 0.35, DURATION = 2.2; // começa quando o celular chega

    const shakeFrame = (): void => {
      const elapsed = performance.now() / 1000 - startTime - DELAY;
      if (elapsed >= DURATION) {
        clear();
        return;
      }
      if (elapsed >= 0) {
        const { x, y, degrees } = celebrationShake(elapsed, DURATION, power);
        applyShake(shakingElements, x, y, degrees);
      }
      animationFrame = requestAnimationFrame(shakeFrame);
    };
    const clear = (): void => {
      cancelAnimationFrame(animationFrame);
      applyShake(shakingElements, 0, 0, 0);
    };
    animationFrame = requestAnimationFrame(shakeFrame);

    // raios: o primeiro junto com a chegada do celular, depois alguns soltos
    const strikes = 3 + Math.round(stars * 0.8);
    for (let i = 0; i < strikes; i++) {
      const strikeAt = i === 0 ? DELAY : DELAY + 0.15 + Math.random() * (DURATION + 0.3);
      // 1 raio, às vezes 2 juntos
      timers.push(window.setTimeout(() => lightning(i === 0 ? 2 : 1 + Number(Math.random() < 0.35)), strikeAt * 1000));
    }

    this.current = {
      stop() {
        timers.forEach(clearTimeout);
        clear();
        $('storm').replaceChildren();
      },
    };
  }

  stop(): void {
    this.current?.stop();
    this.current = null;
    this.engine.stopApplause();
  }
}

/** Caminho em zigue-zague de um raio (coordenadas de 0 a 100 na tela). */
function boltPath(x: number, y: number, length: number, spread: number): Point[] {
  const points: Point[] = [{ x, y }];
  const steps = 9 + Math.floor(Math.random() * 5);
  for (let i = 1; i <= steps; i++) {
    x += (Math.random() - 0.5) * spread;
    y += length / steps;
    points.push({ x, y });
  }
  return points;
}
/** Pontos no formato do atributo `points` do SVG. */
const pointsAttribute = (points: Point[]): string => points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** Um raio (ou mais, ao mesmo tempo) com clarão na tela. */
function lightning(count = 1): void {
  const storm = $('storm');
  const wide = innerWidth > 700;
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.classList.add('bolt');
  svg.style.setProperty('--c', Math.random() < 0.5 ? 'var(--cyan)' : 'var(--pink)');
  for (let bolt = 0; bolt < count; bolt++) {
    // em tela larga, nas laterais (fora do celular); em tela estreita, em qualquer lugar
    const right = bolt % 2 === 1 || Math.random() >= 0.5;
    const sideX = (right ? 70 : 5) + Math.random() * 25;
    const x = wide ? sideX : 10 + Math.random() * 80;
    const main = boltPath(x, -2, 55 + Math.random() * 35, 9);
    const lines = [main];
    // galhos saindo do raio principal
    for (let branch = 0; branch < 2; branch++) {
      const { x: branchX, y: branchY } = main[2 + Math.floor(Math.random() * (main.length - 4))];
      lines.push(boltPath(branchX, branchY, 12 + Math.random() * 18, 7));
    }
    lines.forEach((points, i) => {
      for (const layer of ['glow', 'core']) {
        const polyline = document.createElementNS(svgNamespace, 'polyline');
        polyline.setAttribute('points', pointsAttribute(points));
        polyline.setAttribute('class', layer + (i ? ' branch' : ''));
        svg.append(polyline);
      }
    });
  }
  const flash = document.createElement('div');
  flash.className = 'flash';
  storm.append(flash, svg);
  setTimeout(() => { svg.remove(); flash.remove(); }, 700);
}
