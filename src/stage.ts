// Toda a parte visual em Canvas 2D: pista em perspectiva (projeção feita à
// mão), notas, botões, partículas e céu; o palco do show fica em concert.ts.
import { LANE_COLORS } from './config.ts';
import type { Point } from './utils/math/point.ts';
import type { Rect } from './utils/math/rect.ts';
import { hexToRgb, rgba, type Rgb } from './utils/colors.ts';
import { NoteState, type GameNote } from './game.ts';
import type { Beat } from './chart/parseChart.ts';
import { ConcertBackdrop, type ConcertFrame } from './concert.ts';
import { TRACK_SHAKE, TrackShake } from './track/shake.ts';
import { AmplifierCounter } from './track/amplifier.ts';
import { amplifierImpacts, amplifierPose } from './track/amplifierDrop.ts';

/** O que o Stage lê de cada nota para desenhar. */
export type StageNote = Pick<GameNote, 'time' | 'end' | 'duration' | 'lane' | 'open' | 'state' | 'holding' | 'releaseTime' | 'energy'>;

/** Dados de um frame. */
export interface StageView {
  /** tempo da música (s) */
  time: number;
  speed: number;
  notes: StageNote[];
  beats: Beat[];
  multiplier: number;
  energyActive: boolean;
  /** pista entrando por baixo da tela: 0 = escondida, 1 = no lugar (padrão) */
  rise?: number;
  /** combo atual, mostrado no amplificador do pé da pista; sem valor, não há amplificador */
  combo?: number;
}

interface Particle {
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  life: number;
  maxLife: number;
  rgb: Rgb;
  size: number;
}

interface BoltPath {
  points: Point[];
  /** espessura relativa */
  width: number;
}

interface Bolt {
  /** início (céu) e fim (pista) do raio, em px */
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  life: number;
  maxLife: number;
  /** tempo até redesenhar o caminho */
  regenerateIn: number;
  paths: BoltPath[] | null;
}

interface Star {
  x: number;
  y: number;
  size: number;
  /** fase do brilho */
  twinklePhase: number;
}

/** Ponto projetado na tela, com a escala da perspectiva. */
interface Projected {
  x: number;
  y: number;
  scale: number;
}

const LANE_WIDTH = 1.15;   // largura de uma pista em unidades do mundo
const HIGHWAY_LENGTH = 72;     // comprimento da pista
const HIGHWAY_NEAR = 2.5;   // quanto a pista passa da linha de acerto em direção ao jogador (mínimo)
const DESPAWN = 3.5;   // profundidade (negativa) em que notas somem
const CAMERA_DISTANCE = 8;         // distância da "câmera" à linha de acerto
const FOG_NEAR = 28;
const FOG_FAR = 66;
const SHOWCASE_MIN_WIDTH = 1100; // a partir dessa largura (px) a pista fica ao lado do texto da tela inicial (igual ao CSS)
const SHOWCASE_CENTER_X = 0.76;    // centro da pista na tela inicial (fração da largura)
const SHOWCASE_WIDTH = 0.48;     // largura da pista na tela inicial (fração da largura)
const BACKGROUND = '#07020f';
const ENERGY = '#52f3ff';
const OPEN_NOTE = '#b77dff'; // nota aberta: barra que atravessa todas as pistas
const DUST_RGB: Rgb = [190, 178, 210]; // poeira quando o amplificador bate no chão
const MULTIPLIER_COLORS: readonly string[] = ['#b9a8ff', '#b9a8ff', '#ffa31a', '#3dff7a', '#d04dff'];

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const LANE_RGB = LANE_COLORS.map(hexToRgb);
const ENERGY_RGB = hexToRgb(ENERGY);
const OPEN_NOTE_RGB = hexToRgb(OPEN_NOTE);
const MULTIPLIER_RGB = MULTIPLIER_COLORS.map(hexToRgb);

/** Caminho em zigue-zague de (startX,startY) a (endX,endY), preso nas duas pontas. */
function zigzag(startX: number, startY: number, endX: number, endY: number, rough: number): Point[] {
  const deltaX = endX - startX, deltaY = endY - startY, length = Math.hypot(deltaX, deltaY) || 1;
  const normalX = -deltaY / length, normalY = deltaX / length;
  const segments = Math.max(5, Math.round(length / 22));
  const points: Point[] = [{ x: startX, y: startY }];
  let offset = 0;
  for (let i = 1; i < segments; i++) {
    const progress = i / segments;
    offset = offset * 0.6 + (Math.random() - 0.5) * rough * length * 0.12;
    const displacement = offset * Math.sqrt(Math.sin(Math.PI * progress));
    points.push({ x: startX + deltaX * progress + normalX * displacement, y: startY + deltaY * progress + normalY * displacement });
  }
  points.push({ x: endX, y: endY });
  return points;
}

/** Um raio: tronco principal + algumas ramificações mais finas. */
function boltPaths(startX: number, startY: number, endX: number, endY: number): BoltPath[] {
  const main = zigzag(startX, startY, endX, endY, 1);
  const paths: BoltPath[] = [{ points: main, width: 1 }];
  const length = Math.hypot(endX - startX, endY - startY);
  const branches = 2 + (Math.random() * 3 | 0);
  for (let branch = 0; branch < branches; branch++) {
    const i = 1 + ((0.15 + Math.random() * 0.55) * (main.length - 2) | 0);
    const { x: branchX, y: branchY } = main[i];
    const { x: previousX, y: previousY } = main[i - 1];
    const angle = Math.atan2(branchY - previousY, branchX - previousX) + (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6);
    const branchLength = length * (0.12 + Math.random() * 0.22);
    paths.push({ points: zigzag(branchX, branchY, branchX + Math.cos(angle) * branchLength, branchY + Math.sin(angle) * branchLength, 1.3), width: 0.45 });
  }
  return paths;
}

