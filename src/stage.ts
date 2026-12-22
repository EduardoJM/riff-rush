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
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  rgb: Rgb;
  size: number;
}

interface BoltPath {
  pts: Point[];
  /** espessura relativa */
  w: number;
}

interface Bolt {
  /** início (céu) e fim (pista) do raio, em px */
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  life: number;
  max: number;
  /** tempo até redesenhar o caminho */
  regen: number;
  paths: BoltPath[] | null;
}

interface Star {
  x: number;
  y: number;
  r: number;
  /** fase do brilho */
  tw: number;
}

/** Ponto projetado na tela, com a escala da perspectiva. */
interface Projected {
  x: number;
  y: number;
  s: number;
}

const LANE_W = 1.15;   // largura de uma pista em unidades do mundo
const HW_LEN = 72;     // comprimento da pista
const HW_NEAR = 2.5;   // quanto a pista passa da linha de acerto em direção ao jogador (mínimo)
const DESPAWN = 3.5;   // profundidade (negativa) em que notas somem
const CAM = 8;         // distância da "câmera" à linha de acerto
const FOG_NEAR = 28;
const FOG_FAR = 66;
const SHOWCASE_MIN_W = 1100; // a partir dessa largura (px) a pista fica ao lado do texto da tela inicial (igual ao CSS)
const SHOWCASE_CX = 0.76;    // centro da pista na tela inicial (fração da largura)
const SHOWCASE_W = 0.48;     // largura da pista na tela inicial (fração da largura)
const BG = '#07020f';
const ENERGY = '#52f3ff';
const OPEN_NOTE = '#b77dff'; // nota aberta: barra que atravessa todas as pistas
const MULT_CSS: readonly string[] = ['#b9a8ff', '#b9a8ff', '#ffa31a', '#3dff7a', '#d04dff'];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const LANE_RGB = LANE_COLORS.map(hexToRgb);
const ENERGY_RGB = hexToRgb(ENERGY);
const OPEN_NOTE_RGB = hexToRgb(OPEN_NOTE);
const MULT_RGB = MULT_CSS.map(hexToRgb);

/** Caminho em zigue-zague de (x0,y0) a (x1,y1), preso nas duas pontas. */
function zigzag(x0: number, y0: number, x1: number, y1: number, rough: number): Point[] {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const n = Math.max(5, Math.round(len / 22));
  const pts: Point[] = [{ x: x0, y: y0 }];
  let off = 0;
  for (let i = 1; i < n; i++) {
    const k = i / n;
    off = off * 0.6 + (Math.random() - 0.5) * rough * len * 0.12;
    const o = off * Math.sqrt(Math.sin(Math.PI * k));
    pts.push({ x: x0 + dx * k + nx * o, y: y0 + dy * k + ny * o });
  }
  pts.push({ x: x1, y: y1 });
  return pts;
}

/** Um raio: tronco principal + algumas ramificações mais finas. */
function boltPaths(x0: number, y0: number, x1: number, y1: number): BoltPath[] {
  const main = zigzag(x0, y0, x1, y1, 1);
  const paths: BoltPath[] = [{ pts: main, w: 1 }];
  const len = Math.hypot(x1 - x0, y1 - y0);
  const branches = 2 + (Math.random() * 3 | 0);
  for (let b = 0; b < branches; b++) {
    const i = 1 + ((0.15 + Math.random() * 0.55) * (main.length - 2) | 0);
    const { x: bx, y: by } = main[i];
    const { x: px, y: py } = main[i - 1];
    const ang = Math.atan2(by - py, bx - px) + (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6);
    const bl = len * (0.12 + Math.random() * 0.22);
    paths.push({ pts: zigzag(bx, by, bx + Math.cos(ang) * bl, by + Math.sin(ang) * bl, 1.3), w: 0.45 });
  }
  return paths;
}

