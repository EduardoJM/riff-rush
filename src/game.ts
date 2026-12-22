// Regras do jogo: tempo, julgamento de acertos, combo, multiplicador,
// notas longas e "Energia" (bônus x2 ativado com Espaço).
import {
  DIFFICULTIES, LEAD_IN, HIGHWAY_RISE, NOTE_POINTS, SUSTAIN_PPS, ENERGY_PER_PHRASE, ENERGY_DRAIN,
  type Difficulty, type DifficultyKey,
} from './config.ts';
import { messages } from './i18n/index.ts';
import type { AudioEngine } from './audio/engine.ts';
import type { ChartSong } from './chart/chartSong.ts';
import type { Beat, SongNote } from './chart/parseChart.ts';
import type { VideoClock } from './clock.ts';
import type { Stage, StageView } from './stage.ts';
import { REDUCED_MOTION, applauseShake, type Shake } from './hud/shake.ts';

export enum NoteState {
  Pending = 0,
  Hit = 1,
  Missed = 2,
}

/** Nota durante a partida. */
export interface GameNote extends SongNote {
  /** fim (s); igual a time em notas curtas */
  end: number;
  state: NoteState;
  /** nota longa sendo segurada agora */
  holding: boolean;
  /** quando a nota longa foi solta (s) */
  releaseTime: number;
  /** até onde a nota longa já rendeu pontos (s) */
  lastT: number;
  /** ainda vale energia (a frase não foi quebrada) */
  energy: boolean;
}

/** Frase de energia: acertar todas as notas enche a barra. */
interface PhraseProgress {
  total: number;
  hit: number;
  failed: boolean;
  notes: GameNote[];
}

/** Estilo visual do aviso de julgamento (classe CSS). */
export type JudgeKind = 'perfect' | 'good' | 'miss' | 'energy' | '';

/** O que o jogo mostra na tela por cima da pista. */
export interface GameHud {
  score(v: number): void;
  combo(v: number): void;
  multiplier(value: number, energy: boolean): void;
  energy(v: number, active: boolean, ready: boolean): void;
  energyZap(): void;
  progress(p: number): void;
  countdown(v: number): void;
  shake(x: number, y: number, degrees: number): void;
  status(text: string): void;
  judge(text: string, kind: JudgeKind): void;
}

export interface GameStats {
  perfect: number;
  good: number;
  miss: number;
}

export interface GameResult extends GameStats {
  score: number;
  /** acertos / total (0–1) */
  accuracy: number;
  /** 1–5 */
  stars: number;
  maxCombo: number;
  total: number;
  songId: string;
  diffKey: DifficultyKey;
}

export interface GameOptions {
  stage: Stage;
  engine: AudioEngine;
  hud: GameHud;
  onFinish: (result: GameResult) => void;
}

/**
 * Depois de continuar uma partida pausada, quanto tempo de música (s) as notas
 * longas esperam o jogador apertar a pista de novo antes de contarem como soltas.
 */
const HOLD_GRACE_AFTER_PAUSE = 0.4;

/** acerto mínimo (0–1) para 2, 3, 4 e 5 estrelas */
const STAR_ACCURACY: readonly number[] = [0.55, 0.75, 0.9, 0.97];

export class Game {
  private readonly stage: Stage;
  private readonly engine: AudioEngine;
  private readonly hud: GameHud;
  private readonly onFinish: (result: GameResult) => void;
  running = false;
  paused = false;
  notes: GameNote[] = [];
  beats: Beat[] = [];
  /** tempo da música no último frame (s) */
  t = 0;
  speed = 10;
  clock: VideoClock | null = null;
  lanes = 0;

  // estado da partida, preenchido em setup()
  private song: ChartSong | null = null;
  private diffKey: DifficultyKey = 'expert';
  private diff: Difficulty = DIFFICULTIES.expert;
  /** fim da partida (s) */
  private duration = 0;
  private phrases = new Map<number, PhraseProgress>();
  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private stats: GameStats = { perfect: 0, good: 0, miss: 0 };
  /** barra de energia (0–1) */
  private energy = 0;
  energyActive = false;
  /** primeira nota ainda pendente */
  private ptr = 0;
  private pressed: boolean[] = [];
  /** notas longas sendo seguradas */
  private holding = new Set<GameNote>();
  /** até quando (tempo da música, s) as notas longas esperam a pista ser apertada de novo depois da pausa */
  private holdGraceUntil = -Infinity;
  /** último número da contagem que tocou as baquetas */
  private lastCount = 0;
  private shake: Shake | null = null;

