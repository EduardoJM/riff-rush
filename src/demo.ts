// Demonstração da tela inicial: a pista toca sozinha, em ciclos, seguindo as
// mesmas regras da partida (multiplicador a cada 10 notas, energia por frase).
import { ENERGY_DRAIN, ENERGY_PER_PHRASE } from './config.ts';
import { NoteState } from './game.ts';
import type { Stage, StageNote } from './stage.ts';

/** Estado mostrado ao lado da pista. */
export interface DemoState {
  notes: StageNote[];
  /** multiplicador do combo (1–4), sem a energia */
  mult: number;
  /** barra de energia (0–1) */
  energy: number;
  energyActive: boolean;
}

export const DEMO_LANES = 5;
const STEP = 0.25;     // duração de um passo do riff (s)
const BAR = 16 * STEP; // duração do riff (s)
const AHEAD = 12;      // quanto gerar à frente (s): mais do que a pista mostra
const PRESS = 0.12;    // quanto tempo o botão fica apertado numa nota curta (s)

/** [passo, pista, duração em passos (notas longas)] */
const RIFF: readonly (readonly [number, number, number?])[] = [
  [0, 0], [1, 1], [2, 2], [4, 1], [5, 3], [6, 4], [8, 0], [9, 2], [10, 3], [11, 2], [12, 1, 3],
];
/** Um ciclo: riffs que valem energia; no último trecho ela é ativada e se esgota. */
const CYCLE = 6;
const ENERGY_BARS: readonly number[] = [1, 3];
const ACTIVATE_BAR = 4;

export class Demo {
  private readonly stage: Stage;
  private nextBar = 0;
  private firstBar = 0;
  /** último riff em que a pista entrou */
  private bar = -1;
  private combo = 0;
  private releases: { lane: number; at: number }[] = [];
  readonly state: DemoState = { notes: [], mult: 1, energy: 0, energyActive: false };

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Recomeça o ciclo a partir do tempo `t`. */
  start(t: number): void {
    this.firstBar = this.nextBar = Math.floor(t / BAR) + 1;
    this.bar = -1;
    this.releases = [];
    this.state.notes = [];
    this._resetScore();
  }

  private _resetScore(): void {
    this.combo = 0;
    this.state.mult = 1;
    this.state.energy = 0;
    this.state.energyActive = false;
  }

  private _cycleBar(bar: number): number {
    return (bar - this.firstBar) % CYCLE;
  }

  update(t: number, dt: number): void {
    const s = this.state;
    while (this.nextBar * BAR < t + AHEAD) {
      const energy = ENERGY_BARS.includes(this._cycleBar(this.nextBar));
      for (const [step, lane, steps = 0] of RIFF) {
        const time = this.nextBar * BAR + step * STEP;
        const dur = steps * STEP;
        s.notes.push({
          time, dur, end: time + dur, lane, open: false, energy, state: NoteState.Pending, holding: false, releaseTime: 0,
        });
      }
      this.nextBar++;
    }

    const bar = Math.floor(t / BAR);
    if (bar !== this.bar && bar >= this.firstBar) {
      this.bar = bar;
      const c = this._cycleBar(bar);
      if (c === 0) {
        this._resetScore();
      } else if (c === ACTIVATE_BAR) {
        s.energyActive = true;
      }
      // a frase brilhante terminou no riff anterior
      if (ENERGY_BARS.includes(c - 1)) {
        s.energy = Math.min(1, s.energy + ENERGY_PER_PHRASE);
      }
    }
    if (s.energyActive) {
      s.energy = Math.max(0, s.energy - ENERGY_DRAIN * dt);
      s.energyActive = s.energy > 0;
    }

    this.releases = this.releases.filter(({ lane, at }) => {
      if (at > t) {
        return true;
      }
      this.stage.setPressed(lane, false);
      return false;
    });

    for (const n of s.notes) {
      if (n.time > t) {
        break;
      }
      if (n.state === NoteState.Pending) {
        n.state = NoteState.Hit;
        n.holding = n.dur > 0;
        n.releaseTime = n.time;
        this.combo++;
        s.mult = Math.min(4, 1 + Math.floor(this.combo / 10));
        this.stage.setPressed(n.lane, true);
        this.stage.hitEffect(n.lane, true, s.energyActive);
        this.releases.push({ lane: n.lane, at: Math.max(n.end, n.time + PRESS) });
      }
      if (n.holding) {
        if (t >= n.end) {
          n.holding = false;
          n.releaseTime = n.end;
        } else {
          this.stage.sustainSpark(n.lane, dt);
        }
      }
    }
    while (s.notes.length && s.notes[0].end < t - 1) {
      s.notes.shift();
    }
  }
}