function lowerBound(items: readonly { time: number }[], time: number): number {
  let low = 0, high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (items[middle].time < time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  /** tempo de animação acumulado (s) */
  time: number;
  readonly trackShake = new TrackShake();
  lanes: number;
  pressed: boolean[];
  flash: number[];
  particles: Particle[];
  sparkTimers: number[];
  /** faíscas da nota aberta longa (a mesma conta de sparkTimers, para todas as pistas) */
  private openSparkTimer = 0;
  railRgb: Rgb;
  energyMix: number;
  bolts: Bolt[];
  boltFlash: number;
  videoMode: boolean;
  /** tela inicial: a pista vai para a direita, abrindo espaço para o texto */
  private showcase = false;
  stars: Star[];
  /** rise do frame anterior, para tremer a tela quando a pista chega no lugar */
  private lastRise = 1;
  private readonly concert = new ConcertBackdrop();
  private readonly amplifier = new AmplifierCounter();
  /** segundos desde que a pista chegou no lugar (queda do amplificador); null = sem amplificador */
  private amplifierElapsed: number | null = null;
  /** chamado sempre que o layout muda (resize, modo vídeo) */
  onLayout?: () => void;
  /** chamado quando o amplificador bate no chão, com a força da batida (0 a 1) */
  onAmplifierImpact?: (strength: number) => void;

  // layout, calculado em resize()
  pixelRatio = 1;
  width = 0;
  height = 0;
  /** centro horizontal da tela */
  centerX = 0;
  /** linha de acerto (y) */
  hitLineY = 0;
  /** horizonte (y) */
  horizonY = 0;
  /** pixels por unidade do mundo na linha de acerto */
  unitPixels = 0;
  /**
   * Quanto a pista passa da linha de acerto em direção ao jogador: no mínimo
   * HIGHWAY_NEAR, ou o necessário para ela sair pela parte de baixo da tela.
   */
  near = HIGHWAY_NEAR;
  /** profundidade (negativa) em que as notas somem: depois da ponta da pista */
  despawn = DESPAWN;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D não disponível');
    }
    this.context = context;
    this.time = 0;
    this.lanes = 5;
    this.pressed = [];
    this.flash = [];
    this.particles = [];
    this.sparkTimers = [0, 0, 0, 0, 0];
    this.railRgb = [...MULTIPLIER_RGB[1]];
    this.energyMix = 0;
    this.bolts = [];
    this.boltFlash = 0;
    this.videoMode = false;
    this.stars = Array.from({ length: 240 }, () => ({
      x: Math.random(), y: Math.random(), size: 0.4 + Math.random() * 1.2, twinklePhase: Math.random() * 6,
    }));
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.build(5);
  }

  resize(): void {
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.pixelRatio);
    this.canvas.height = Math.round(this.height * this.pixelRatio);
    const { centerX, unitPixels } = this._target();
    this.centerX = centerX;
    this.hitLineY = this.height * 0.8;   // linha de acerto
    this.horizonY = this.height * 0.3;   // horizonte
    this.unitPixels = unitPixels;
    // em telas em pé o horizonte sobe para dar mais pista visível
    if (this.width < this.height) {
      this.horizonY = this.height * 0.22;
    }
    // com vídeo, o horizonte desce para abrir espaço no céu
    if (this.videoMode) {
      this.horizonY = this.height * (this.width < this.height ? 0.36 : 0.42);
    }
    // a ponta da pista tem que passar da borda de baixo, com folga para o
    // tremor da tela (que desloca tudo em até ~0,13 unitPixels na vertical)
    const bottom = this.height + this.unitPixels * 0.15 + 4;
    const scale = (bottom - this.horizonY) / (this.hitLineY - this.horizonY); // escala da perspectiva necessária
    this.near = Math.max(HIGHWAY_NEAR, CAMERA_DISTANCE * (1 - 1 / scale));
    this.despawn = Math.max(DESPAWN, this.near + 1);
    this.onLayout?.();
  }

  /** Centro e escala (unitPixels) que a pista deve ter na tela atual. */
  private _target(): { centerX: number; unitPixels: number } {
    const aside = this.showcase && this.width >= SHOWCASE_MIN_WIDTH;
    // pixels por unidade na linha de acerto: a pista de 5 pistas cabe na tela
    const fit = Math.min(this.width * (aside ? SHOWCASE_WIDTH : 0.94), this.height * 1.1) / (5 * LANE_WIDTH + 0.3);
    return { centerX: this.width * (aside ? SHOWCASE_CENTER_X : 0.5), unitPixels: Math.min(fit, 140) };
  }

  /** Liga/desliga o modo da tela inicial; a pista desliza até o novo lugar. */
  setShowcase(enabled: boolean): void {
    this.showcase = enabled;
  }

  setVideoMode(enabled: boolean): void {
    if (this.videoMode === enabled) {
      return;
    }
    this.videoMode = enabled;
    this.resize();
  }

  /** Área do vídeo: acima do horizonte, centralizada, 16:9, sem cobrir o HUD. */
  videoRect(): Rect {
    const narrow = this.width < 700;
    const top = narrow ? 118 : 62;
    const bottom = this.horizonY - 10;
    let videoHeight = Math.max(60, bottom - top);
    let videoWidth = videoHeight * 16 / 9;
    const maxWidth = narrow ? this.width - 24 : this.width - 360;
    if (videoWidth > maxWidth) {
      videoWidth = maxWidth; videoHeight = videoWidth * 9 / 16;
    }
    return { x: this.centerX - videoWidth / 2, y: bottom - videoHeight, width: videoWidth, height: videoHeight };
  }

  private _drawVideoGlow(): void {
    const context = this.context;
    const rect = this.videoRect();
    const color = this.energyMix > 0.5 ? ENERGY_RGB : LANE_RGB[1];
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const [padding, alpha] of [[26, 0.06], [14, 0.1], [6, 0.18]]) {
      context.fillStyle = rgba(color, alpha);
      context.fillRect(rect.x - padding, rect.y - padding, rect.width + padding * 2, rect.height + padding * 2);
    }
    context.restore();
  }

  build(lanes: number): void {
    this.lanes = lanes;
    this.pressed = new Array<boolean>(lanes).fill(false);
    this.flash = new Array<number>(lanes).fill(0);
    this.particles = [];
    this.bolts = [];
    this.boltFlash = 0;
  }

  resetNotes(): void {}

  laneX(i: number): number {
    return (i - (this.lanes - 1) / 2) * LANE_WIDTH;
  }

  /** mundo (x lateral, depth profundidade à frente da linha, height altura) -> tela */
  project(x: number, depth: number, height = 0): Projected {
    const scale = CAMERA_DISTANCE / (CAMERA_DISTANCE + depth);
    return { x: this.centerX + x * this.unitPixels * scale, y: this.horizonY + (this.hitLineY - this.horizonY) * scale - height * this.unitPixels * scale, scale };
  }

  fog(depth: number): number {
    return clamp01((FOG_FAR - depth) / (FOG_FAR - FOG_NEAR));
  }

  /** trapézio no chão entre left..right e profundidades nearDepth (perto) .. farDepth (longe) */
  quad(left: number, right: number, nearDepth: number, farDepth: number, height = 0): void {
    const nearLeft = this.project(left, nearDepth, height), nearRight = this.project(right, nearDepth, height);
    const farRight = this.project(right, farDepth, height), farLeft = this.project(left, farDepth, height);
    const context = this.context;
    context.beginPath();
    context.moveTo(nearLeft.x, nearLeft.y);
    context.lineTo(nearRight.x, nearRight.y);
    context.lineTo(farRight.x, farRight.y);
    context.lineTo(farLeft.x, farLeft.y);
    context.closePath();
  }

  setPressed(lane: number, pressed: boolean): void {
    if (lane < this.pressed.length) {
      this.pressed[lane] = pressed;
    }
  }

  // ---------------------------------------------------------------- efeitos

  private _burst(lane: number, rgb: Rgb, count: number, speed: number, life: number, size: number): void {
    const origin = this.project(this.laneX(lane), 0, 0.2);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = (0.4 + Math.random()) * speed * this.unitPixels;
      this.particles.push({
        x: origin.x, y: origin.y,
        velocityX: Math.cos(angle) * velocity * 0.7,
        velocityY: -(1.5 + Math.random() * 2.5) * speed * this.unitPixels,
        life, maxLife: life, rgb, size: size * this.unitPixels * (0.6 + Math.random() * 0.6),
      });
    }
  }

  hitEffect(lane: number, perfect: boolean, energy: boolean): void {
    if (lane >= this.flash.length) {
      return;
    }
    this.flash[lane] = 1;
    this._burst(lane, energy ? ENERGY_RGB : LANE_RGB[lane], perfect ? 26 : 16, perfect ? 1.4 : 1, 0.55, 0.06);
  }

  sustainSpark(lane: number, deltaSeconds: number): void {
    this.sparkTimers[lane] -= deltaSeconds;
    if (this.sparkTimers[lane] > 0) {
      return;
    }
    this.sparkTimers[lane] = 0.07;
    this.flash[lane] = Math.max(this.flash[lane], 0.6);
    this._burst(lane, LANE_RGB[lane], 5, 0.6, 0.35, 0.045);
  }

  /** Acerto da nota aberta: todas as pistas brilham. */
  openHitEffect(perfect: boolean, energy: boolean): void {
    const rgb = energy ? ENERGY_RGB : OPEN_NOTE_RGB;
    for (let lane = 0; lane < this.lanes; lane++) {
      this.flash[lane] = 1;
      this._burst(lane, rgb, perfect ? 10 : 6, perfect ? 1.3 : 1, 0.55, 0.06);
    }
  }

  /** Faíscas enquanto a nota aberta longa é segurada, em todas as pistas. */
  openSustainSpark(deltaSeconds: number): void {
    this.openSparkTimer -= deltaSeconds;
    if (this.openSparkTimer > 0) {
      return;
    }
    this.openSparkTimer = 0.07;
    for (let lane = 0; lane < this.lanes; lane++) {
      this.flash[lane] = Math.max(this.flash[lane], 0.6);
      this._burst(lane, OPEN_NOTE_RGB, 2, 0.6, 0.35, 0.045);
    }
  }

  missEffect(): void {
    this.trackShake.kick(TRACK_SHAKE.miss);
  }

  /** Raios caindo do céu nos trilhos da pista (energia ganha). */
  lightning(): void {
    const half = (this.lanes * LANE_WIDTH + 0.3) / 2;
    const targets = [this.project(-half, 0), this.project(half, 0)];
    if (Math.random() < 0.5) {
      targets.push(this.project((Math.random() - 0.5) * half, 0));
    }
    for (const target of targets) {
      const startX = target.x + (Math.random() - 0.5) * this.width * 0.35;
      const startY = -20 - Math.random() * 40;
      const life = 0.32 + Math.random() * 0.12;
      this.bolts.push({ startX, startY, endX: target.x, endY: target.y, life, maxLife: life, regenerateIn: 0, paths: null });
      this._sparksAt(target.x, target.y, ENERGY_RGB, 22, 1.5, 0.6, 0.06);
    }
    this.boltFlash = 1;
    this.railRgb = [255, 255, 255];
    this.trackShake.kick(TRACK_SHAKE.lightning);
  }

  private _sparksAt(x: number, y: number, rgb: Rgb, count: number, speed: number, life: number, size: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = (0.4 + Math.random()) * speed * this.unitPixels;
      this.particles.push({
        x, y,
        velocityX: Math.cos(angle) * velocity,
        velocityY: -(1 + Math.random() * 2.5) * speed * this.unitPixels,
        life, maxLife: life, rgb, size: size * this.unitPixels * (0.6 + Math.random() * 0.6),
      });
    }
  }

  private _drawLightning(deltaSeconds: number): void {
    const context = this.context;
    if (this.boltFlash > 0) {
      context.fillStyle = rgba(ENERGY_RGB, 0.16 * this.boltFlash * this.boltFlash);
      context.fillRect(-20, -20, this.width + 40, this.height + 40);
      this.boltFlash = Math.max(0, this.boltFlash - deltaSeconds * 5);
    }
    if (!this.bolts.length) {
      return;
    }
    context.save();
    context.globalCompositeOperation = 'lighter';
    context.lineCap = 'round';
    context.lineJoin = 'round';
    let kept = 0;
    for (const bolt of this.bolts) {
      bolt.life -= deltaSeconds;
      if (bolt.life <= 0) {
        continue;
      }
      // redesenha o caminho de tempos em tempos: o raio "tremula"
      bolt.regenerateIn -= deltaSeconds;
      if (bolt.regenerateIn <= 0 || !bolt.paths) {
        bolt.paths = boltPaths(bolt.startX, bolt.startY, bolt.endX, bolt.endY);
        bolt.regenerateIn = 0.05 + Math.random() * 0.04;
      }
      const remaining = bolt.life / bolt.maxLife;
      const alpha = remaining * (0.55 + 0.45 * Math.random());
      const base = Math.max(1.5, this.unitPixels * 0.035);
      for (const { points, width: pathWidth } of bolt.paths) {
        context.beginPath();
        context.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
          context.lineTo(points[i].x, points[i].y);
        }
        const layers: [number, Rgb, number][] = [[6, ENERGY_RGB, 0.1], [2.6, ENERGY_RGB, 0.35], [1, [255, 255, 255], 0.95]];
        for (const [layerWidth, color, layerAlpha] of layers) {
          context.strokeStyle = rgba(color, alpha * layerAlpha);
          context.lineWidth = base * layerWidth * pathWidth;
          context.stroke();
        }
      }
      this.bolts[kept++] = bolt;
    }
    this.bolts.length = kept;
    context.restore();
  }

  energyBurst(): void {
    this.trackShake.kick(TRACK_SHAKE.energy);
    for (let i = 0; i < this.lanes; i++) {
      this._burst(i, ENERGY_RGB, 26, 1.8, 0.8, 0.07);
    }
  }

  // ---------------------------------------------------------------- cenário

  private _drawSky(): void {
    const { context, width, height, horizonY } = this;
    const sky = context.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, BACKGROUND);
    sky.addColorStop(1, '#2a0b3e');
    context.fillStyle = sky;
    context.fillRect(-20, -20, width + 40, horizonY + 20);
    const ground = context.createLinearGradient(0, horizonY, 0, height);
    ground.addColorStop(0, '#1a0626');
    ground.addColorStop(0.25, BACKGROUND);
    context.fillStyle = ground;
    context.fillRect(-20, horizonY, width + 40, height - horizonY + 20);

    for (const star of this.stars) {
      const y = star.y * horizonY * 0.95;
      context.globalAlpha = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(this.time * 2 + star.twinklePhase)) * (1 - y / horizonY);
      context.fillStyle = '#fff';
      context.fillRect(star.x * width, y, star.size, star.size);
    }
    context.globalAlpha = 1;
  }

  private _drawSun(): void {
    const { context, centerX, horizonY } = this;
    const radius = Math.min(this.height * 0.17, this.width * 0.22);
    const centerY = horizonY - radius * 0.25;
    const top = centerY - radius;

    // brilho
    context.save();
    context.globalCompositeOperation = 'lighter';
    const halo = context.createRadialGradient(centerX, centerY, radius * 0.6, centerX, centerY, radius * 2.2);
    const boost = this.energyMix;
    halo.addColorStop(0, `rgba(255,${(60 + 120 * boost) | 0},${(140 + 80 * boost) | 0},0.35)`);
    halo.addColorStop(1, 'rgba(255,40,140,0)');
    context.beginPath();
    context.rect(0, 0, this.width, horizonY);
    context.clip();
    context.fillStyle = halo;
    context.beginPath();
    context.arc(centerX, centerY, radius * 2.2, 0, Math.PI * 2);
    context.fill();
    context.restore();

    // recorte: só acima do horizonte e com as listras na metade de baixo
    context.save();
    context.beginPath();
    const step = 1;
    let bandStart: number | null = null;
    for (let y = top; y <= horizonY + step; y += step) {
      const level = 1 - (y - top) / (2 * radius);
      const phase = level * 16 - this.time * 0.35;
      const gap = y > horizonY || (level < 0.55 && phase - Math.floor(phase) < (0.55 - level) * 1.3);
      if (!gap && bandStart === null) {
        bandStart = y;
      }
      if (gap && bandStart !== null) {
        context.rect(centerX - radius, bandStart, 2 * radius, y - bandStart);
        bandStart = null;
      }
    }
    context.clip();
    const gradient = context.createLinearGradient(0, top, 0, centerY + radius);
    gradient.addColorStop(0.1, boost > 0.5 ? '#bff6ff' : '#ffd95a');
    gradient.addColorStop(0.9, '#ff1f8c');
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  private _drawHighway(view: StageView, distance: number, pulse: number): void {
    const context = this.context;
    const half = (this.lanes * LANE_WIDTH + 0.3) / 2;
    const nearDepth = -this.near, farDepth = HIGHWAY_LENGTH - HIGHWAY_NEAR;

    // superfície
    const nearPoint = this.project(0, nearDepth), farPoint = this.project(0, farDepth);
    const surface = context.createLinearGradient(0, nearPoint.y, 0, farPoint.y);
    surface.addColorStop(0, '#160a28');
    surface.addColorStop(1, '#0b0515');
    this.quad(-half, half, nearDepth, farDepth);
    context.fillStyle = surface;
    context.fill();
    if (this.energyMix > 0.01) {
      context.fillStyle = `rgba(82,243,255,${0.12 * this.energyMix})`;
      context.fill();
    }

    // listras sutis rolando (sensação de movimento)
    context.fillStyle = 'rgba(180,150,255,0.05)';
    const offset = ((distance % 8) + 8) % 8;
    for (let depth = nearDepth + offset; depth < farDepth; depth += 8) {
      this.quad(-half, half, depth, depth + 0.08);
      context.fill();
    }

    // divisórias
    context.strokeStyle = '#3b2a63';
    context.lineWidth = 1;
    for (let i = 1; i < this.lanes; i++) {
      const x = this.laneX(i) - LANE_WIDTH / 2;
      const start = this.project(x, nearDepth), end = this.project(x, farDepth);
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
    }

    // linhas das batidas
    const beats = view.beats || [];
    const ahead = farDepth / view.speed;
    for (let i = lowerBound(beats, view.time - this.near / view.speed); i < beats.length; i++) {
      const beat = beats[i];
      if (beat.time - view.time > ahead) {
        break;
      }
      const depth = (beat.time - view.time) * view.speed;
      const start = this.project(-half + 0.05, depth), end = this.project(half - 0.05, depth);
      context.strokeStyle = beat.strong ? `rgba(159,143,224,${this.fog(depth)})` : `rgba(79,63,127,${this.fog(depth)})`;
      context.lineWidth = Math.max(1, (beat.strong ? 0.08 : 0.05) * this.unitPixels * start.scale);
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
    }

    // trilhos laterais (cor = multiplicador / energia)
    const target = view.energyActive ? ENERGY_RGB : MULTIPLIER_RGB[Math.min(4, view.multiplier || 1)];
    for (let channel = 0; channel < 3; channel++) {
      this.railRgb[channel] += (target[channel] - this.railRgb[channel]) * 0.1;
    }
    // brilho em camadas translúcidas (bem mais barato que shadowBlur)
    for (const side of [-1, 1]) {
      const x = side * half;
      context.fillStyle = rgba(this.railRgb, 0.08 + pulse * 0.08);
      this.quad(x - 0.32, x + 0.32, nearDepth, farDepth);
      context.fill();
      context.fillStyle = rgba(this.railRgb, 0.18 + pulse * 0.1);
      this.quad(x - 0.14, x + 0.14, nearDepth, farDepth);
      context.fill();
      context.fillStyle = rgba(this.railRgb, 1, 0.85 + pulse * 0.4);
      this.quad(x - 0.06, x + 0.06, nearDepth, farDepth);
      context.fill();
    }

    // névoa no fundo da pista
    const fogTop = this.project(0, FOG_FAR).y, fogBottom = this.project(0, FOG_NEAR).y;
    const fogGradient = context.createLinearGradient(0, fogTop - 2, 0, fogBottom);
    fogGradient.addColorStop(0, 'rgba(26,6,38,1)');
    fogGradient.addColorStop(1, 'rgba(26,6,38,0)');
    context.fillStyle = fogGradient;
    this.quad(-half - 0.2, half + 0.2, FOG_NEAR, farDepth + 1);
    context.fill();
  }

  /** Avança a queda do amplificador: começa quando a pista chega no lugar. */
  private _updateAmplifier(view: StageView, deltaSeconds: number): void {
    if (view.combo === undefined || (view.rise ?? 1) < 1) {
      this.amplifierElapsed = null;
      return;
    }
    const previous = this.amplifierElapsed ?? 0;
    this.amplifierElapsed = (this.amplifierElapsed === null) ? 0 : previous + deltaSeconds;
    const impact = amplifierImpacts(previous, this.amplifierElapsed);
    if (impact > 0) {
      this.trackShake.kick(TRACK_SHAKE.amplifier * impact);
      this.onAmplifierImpact?.(impact);
      const place = this._amplifierPlace();
      if (place) {
        const groundY = place.y + place.height;
        for (const side of [-1, 1]) {
          this._sparksAt(this.centerX + side * place.width * 0.42, groundY, DUST_RGB, Math.round(10 * impact), 0.9, 0.55, 0.05);
        }
      }
    }
  }

  /** Lugar do amplificador no chão: entre os botões e a borda de baixo. */
  private _amplifierPlace(): { y: number; width: number; height: number } | null {
    const top = this.hitLineY + 0.38 * this.unitPixels;
    const availableHeight = this.height - 4 - top;
    if (availableHeight < 40) {
      return null;
    }
    const highwayWidth = (this.lanes * LANE_WIDTH + 0.3) * this.unitPixels;
    const width = Math.min(highwayWidth * 0.8, availableHeight * this.amplifier.aspect);
    const height = width / this.amplifier.aspect;
    return { y: top + (availableHeight - height) / 2, width, height };
  }

  /** Amplificador por cima das notas erradas e por baixo das demais, caindo do alto no começo da partida. */
  private _drawAmplifier(combo: number): void {
    const place = this._amplifierPlace();
    if (!place || this.amplifierElapsed === null) {
      return;
    }
    const pose = amplifierPose(this.amplifierElapsed);
    const groundY = place.y + place.height;
    const context = this.context;
    // sombra no chão, que escurece conforme ele chega perto
    const shadow = 1 - pose.fall;
    if (shadow > 0) {
      context.fillStyle = `rgba(0,0,0,${0.45 * shadow})`;
      context.beginPath();
      context.ellipse(this.centerX, groundY - place.height * 0.04, place.width * (0.3 + 0.22 * shadow), place.height * 0.08, 0, 0, Math.PI * 2);
      context.fill();
    }
    // achata pela base: fica mais baixo e mais largo
    const width = place.width * (1 + pose.squash * 0.6);
    const height = place.height * (1 - pose.squash);
    const lift = pose.fall * (groundY + 20) + pose.hop * place.height;
    this.amplifier.draw(context, this.centerX - width / 2, groundY - height - lift, width, height, combo);
  }

  private _drawTargets(pulse: number, deltaSeconds: number): void {
    const context = this.context;
    const half = (this.lanes * LANE_WIDTH + 0.3) / 2;

    // linha de acerto
    context.fillStyle = 'rgba(216,204,255,0.15)';
    this.quad(-half, half, -0.12, 0.12);
    context.fill();
    context.fillStyle = 'rgba(216,204,255,0.85)';
    this.quad(-half, half, -0.035, 0.035);
    context.fill();

    for (let i = 0; i < this.lanes; i++) {
      this.flash[i] = Math.max(0, this.flash[i] - deltaSeconds * 4);
      const flash = this.flash[i];
      const pressed = this.pressed[i];
      const center = this.project(this.laneX(i), 0, pressed ? -0.03 : 0.03);
      const radiusX = 0.43 * this.unitPixels * (1 + pulse * 0.06);
      const radiusY = radiusX * 0.5;
      const rgb = LANE_RGB[i];

      // brilho ao acertar / pressionar
      if (flash > 0 || pressed) {
        context.save();
        context.globalCompositeOperation = 'lighter';
        const glowRadius = 0.9 * this.unitPixels;
        const glow = context.createRadialGradient(center.x, center.y, 0, center.x, center.y, glowRadius);
        glow.addColorStop(0, rgba(rgb, flash * 0.9 + (pressed ? 0.25 : 0)));
        glow.addColorStop(1, rgba(rgb, 0));
        context.fillStyle = glow;
        context.beginPath();
        context.ellipse(center.x, center.y, glowRadius, glowRadius * 0.5, 0, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }

      // disco interno
      context.fillStyle = pressed ? rgba(rgb, 1, 0.9) : '#140e22';
      context.beginPath();
      context.ellipse(center.x, center.y, radiusX * 0.86, radiusY * 0.86, 0, 0, Math.PI * 2);
      context.fill();

      // anel
      context.beginPath();
      context.ellipse(center.x, center.y, radiusX, radiusY, 0, 0, Math.PI * 2);
      context.strokeStyle = rgba(rgb, 0.25);
      context.lineWidth = 0.3 * this.unitPixels;
      context.stroke();
      context.strokeStyle = rgba(rgb, 1, 1.1);
      context.lineWidth = 0.11 * this.unitPixels;
      context.stroke();

      // onda de choque
      if (flash > 0) {
        const ringScale = 1 + (1 - flash) * 1.4;
        context.strokeStyle = rgba(rgb, flash * 0.9, 1.4);
        context.lineWidth = 0.08 * this.unitPixels;
        context.beginPath();
        context.ellipse(center.x, center.y, radiusX * ringScale, radiusY * ringScale, 0, 0, Math.PI * 2);
        context.stroke();
      }
    }
  }

  /**
   * Desenha as notas de uma camada: `missed` são as que o jogador deixou passar
   * (erradas e notas longas soltas antes do fim), que correm por baixo do
   * amplificador; `live` são as demais, por cima dele.
   */
  private _drawNotes(view: StageView, layer: 'missed' | 'live'): void {
    const notes = view.notes || [];
    if (!notes.length) {
      return;
    }
    const { time, speed } = view;
    const ahead = (HIGHWAY_LENGTH - HIGHWAY_NEAR - 4) / speed;
    const visible: StageNote[] = [];
    for (let i = lowerBound(notes, time - 3.5); i < notes.length; i++) {
      const note = notes[i];
      if (note.time - time > ahead) {
        break;
      }
      const sustain = note.duration > 0;
      if (note.state === NoteState.Hit && (!sustain || (!note.holding && note.releaseTime >= note.end - 1e-3))) {
        continue;
      }
      const farDepth = sustain ? (note.end - time) * speed : (note.time - time) * speed;
      if (farDepth < -this.despawn) {
        continue;
      }
      const letThrough = note.state === NoteState.Missed || (note.state === NoteState.Hit && !note.holding);
      if (letThrough !== (layer === 'missed')) {
        continue;
      }
      visible.push(note);
    }

    const context = this.context;
    // de trás para frente, para as notas próximas ficarem por cima
    for (let i = visible.length - 1; i >= 0; i--) {
      const note = visible[i];
      const x = this.laneX(note.lane);
      let rgb = LANE_RGB[note.lane];
      if (note.energy) {
        rgb = ENERGY_RGB;
      } else if (note.open) {
        rgb = OPEN_NOTE_RGB;
      }
      // a nota aberta ocupa a largura de todas as pistas
      const openHalfWidth = (this.lanes * LANE_WIDTH) / 2 - 0.12;
      const missed = note.state === NoteState.Missed;
      const dropped = note.state === NoteState.Hit && !note.holding;

      if (note.duration > 0) {
        let start = note.time;
        if (note.holding) {
          start = time;
        } else if (note.state === NoteState.Hit) {
          start = note.releaseTime;
        }
        const nearDepth = Math.max(-this.despawn, (start - time) * speed);
        const farDepth = Math.min(HIGHWAY_LENGTH - HIGHWAY_NEAR, (note.end - time) * speed);
        if (farDepth > nearDepth) {
          const trailHalfWidth = note.holding ? 0.15 + Math.sin(this.time * 40) * 0.025 : 0.12;
          // rastro da nota aberta: faixa larga e mais transparente
          const left = note.open ? -openHalfWidth : x - trailHalfWidth;
          const right = note.open ? openHalfWidth : x + trailHalfWidth;
          const trailAlpha = note.open ? 0.45 : 1;
          if (missed || dropped) {
            context.fillStyle = 'rgba(42,37,53,0.7)';
          } else if (note.holding) {
            context.fillStyle = rgba(rgb, 0.3);
            if (note.open) {
              this.quad(left - 0.1, right + 0.1, nearDepth, farDepth, 0.02);
            } else {
              this.quad(x - trailHalfWidth * 2.6, x + trailHalfWidth * 2.6, nearDepth, farDepth, 0.02);
            }
            context.fill();
            context.fillStyle = rgba(rgb, trailAlpha, 1.4);
          } else {
            context.fillStyle = rgba(rgb, 0.85 * trailAlpha * this.fog(nearDepth), 0.8);
          }
          this.quad(left, right, nearDepth, farDepth, 0.02);
          context.fill();
        }
      }

      if (note.state === NoteState.Hit) {
        continue;
      }
      const depth = (note.time - time) * speed;
      if (depth < -this.despawn) {
        continue;
      }
      const fogAmount = this.fog(depth);
      if (fogAmount <= 0) {
        continue;
      }
      if (note.open) {
        this._drawOpenNote(depth, fogAmount, rgb, missed, openHalfWidth);
        continue;
      }
      const top = this.project(x, depth, 0.22);
      const scale = top.scale;
      const radiusX = 0.48 * this.unitPixels * scale;
      const radiusY = radiusX * (0.25 + 0.25 * Math.min(1, scale));
      const thickness = 0.11 * this.unitPixels * scale;

      context.save();
      context.globalAlpha = fogAmount;
      // corpo (espessura)
      context.fillStyle = missed ? '#221e2c' : rgba(rgb, 1, 0.45);
      context.beginPath();
      context.ellipse(top.x, top.y + thickness, radiusX, radiusY, 0, 0, Math.PI * 2);
      context.fill();
      context.fillRect(top.x - radiusX, top.y, radiusX * 2, thickness);
      // halo barato (sem shadowBlur, que é caro com muitas notas)
      if (!missed) {
        context.fillStyle = rgba(rgb, 0.22);
        context.beginPath();
        context.ellipse(top.x, top.y + thickness * 0.5, radiusX * 1.35, radiusY * 1.6, 0, 0, Math.PI * 2);
        context.fill();
      }
      // topo
      const gradient = context.createLinearGradient(top.x, top.y - radiusY, top.x, top.y + radiusY);
      if (missed) {
        gradient.addColorStop(0, '#4a4558');
        gradient.addColorStop(1, '#2e2a3a');
      } else if (note.energy) {
        gradient.addColorStop(0, '#ffffff');
        gradient.addColorStop(1, ENERGY);
      } else {
        gradient.addColorStop(0, rgba(rgb, 1, 1.35));
        gradient.addColorStop(1, rgba(rgb, 1, 0.8));
      }
      context.fillStyle = gradient;
      context.beginPath();
      context.ellipse(top.x, top.y, radiusX, radiusY, 0, 0, Math.PI * 2);
      context.fill();
      // miolo branco
      context.fillStyle = missed ? '#6a6578' : 'rgba(255,255,255,0.92)';
      context.beginPath();
      context.ellipse(top.x, top.y - thickness * 0.15, radiusX * 0.44, radiusY * 0.44, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }

  /** Nota aberta: uma barra deitada de um lado a outro da pista, na profundidade `depth`. */
  private _drawOpenNote(depth: number, fog: number, rgb: Rgb, missed: boolean, halfWidth: number): void {
    const context = this.context;
    const thickness = 0.3; // metade da espessura da barra, em profundidade
    const bottom = 0.04;
    const top = 0.26;
    context.save();
    context.globalAlpha = fog;
    // halo
    if (!missed) {
      context.fillStyle = rgba(rgb, 0.3);
      this.quad(-halfWidth - 0.15, halfWidth + 0.15, depth - thickness * 2, depth + thickness * 2, 0.02);
      context.fill();
    }
    // frente da barra (espessura)
    const frontLeftBottom = this.project(-halfWidth, depth - thickness, bottom);
    const frontRightBottom = this.project(halfWidth, depth - thickness, bottom);
    const frontRightTop = this.project(halfWidth, depth - thickness, top);
    const frontLeftTop = this.project(-halfWidth, depth - thickness, top);
    context.fillStyle = missed ? '#221e2c' : rgba(rgb, 1, 0.45);
    context.beginPath();
    context.moveTo(frontLeftBottom.x, frontLeftBottom.y);
    context.lineTo(frontRightBottom.x, frontRightBottom.y);
    context.lineTo(frontRightTop.x, frontRightTop.y);
    context.lineTo(frontLeftTop.x, frontLeftTop.y);
    context.closePath();
    context.fill();
    // topo
    context.fillStyle = missed ? '#3a3548' : rgba(rgb, 1, 1.2);
    this.quad(-halfWidth, halfWidth, depth - thickness, depth + thickness, top);
    context.fill();
    // faixa clara no meio
    context.fillStyle = missed ? '#6a6578' : 'rgba(255,255,255,0.9)';
    this.quad(-halfWidth * 0.9, halfWidth * 0.9, depth - thickness * 0.25, depth + thickness * 0.25, top + 0.005);
    context.fill();
    context.restore();
  }

  private _drawParticles(deltaSeconds: number): void {
    const context = this.context;
    context.save();
    context.globalCompositeOperation = 'lighter';
    const gravity = 14 * this.unitPixels;
    let kept = 0;
    for (const particle of this.particles) {
      particle.life -= deltaSeconds;
      if (particle.life <= 0) {
        continue;
      }
      particle.velocityY += gravity * deltaSeconds;
      particle.x += particle.velocityX * deltaSeconds;
      particle.y += particle.velocityY * deltaSeconds;
      context.fillStyle = rgba(particle.rgb, particle.life / particle.maxLife, 1.5);
      context.fillRect(particle.x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size);
      this.particles[kept++] = particle;
    }
    this.particles.length = kept;
    context.restore();
  }

  // ------------------------------------------------------------------ frame

  /** Desenha um frame. */
  render(deltaSeconds: number, view: StageView): void {
    this.time += deltaSeconds;
    const context = this.context;
    const distance = view.time * view.speed;
    // a pista desliza e muda de tamanho ao entrar/sair da tela inicial
    const target = this._target();
    const ease = Math.min(1, deltaSeconds * 7);
    this.centerX += (target.centerX - this.centerX) * ease;
    this.unitPixels += (target.unitPixels - this.unitPixels) * ease;
    this.energyMix += ((view.energyActive ? 1 : 0) - this.energyMix) * Math.min(1, deltaSeconds * 4);

    // pulso na batida
    let lastBeat = -Infinity;
    const beats = view.beats || [];
    const beatIndex = lowerBound(beats, view.time + 1e-6);
    if (beatIndex > 0) {
      lastBeat = beats[beatIndex - 1].time;
    }
    const pulse = Math.exp(-Math.max(0, view.time - lastBeat) * 7);

    const shakeOffset = this.trackShake.update(deltaSeconds, this.unitPixels);
    context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    context.translate(shakeOffset.x, shakeOffset.y + pulse * 1.5);

    const frame: ConcertFrame = {
      width: this.width, height: this.height, centerX: this.centerX, horizonY: this.horizonY,
      time: this.time, pulse, energyMix: this.energyMix, energyRgb: ENERGY_RGB,
    };
    this._drawSky();
    this.concert.drawBack(context, frame);
    if (this.videoMode) {
      this._drawVideoGlow();
    } else {
      this._drawSun();
    }
    this.concert.drawCrowd(context, frame);
    // pista subindo do pé da tela (início da partida)
    const rise = view.rise ?? 1;
    if (rise >= 1 && this.lastRise < 1) {
      this.trackShake.kick(TRACK_SHAKE.rise);
    }
    this.lastRise = rise;
    // ease-out cúbico: sobe rápido e freia chegando no lugar
    const drop = (1 - rise) ** 3 * (this.height - this.horizonY + 20);
    context.save();
    context.translate(0, drop);
    this._drawHighway(view, distance, pulse);
    this._drawTargets(pulse, deltaSeconds);
    // notas que passaram sem acerto correm por baixo do amplificador; as outras, por cima
    this._drawNotes(view, 'missed');
    this._updateAmplifier(view, deltaSeconds);
    if (view.combo !== undefined) {
      this._drawAmplifier(view.combo);
    }
    this._drawNotes(view, 'live');
    this._drawParticles(deltaSeconds);
    context.restore();
    this._drawLightning(deltaSeconds);
  }
}