  constructor({ stage, engine, hud, onFinish }: GameOptions) {
    this.stage = stage;
    this.engine = engine;
    this.hud = hud;
    this.onFinish = onFinish;
  }

  setup(song: ChartSong, diffKey: DifficultyKey): void {
    this.stop();
    this.song = song;
    this.diffKey = diffKey;
    this.diff = DIFFICULTIES[diffKey];
    const chart = song.buildChart(diffKey);
    this.lanes = chart.lanes;
    this.notes = chart.notes.map((n): GameNote => ({
      ...n,
      end: n.time + n.duration,
      state: NoteState.Pending,
      holding: false,
      releaseTime: 0,
      lastT: 0,
      energy: n.phrase != null,
    }));
    this.beats = song.beats;
    // a partida acaba 1 s depois do fim da última nota desta dificuldade (inclui notas longas)
    this.duration = chart.end + 1;
    this.speed = this.diff.speed;

    this.phrases = new Map();
    for (const n of this.notes) {
      if (n.phrase == null) {
        continue;
      }
      const p = this.phrases.get(n.phrase) || { total: 0, hit: 0, failed: false, notes: [] };
      p.total++;
      p.notes.push(n);
      this.phrases.set(n.phrase, p);
    }

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.stats = { perfect: 0, good: 0, miss: 0 };
    this.energy = 0;
    this.energyActive = false;
    this.ptr = 0;
    this.pressed = new Array<boolean>(this.lanes).fill(false);
    this.holding = new Set();
    this.holdGraceUntil = -Infinity;
    this.t = -LEAD_IN;
    this.lastCount = 0;

    this.stage.build(this.lanes);
  }

  /** @param clock relógio guiado pelo vídeo */
  start(clock: VideoClock): void {
    this.engine.ensure();
    this.clock = clock;
    this.running = true;
    this.paused = false;
  }

  stop(): void {
    this.clock?.stop();
    this.clock = null;
    this.running = false;
    this.paused = false;
    this.engine.setEnergyFx(false);
    this._stopShake();
  }

  private _stopShake(): void {
    if (this.shake) {
      this.hud.shake(0, 0, 0);
    }
    this.shake = null;
  }

  pause(): void {
    if (!this.running || this.paused) {
      return;
    }
    this.paused = true;
    for (let i = 0; i < this.lanes; i++) {
      this.release(i);
    }
    this.clock?.pause();
    this.engine.setEnergyFx(false);
    this.engine.stopApplause();
    this._stopShake();
  }

  resume(): void {
    if (!this.paused) {
      return;
    }
    this.clock?.resume();
    this.paused = false;
    // a pausa soltou as pistas: as notas longas esperam o jogador apertar de novo
    this.holdGraceUntil = this.t + HOLD_GRACE_AFTER_PAUSE;
  }

  /** tempo da música agora (descontando o ajuste de latência) */
  get time(): number {
    return this.clock?.peek() ?? this.t;
  }

  get baseMult(): number {
    return Math.min(4, 1 + Math.floor(this.combo / 10));
  }

  get multiplier(): number {
    return this.baseMult * (this.energyActive ? 2 : 1);
  }

  // ------------------------------------------------------------ entrada

  press(lane: number): void {
    if (!this.running || this.paused || lane >= this.lanes) {
      return;
    }
    this.pressed[lane] = true;
    this.stage.setPressed(lane, true);
    // logo depois da pausa, apertar a pista de uma nota longa volta a segurar
    // a nota: não é um acerto novo nem um erro
    if (this.time < this.holdGraceUntil) {
      for (const note of this.holding) {
        if (this._isOnLane(note, lane)) {
          return;
        }
      }
    }

    const t = this.time;
    const w = this.diff.window;
    let target: GameNote | null = null;
    let otherPending = false;
    for (let i = this.ptr; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t + w) {
        break;
      }
      if (n.state !== NoteState.Pending || Math.abs(n.time - t) > w) {
        continue;
      }
      if (this._isOnLane(n, lane)) {
        target = n; break;
      }
      otherPending = true;
    }