function lowerBound(arr: readonly { time: number }[], t: number): number {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].time < t) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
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
  /** chamado sempre que o layout muda (resize, modo vídeo) */
  onLayout?: () => void;

  // layout, calculado em resize()
  dpr = 1;
  W = 0;
  H = 0;
  /** centro horizontal da tela */
  cx = 0;
  /** linha de acerto (y) */
  sy = 0;
  /** horizonte (y) */
  hy = 0;
  /** pixels por unidade do mundo na linha de acerto */
  P = 0;
  /**
   * Quanto a pista passa da linha de acerto em direção ao jogador: no mínimo
   * HW_NEAR, ou o necessário para ela sair pela parte de baixo da tela.
   */
  near = HW_NEAR;
  /** profundidade (negativa) em que as notas somem: depois da ponta da pista */
  despawn = DESPAWN;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D não disponível');
    }
    this.ctx = ctx;
    this.time = 0;
    this.lanes = 5;
    this.pressed = [];
    this.flash = [];
    this.particles = [];
    this.sparkTimers = [0, 0, 0, 0, 0];
    this.railRgb = [...MULT_RGB[1]];
    this.energyMix = 0;
    this.bolts = [];
    this.boltFlash = 0;
    this.videoMode = false;
    this.stars = Array.from({ length: 240 }, () => ({
      x: Math.random(), y: Math.random(), r: 0.4 + Math.random() * 1.2, tw: Math.random() * 6,
    }));
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.build(5);
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    const { cx, P } = this._target();
    this.cx = cx;
    this.sy = this.H * 0.8;   // linha de acerto
    this.hy = this.H * 0.3;   // horizonte
    this.P = P;
    // em telas em pé o horizonte sobe para dar mais pista visível
    if (this.W < this.H) {
      this.hy = this.H * 0.22;
    }
    // com vídeo, o horizonte desce para abrir espaço no céu
    if (this.videoMode) {
      this.hy = this.H * (this.W < this.H ? 0.36 : 0.42);
    }
    // a ponta da pista tem que passar da borda de baixo, com folga para o
    // tremor da tela (que desloca tudo em até ~0,13 P na vertical)
    const bottom = this.H + this.P * 0.15 + 4;
    const scale = (bottom - this.hy) / (this.sy - this.hy); // escala da perspectiva necessária
    this.near = Math.max(HW_NEAR, CAM * (1 - 1 / scale));
    this.despawn = Math.max(DESPAWN, this.near + 1);
    this.onLayout?.();
  }

  /** Centro e escala (P) que a pista deve ter na tela atual. */
  private _target(): { cx: number; P: number } {
    const aside = this.showcase && this.W >= SHOWCASE_MIN_W;
    // pixels por unidade na linha de acerto: a pista de 5 pistas cabe na tela
    const fit = Math.min(this.W * (aside ? SHOWCASE_W : 0.94), this.H * 1.1) / (5 * LANE_W + 0.3);
    return { cx: this.W * (aside ? SHOWCASE_CX : 0.5), P: Math.min(fit, 140) };
  }

  /** Liga/desliga o modo da tela inicial; a pista desliza até o novo lugar. */
  setShowcase(on: boolean): void {
    this.showcase = on;
  }

  setVideoMode(on: boolean): void {
    if (this.videoMode === on) {
      return;
    }
    this.videoMode = on;
    this.resize();
  }

  /** Área do vídeo: acima do horizonte, centralizada, 16:9, sem cobrir o HUD. */
  videoRect(): Rect {
    const narrow = this.W < 700;
    const top = narrow ? 118 : 62;
    const bottom = this.hy - 10;
    let h = Math.max(60, bottom - top);
    let w = h * 16 / 9;
    const maxW = narrow ? this.W - 24 : this.W - 360;
    if (w > maxW) {
      w = maxW; h = w * 9 / 16;
    }
    return { x: this.cx - w / 2, y: bottom - h, width: w, height: h };
  }

  private _drawVideoGlow(): void {
    const g = this.ctx;
    const r = this.videoRect();
    const e = this.energyMix;
    const col = e > 0.5 ? ENERGY_RGB : LANE_RGB[1];
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const [pad, a] of [[26, 0.06], [14, 0.1], [6, 0.18]]) {
      g.fillStyle = rgba(col, a);
      g.fillRect(r.x - pad, r.y - pad, r.width + pad * 2, r.height + pad * 2);
    }
    g.restore();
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
    return (i - (this.lanes - 1) / 2) * LANE_W;
  }

  /** mundo (x lateral, d profundidade à frente da linha, h altura) -> tela */
  proj(x: number, d: number, h = 0): Projected {
    const s = CAM / (CAM + d);
    return { x: this.cx + x * this.P * s, y: this.hy + (this.sy - this.hy) * s - h * this.P * s, s };
  }

  fog(d: number): number {
    return clamp01((FOG_FAR - d) / (FOG_FAR - FOG_NEAR));
  }

  /** trapézio no chão entre x0..x1 e profundidades d0 (perto) .. d1 (longe) */
  quad(x0: number, x1: number, d0: number, d1: number, h = 0): void {
    const a = this.proj(x0, d0, h), b = this.proj(x1, d0, h);
    const c = this.proj(x1, d1, h), e = this.proj(x0, d1, h);
    const g = this.ctx;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.lineTo(c.x, c.y);
    g.lineTo(e.x, e.y);
    g.closePath();
  }

  setPressed(lane: number, on: boolean): void {
    if (lane < this.pressed.length) {
      this.pressed[lane] = on;
    }
  }

  // ---------------------------------------------------------------- efeitos

  private _burst(lane: number, rgb: Rgb, count: number, speed: number, life: number, size: number): void {
    const p = this.proj(this.laneX(lane), 0, 0.2);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.4 + Math.random()) * speed * this.P;
      this.particles.push({
        x: p.x, y: p.y,
        vx: Math.cos(a) * s * 0.7,
        vy: -(1.5 + Math.random() * 2.5) * speed * this.P,
        life, max: life, rgb, size: size * this.P * (0.6 + Math.random() * 0.6),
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

  sustainSpark(lane: number, dt: number): void {
    this.sparkTimers[lane] -= dt;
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
    const half = (this.lanes * LANE_W + 0.3) / 2;
    const targets = [this.proj(-half, 0), this.proj(half, 0)];
    if (Math.random() < 0.5) {
      targets.push(this.proj((Math.random() - 0.5) * half, 0));
    }
    for (const p of targets) {
      const sx = p.x + (Math.random() - 0.5) * this.W * 0.35;
      const sy = -20 - Math.random() * 40;
      const life = 0.32 + Math.random() * 0.12;
      this.bolts.push({ sx, sy, ex: p.x, ey: p.y, life, max: life, regen: 0, paths: null });
      this._sparksAt(p.x, p.y, ENERGY_RGB, 22, 1.5, 0.6, 0.06);
    }
    this.boltFlash = 1;
    this.railRgb = [255, 255, 255];
    this.trackShake.kick(TRACK_SHAKE.lightning);
  }

  private _sparksAt(x: number, y: number, rgb: Rgb, count: number, speed: number, life: number, size: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.4 + Math.random()) * speed * this.P;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: -(1 + Math.random() * 2.5) * speed * this.P,
        life, max: life, rgb, size: size * this.P * (0.6 + Math.random() * 0.6),
      });
    }
  }

  private _drawLightning(dt: number): void {
    const g = this.ctx;
    if (this.boltFlash > 0) {
      g.fillStyle = rgba(ENERGY_RGB, 0.16 * this.boltFlash * this.boltFlash);
      g.fillRect(-20, -20, this.W + 40, this.H + 40);
      this.boltFlash = Math.max(0, this.boltFlash - dt * 5);
    }
    if (!this.bolts.length) {
      return;
    }
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    let w = 0;
    for (const b of this.bolts) {
      b.life -= dt;
      if (b.life <= 0) {
        continue;
      }
      // redesenha o caminho de tempos em tempos: o raio "tremula"
      b.regen -= dt;
      if (b.regen <= 0 || !b.paths) {
        b.paths = boltPaths(b.sx, b.sy, b.ex, b.ey);
        b.regen = 0.05 + Math.random() * 0.04;
      }
      const k = b.life / b.max;
      const a = k * (0.55 + 0.45 * Math.random());
      const base = Math.max(1.5, this.P * 0.035);
      for (const { pts, w: pw } of b.paths) {
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          g.lineTo(pts[i].x, pts[i].y);
        }
        const layers: [number, Rgb, number][] = [[6, ENERGY_RGB, 0.1], [2.6, ENERGY_RGB, 0.35], [1, [255, 255, 255], 0.95]];
        for (const [lw, col, al] of layers) {
          g.strokeStyle = rgba(col, a * al);
          g.lineWidth = base * lw * pw;
          g.stroke();
        }
      }
      this.bolts[w++] = b;
    }
    this.bolts.length = w;
    g.restore();
  }

  energyBurst(): void {
    this.trackShake.kick(TRACK_SHAKE.energy);
    for (let i = 0; i < this.lanes; i++) {
      this._burst(i, ENERGY_RGB, 26, 1.8, 0.8, 0.07);
    }
  }

  // ---------------------------------------------------------------- cenário

  private _drawSky(): void {
    const { ctx: g, W, H, hy } = this;
    const sky = g.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, BG);
    sky.addColorStop(1, '#2a0b3e');
    g.fillStyle = sky;
    g.fillRect(-20, -20, W + 40, hy + 20);
    const ground = g.createLinearGradient(0, hy, 0, H);
    ground.addColorStop(0, '#1a0626');
    ground.addColorStop(0.25, BG);
    g.fillStyle = ground;
    g.fillRect(-20, hy, W + 40, H - hy + 20);

    for (const s of this.stars) {
      const y = s.y * hy * 0.95;
      g.globalAlpha = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(this.time * 2 + s.tw)) * (1 - y / hy);
      g.fillStyle = '#fff';
      g.fillRect(s.x * W, y, s.r, s.r);
    }
    g.globalAlpha = 1;
  }

  private _drawSun(): void {
    const { ctx: g, cx, hy } = this;
    const R = Math.min(this.H * 0.17, this.W * 0.22);
    const cy = hy - R * 0.25;
    const top = cy - R;

    // brilho
    g.save();
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 2.2);
    const boost = this.energyMix;
    halo.addColorStop(0, `rgba(255,${(60 + 120 * boost) | 0},${(140 + 80 * boost) | 0},0.35)`);
    halo.addColorStop(1, 'rgba(255,40,140,0)');
    g.beginPath();
    g.rect(0, 0, this.W, hy);
    g.clip();
    g.fillStyle = halo;
    g.beginPath();
    g.arc(cx, cy, R * 2.2, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // recorte: só acima do horizonte e com as listras na metade de baixo
    g.save();
    g.beginPath();
    const step = 1;
    let bandStart: number | null = null;
    for (let y = top; y <= hy + step; y += step) {
      const v = 1 - (y - top) / (2 * R);
      const ph = v * 16 - this.time * 0.35;
      const gap = y > hy || (v < 0.55 && ph - Math.floor(ph) < (0.55 - v) * 1.3);
      if (!gap && bandStart === null) {
        bandStart = y;
      }
      if (gap && bandStart !== null) {
        g.rect(cx - R, bandStart, 2 * R, y - bandStart);
        bandStart = null;
      }
    }
    g.clip();
    const grad = g.createLinearGradient(0, top, 0, cy + R);
    grad.addColorStop(0.1, boost > 0.5 ? '#bff6ff' : '#ffd95a');
    grad.addColorStop(0.9, '#ff1f8c');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  private _drawHighway(v: StageView, dist: number, pulse: number): void {
    const g = this.ctx;
    const half = (this.lanes * LANE_W + 0.3) / 2;
    const dNear = -this.near, dFar = HW_LEN - HW_NEAR;

    // superfície
    const a = this.proj(0, dNear), b = this.proj(0, dFar);
    const surf = g.createLinearGradient(0, a.y, 0, b.y);
    surf.addColorStop(0, '#160a28');
    surf.addColorStop(1, '#0b0515');
    this.quad(-half, half, dNear, dFar);
    g.fillStyle = surf;
    g.fill();
    if (this.energyMix > 0.01) {
      g.fillStyle = `rgba(82,243,255,${0.12 * this.energyMix})`;
      g.fill();
    }

    // listras sutis rolando (sensação de movimento)
    g.fillStyle = 'rgba(180,150,255,0.05)';
    const off = ((dist % 8) + 8) % 8;
    for (let d = dNear + off; d < dFar; d += 8) {
      this.quad(-half, half, d, d + 0.08);
      g.fill();
    }

    // divisórias
    g.strokeStyle = '#3b2a63';
    g.lineWidth = 1;
    for (let i = 1; i < this.lanes; i++) {
      const x = this.laneX(i) - LANE_W / 2;
      const p0 = this.proj(x, dNear), p1 = this.proj(x, dFar);
      g.beginPath();
      g.moveTo(p0.x, p0.y);
      g.lineTo(p1.x, p1.y);
      g.stroke();
    }

    // linhas das batidas
    const beats = v.beats || [];
    const ahead = dFar / v.speed;
    for (let i = lowerBound(beats, v.time - this.near / v.speed); i < beats.length; i++) {
      const bt = beats[i];
      if (bt.time - v.time > ahead) {
        break;
      }
      const d = (bt.time - v.time) * v.speed;
      const p0 = this.proj(-half + 0.05, d), p1 = this.proj(half - 0.05, d);
      g.strokeStyle = bt.strong ? `rgba(159,143,224,${this.fog(d)})` : `rgba(79,63,127,${this.fog(d)})`;
      g.lineWidth = Math.max(1, (bt.strong ? 0.08 : 0.05) * this.P * p0.s);
      g.beginPath();
      g.moveTo(p0.x, p0.y);
      g.lineTo(p1.x, p1.y);
      g.stroke();
    }

    // trilhos laterais (cor = multiplicador / energia)
    const target = v.energyActive ? ENERGY_RGB : MULT_RGB[Math.min(4, v.multiplier || 1)];
    for (let k = 0; k < 3; k++) {
      this.railRgb[k] += (target[k] - this.railRgb[k]) * 0.1;
    }
    // brilho em camadas translúcidas (bem mais barato que shadowBlur)
    for (const s of [-1, 1]) {
      const x = s * half;
      g.fillStyle = rgba(this.railRgb, 0.08 + pulse * 0.08);
      this.quad(x - 0.32, x + 0.32, dNear, dFar);
      g.fill();
      g.fillStyle = rgba(this.railRgb, 0.18 + pulse * 0.1);
      this.quad(x - 0.14, x + 0.14, dNear, dFar);
      g.fill();
      g.fillStyle = rgba(this.railRgb, 1, 0.85 + pulse * 0.4);
      this.quad(x - 0.06, x + 0.06, dNear, dFar);
      g.fill();
    }

    // névoa no fundo da pista
    const fogTop = this.proj(0, FOG_FAR).y, fogBottom = this.proj(0, FOG_NEAR).y;
    const fg = g.createLinearGradient(0, fogTop - 2, 0, fogBottom);
    fg.addColorStop(0, 'rgba(26,6,38,1)');
    fg.addColorStop(1, 'rgba(26,6,38,0)');
    g.fillStyle = fg;
    this.quad(-half - 0.2, half + 0.2, FOG_NEAR, dFar + 1);
    g.fill();
  }

  private _drawTargets(pulse: number, dt: number): void {
    const g = this.ctx;
    const half = (this.lanes * LANE_W + 0.3) / 2;

    // linha de acerto
    g.fillStyle = 'rgba(216,204,255,0.15)';
    this.quad(-half, half, -0.12, 0.12);
    g.fill();
    g.fillStyle = 'rgba(216,204,255,0.85)';
    this.quad(-half, half, -0.035, 0.035);
    g.fill();

    for (let i = 0; i < this.lanes; i++) {
      this.flash[i] = Math.max(0, this.flash[i] - dt * 4);
      const f = this.flash[i];
      const pressed = this.pressed[i];
      const c = this.proj(this.laneX(i), 0, pressed ? -0.03 : 0.03);
      const rx = 0.43 * this.P * (1 + pulse * 0.06);
      const ry = rx * 0.5;
      const rgb = LANE_RGB[i];

      // brilho ao acertar / pressionar
      if (f > 0 || pressed) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        const r = 0.9 * this.P;
        const glow = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
        glow.addColorStop(0, rgba(rgb, f * 0.9 + (pressed ? 0.25 : 0)));
        glow.addColorStop(1, rgba(rgb, 0));
        g.fillStyle = glow;
        g.beginPath();
        g.ellipse(c.x, c.y, r, r * 0.5, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }

      // disco interno
      g.fillStyle = pressed ? rgba(rgb, 1, 0.9) : '#140e22';
      g.beginPath();
      g.ellipse(c.x, c.y, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2);
      g.fill();

      // anel
      g.beginPath();
      g.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
      g.strokeStyle = rgba(rgb, 0.25);
      g.lineWidth = 0.3 * this.P;
      g.stroke();
      g.strokeStyle = rgba(rgb, 1, 1.1);
      g.lineWidth = 0.11 * this.P;
      g.stroke();

      // onda de choque
      if (f > 0) {
        const s = 1 + (1 - f) * 1.4;
        g.strokeStyle = rgba(rgb, f * 0.9, 1.4);
        g.lineWidth = 0.08 * this.P;
        g.beginPath();
        g.ellipse(c.x, c.y, rx * s, ry * s, 0, 0, Math.PI * 2);
        g.stroke();
      }
    }
  }

  private _drawNotes(v: StageView): void {
    const notes = v.notes || [];
    if (!notes.length) {
      return;
    }
    const { time: t, speed } = v;
    const ahead = (HW_LEN - HW_NEAR - 4) / speed;
    const visible: StageNote[] = [];
    for (let i = lowerBound(notes, t - 3.5); i < notes.length; i++) {
      const n = notes[i];
      if (n.time - t > ahead) {
        break;
      }
      const sustain = n.duration > 0;
      if (n.state === NoteState.Hit && (!sustain || (!n.holding && n.releaseTime >= n.end - 1e-3))) {
        continue;
      }
      const farD = sustain ? (n.end - t) * speed : (n.time - t) * speed;
      if (farD < -this.despawn) {
        continue;
      }
      visible.push(n);
    }

    const g = this.ctx;
    // de trás para frente, para as notas próximas ficarem por cima
    for (let k = visible.length - 1; k >= 0; k--) {
      const n = visible[k];
      const x = this.laneX(n.lane);
      let rgb = LANE_RGB[n.lane];
      if (n.energy) {
        rgb = ENERGY_RGB;
      } else if (n.open) {
        rgb = OPEN_NOTE_RGB;
      }
      // a nota aberta ocupa a largura de todas as pistas
      const openHalfWidth = (this.lanes * LANE_W) / 2 - 0.12;
      const missed = n.state === NoteState.Missed;
      const dropped = n.state === NoteState.Hit && !n.holding;

      if (n.duration > 0) {
        let start = n.time;
        if (n.holding) {
          start = t;
        } else if (n.state === NoteState.Hit) {
          start = n.releaseTime;
        }
        const d0 = Math.max(-this.despawn, (start - t) * speed);
        const d1 = Math.min(HW_LEN - HW_NEAR, (n.end - t) * speed);
        if (d1 > d0) {
          const w = n.holding ? 0.15 + Math.sin(this.time * 40) * 0.025 : 0.12;
          // rastro da nota aberta: faixa larga e mais transparente
          const left = n.open ? -openHalfWidth : x - w;
          const right = n.open ? openHalfWidth : x + w;
          const trailAlpha = n.open ? 0.45 : 1;
          if (missed || dropped) {
            g.fillStyle = 'rgba(42,37,53,0.7)';
          } else if (n.holding) {
            g.fillStyle = rgba(rgb, 0.3);
            if (n.open) {
              this.quad(left - 0.1, right + 0.1, d0, d1, 0.02);
            } else {
              this.quad(x - w * 2.6, x + w * 2.6, d0, d1, 0.02);
            }
            g.fill();
            g.fillStyle = rgba(rgb, trailAlpha, 1.4);
          } else {
            g.fillStyle = rgba(rgb, 0.85 * trailAlpha * this.fog(d0), 0.8);
          }
          this.quad(left, right, d0, d1, 0.02);
          g.fill();
        }
      }

      if (n.state === NoteState.Hit) {
        continue;
      }
      const d = (n.time - t) * speed;
      if (d < -this.despawn) {
        continue;
      }
      const f = this.fog(d);
      if (f <= 0) {
        continue;
      }
      if (n.open) {
        this._drawOpenNote(d, f, rgb, missed, openHalfWidth);
        continue;
      }
      const top = this.proj(x, d, 0.22);
      const s = top.s;
      const rx = 0.48 * this.P * s;
      const ry = rx * (0.25 + 0.25 * Math.min(1, s));
      const th = 0.11 * this.P * s;

      g.save();
      g.globalAlpha = f;
      // corpo (espessura)
      g.fillStyle = missed ? '#221e2c' : rgba(rgb, 1, 0.45);
      g.beginPath();
      g.ellipse(top.x, top.y + th, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(top.x - rx, top.y, rx * 2, th);
      // halo barato (sem shadowBlur, que é caro com muitas notas)
      if (!missed) {
        g.fillStyle = rgba(rgb, 0.22);
        g.beginPath();
        g.ellipse(top.x, top.y + th * 0.5, rx * 1.35, ry * 1.6, 0, 0, Math.PI * 2);
        g.fill();
      }
      // topo
      const grd = g.createLinearGradient(top.x, top.y - ry, top.x, top.y + ry);
      if (missed) {
        grd.addColorStop(0, '#4a4558');
        grd.addColorStop(1, '#2e2a3a');
      } else if (n.energy) {
        grd.addColorStop(0, '#ffffff');
        grd.addColorStop(1, ENERGY);
      } else {
        grd.addColorStop(0, rgba(rgb, 1, 1.35));
        grd.addColorStop(1, rgba(rgb, 1, 0.8));
      }
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(top.x, top.y, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      // miolo branco
      g.fillStyle = missed ? '#6a6578' : 'rgba(255,255,255,0.92)';
      g.beginPath();
      g.ellipse(top.x, top.y - th * 0.15, rx * 0.44, ry * 0.44, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  /** Nota aberta: uma barra deitada de um lado a outro da pista, na profundidade `depth`. */
  private _drawOpenNote(depth: number, fog: number, rgb: Rgb, missed: boolean, halfWidth: number): void {
    const g = this.ctx;
    const thickness = 0.3; // metade da espessura da barra, em profundidade
    const bottom = 0.04;
    const top = 0.26;
    g.save();
    g.globalAlpha = fog;
    // halo
    if (!missed) {
      g.fillStyle = rgba(rgb, 0.3);
      this.quad(-halfWidth - 0.15, halfWidth + 0.15, depth - thickness * 2, depth + thickness * 2, 0.02);
      g.fill();
    }
    // frente da barra (espessura)
    const frontLeftBottom = this.proj(-halfWidth, depth - thickness, bottom);
    const frontRightBottom = this.proj(halfWidth, depth - thickness, bottom);
    const frontRightTop = this.proj(halfWidth, depth - thickness, top);
    const frontLeftTop = this.proj(-halfWidth, depth - thickness, top);
    g.fillStyle = missed ? '#221e2c' : rgba(rgb, 1, 0.45);
    g.beginPath();
    g.moveTo(frontLeftBottom.x, frontLeftBottom.y);
    g.lineTo(frontRightBottom.x, frontRightBottom.y);
    g.lineTo(frontRightTop.x, frontRightTop.y);
    g.lineTo(frontLeftTop.x, frontLeftTop.y);
    g.closePath();
    g.fill();
    // topo
    g.fillStyle = missed ? '#3a3548' : rgba(rgb, 1, 1.2);
    this.quad(-halfWidth, halfWidth, depth - thickness, depth + thickness, top);
    g.fill();
    // faixa clara no meio
    g.fillStyle = missed ? '#6a6578' : 'rgba(255,255,255,0.9)';
    this.quad(-halfWidth * 0.9, halfWidth * 0.9, depth - thickness * 0.25, depth + thickness * 0.25, top + 0.005);
    g.fill();
    g.restore();
  }

  private _drawParticles(dt: number): void {
    const g = this.ctx;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const grav = 14 * this.P;
    let w = 0;
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) {
        continue;
      }
      p.vy += grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.fillStyle = rgba(p.rgb, p.life / p.max, 1.5);
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      this.particles[w++] = p;
    }
    this.particles.length = w;
    g.restore();
  }

  // ------------------------------------------------------------------ frame

  /** Desenha um frame. */
  render(dt: number, v: StageView): void {
    this.time += dt;
    const g = this.ctx;
    const dist = v.time * v.speed;
    // a pista desliza e muda de tamanho ao entrar/sair da tela inicial
    const target = this._target();
    const ease = Math.min(1, dt * 7);
    this.cx += (target.cx - this.cx) * ease;
    this.P += (target.P - this.P) * ease;
    this.energyMix += ((v.energyActive ? 1 : 0) - this.energyMix) * Math.min(1, dt * 4);

    // pulso na batida
    let lastBeat = -Infinity;
    const beats = v.beats || [];
    const bi = lowerBound(beats, v.time + 1e-6);
    if (bi > 0) {
      lastBeat = beats[bi - 1].time;
    }
    const pulse = Math.exp(-Math.max(0, v.time - lastBeat) * 7);

    const shakeOffset = this.trackShake.update(dt, this.P);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.translate(shakeOffset.x, shakeOffset.y + pulse * 1.5);

    const frame: ConcertFrame = {
      width: this.W, height: this.H, centerX: this.cx, horizonY: this.hy,
      time: this.time, pulse, energyMix: this.energyMix, energyRgb: ENERGY_RGB,
    };
    this._drawSky();
    this.concert.drawBack(g, frame);
    if (this.videoMode) {
      this._drawVideoGlow();
    } else {
      this._drawSun();
    }
    this.concert.drawCrowd(g, frame);
    // pista subindo do pé da tela (início da partida)
    const rise = v.rise ?? 1;
    if (rise >= 1 && this.lastRise < 1) {
      this.trackShake.kick(TRACK_SHAKE.rise);
    }
    this.lastRise = rise;
    // ease-out cúbico: sobe rápido e freia chegando no lugar
    const drop = (1 - rise) ** 3 * (this.H - this.hy + 20);
    g.save();
    g.translate(0, drop);
    this._drawHighway(v, dist, pulse);
    this._drawTargets(pulse, dt);
    this._drawNotes(v);
    this._drawParticles(dt);
    g.restore();
    this._drawLightning(dt);
  }
}