    if (target) {
      this._hit(target, Math.abs(target.time - t));
    } else if (otherPending) {
      // apertou a pista errada enquanto havia nota para tocar
      this.engine.playMiss();
      this._breakCombo();
      this.hud.judge(messages().game.miss, 'miss');
    }
  }

  /** A pista acerta a nota? A nota aberta ocupa todas. */
  private _isOnLane(note: GameNote, lane: number): boolean {
    return note.open || note.lane === lane;
  }

  release(lane: number): void {
    if (!this.pressed || lane >= this.lanes) {
      return;
    }
    this.pressed[lane] = false;
    this.stage.setPressed(lane, false);
  }

  activateEnergy(): void {
    if (!this.running || this.paused || this.energyActive || this.energy < 0.5) {
      return;
    }
    this.energyActive = true;
    this.stage.energyBurst();
    this.hud.judge(messages().game.energy, 'energy');
    this._applause(1); // plateia vibra junto
  }

  // -------------------------------------------------------- julgamento

  /** Aplausos + tela balançando enquanto eles tocam. */
  private _applause(level: number): void {
    void this.engine.playApplause(level).then((duration) => {
      if (!duration || !this.running) {
        return;
      }
      this.shake = { start: performance.now() / 1000, duration, intensity: 1 + Math.min(level, 4) * 0.25 };
    });
  }

  /** Balanço lento da tela: sobe rápido, acompanha o fade-out dos aplausos. */
  private _updateShake(): void {
    const shake = this.shake;
    if (!shake) {
      return;
    }
    const elapsed = performance.now() / 1000 - shake.start;
    if (elapsed >= shake.duration || REDUCED_MOTION.matches) {
      this._stopShake();
      return;
    }
    const { x, y, degrees } = applauseShake(shake, elapsed);
    this.hud.shake(x, y, degrees);
  }

  private _hit(n: GameNote, err: number): void {
    n.state = NoteState.Hit;
    const perfect = err <= this.diff.perfect;
    this.stats[perfect ? 'perfect' : 'good']++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    // aplausos nos combos de 30, 60, 120, 240… (30 × potência de 2)
    const q = this.combo / 30;
    if (Number.isInteger(q) && (q & (q - 1)) === 0) {
      this._applause(Math.log2(q));
    }
    this.score += NOTE_POINTS * this.multiplier;
    if (n.duration > 0) {
      n.holding = true;
      n.lastT = n.time;
      this.holding.add(n);
    }
    if (n.open) {
      this.stage.openHitEffect(perfect, n.energy);
    } else {
      this.stage.hitEffect(n.lane, perfect, n.energy);
    }
    this.hud.judge(perfect ? messages().game.perfect : messages().game.good, perfect ? 'perfect' : 'good');

    const p = n.phrase != null ? this.phrases.get(n.phrase) : undefined;
    if (p) {
      p.hit++;
      if (p.hit === p.total && !p.failed) {
        this.energy = Math.min(1, this.energy + ENERGY_PER_PHRASE);
        this.hud.judge(messages().game.energyGain, 'energy');
        this.stage.lightning();
        this.engine.playThunder();
        this.hud.energyZap();
      }
    }
  }

  private _miss(n: GameNote): void {
    n.state = NoteState.Missed;
    this.stats.miss++;
    this._breakCombo();
    this.stage.missEffect();
    const p = n.phrase != null ? this.phrases.get(n.phrase) : undefined;
    if (p) {
      if (!p.failed) {
        p.failed = true;
        for (const pn of p.notes) {
          pn.energy = false;
        }
      }
    }
  }

  private _breakCombo(): void {
    this.combo = 0;
  }

  // -------------------------------------------------------------- frame

  update(dt: number): void {
    const c = this.clock;
    if (!c) {
      return;
    }
    const t = (this.t = c.tick());
    const w = this.diff.window;

    // notas que passaram sem serem tocadas
    for (let i = this.ptr; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t - w) {
        break;
      }
      if (n.state === NoteState.Pending) {
        this._miss(n);
      }
    }
    while (this.ptr < this.notes.length && this.notes[this.ptr].state !== NoteState.Pending) {
      this.ptr++;
    }

    // notas longas
    for (const n of this.holding) {
      const now = Math.min(t, n.end);
      // nota aberta longa: vale segurar qualquer pista
      const held = n.open ? this.pressed.some(Boolean) : this.pressed[n.lane];
      if (held) {
        this.score += (now - n.lastT) * SUSTAIN_PPS * this.multiplier;
        n.lastT = now;
        if (n.open) {
          this.stage.openSustainSpark(dt);
        } else {
          this.stage.sustainSpark(n.lane, dt);
        }
      }
      // soltar nos últimos 120 ms conta como nota completa
      if (t >= n.end || (!held && t >= n.end - 0.12)) {
        n.holding = false;
        n.releaseTime = n.end;
        this.holding.delete(n);
      } else if (!held && t < this.holdGraceUntil) {
        // acabou de sair da pausa: espera o jogador apertar a pista de novo,
        // sem dar pontos pelo tempo em que a pista ficou solta
        n.lastT = now;
      } else if (!held) {
        n.holding = false;
        n.releaseTime = t;
        this.holding.delete(n);
      }
    }

    // energia
    if (this.energyActive && !c.waiting) {
      this.energy -= ENERGY_DRAIN * dt;
      if (this.energy <= 0) {
        this.energy = 0;
        this.energyActive = false;
      }
    }

    // distorção leve enquanto a energia está ligada (some se o vídeo travar)
    this.engine.setEnergyFx(this.energyActive && !c.waiting);

    this._updateShake();

    // HUD
    const h = this.hud;
    h.score(Math.floor(this.score));
    h.combo(this.combo);
    h.multiplier(this.multiplier, this.energyActive);
    h.energy(this.energy, this.energyActive, this.energy >= 0.5 && !this.energyActive);
    h.progress(Math.max(0, t) / this.duration);
    const count = t < 0 && !c.waiting ? Math.ceil(-t) : 0;
    // baquetas a cada número novo da contagem (não repete ao pausar/carregar)
    if (count && count !== this.lastCount) {
      this.engine.playSticks();
      // primeiro número da contagem: a pista sobe
      if (this.lastCount === 0) {
        this.engine.playRise(HIGHWAY_RISE);
      }
    }
    if (count) {
      this.lastCount = count;
    }
    h.countdown(count);
    // trechos longos sem notas: avisa, para não parecer que o jogo travou
    h.status(this._statusText(c, t));

    if (t > this.duration || c.ended) {
      this._finish();
    }
  }

  /** Aviso no meio da tela: carregamento, espera ou trecho longo sem notas. */
  private _statusText(c: VideoClock, t: number): string {
    // antes da contagem começar, qualquer espera ainda é "carregando o vídeo"
    const beforeCountdown = t <= -LEAD_IN + 0.01;
    if (c.phase === 'loading' || (c.waiting && beforeCountdown && !c.blocked)) {
      return `${messages().game.loadingVideo}${c.loadProgress > 0 ? ' ' + Math.round(c.loadProgress * 100) + '%' : ''}`;
    }
    if (c.blocked) {
      return messages().game.clickVideo;
    }
    if (c.waiting) {
      return messages().game.buffering;
    }
    const next = this.notes[this.ptr];
    const gap = next ? next.time - t : 0;
    return gap > 8 && !this.holding.size ? messages().game.nextNote(Math.ceil(gap)) : '';
  }

  private _finish(): void {
    this.running = false;
    this.engine.setEnergyFx(false);
    this._stopShake();
    this.clock?.stop();
    const total = this.notes.length;
    const hits = this.stats.perfect + this.stats.good;
    const acc = total ? hits / total : 0;
    // uma estrela garantida, mais uma a cada marca alcançada
    const stars = 1 + STAR_ACCURACY.filter((min) => acc >= min).length;
    this.onFinish({
      score: Math.floor(this.score),
      accuracy: acc,
      stars,
      maxCombo: this.maxCombo,
      total,
      ...this.stats,
      songId: this.song?.id ?? '',
      diffKey: this.diffKey,
    });
  }

  /** dados que o Stage precisa para desenhar o frame */
  view(): StageView {
    return {
      t: this.t,
      speed: this.speed,
      notes: this.notes,
      beats: this.beats,
      multiplier: this.baseMult,
      energyActive: this.energyActive,
      // a contagem começa em -LEAD_IN: até lá a pista fica escondida
      rise: Math.min(1, Math.max(0, (this.t + LEAD_IN) / HIGHWAY_RISE)),
    };
  }
}
