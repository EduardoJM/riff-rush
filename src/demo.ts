// Demonstração da tela inicial: a pista toca sozinha, em ciclos, seguindo as
// mesmas regras da partida (multiplicador a cada 10 notas, energia por frase).
import { ENERGY_DRAIN, ENERGY_PER_PHRASE } from './config.ts';
import { NoteState } from './game.ts';
import type { Stage, StageNote } from './stage.ts';

/** Estado mostrado ao lado da pista. */
export interface DemoState {
  notes: StageNote[];
  /** multiplicador do combo (1–4), sem a energia */
  multiplier: number;
  /** barra de energia (0–1) */
  energy: number;
  energyActive: boolean;
}

export const DEMO_LANES = 5;
const STEP = 0.25;     // duração de um passo do riff (s)
const RIFF_DURATION = 16 * STEP; // duração do riff (s)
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
  private currentBar = -1;
  private combo = 0;
  private releases: { lane: number; releaseAt: number }[] = [];
  readonly state: DemoState = { notes: [], multiplier: 1, energy: 0, energyActive: false };

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Recomeça o ciclo a partir do tempo `time`. */
  start(time: number): void {
    this.firstBar = this.nextBar = Math.floor(time / RIFF_DURATION) + 1;
    this.currentBar = -1;
    this.releases = [];
    this.state.notes = [];
    this._resetScore();
  }

  private _resetScore(): void {
    this.combo = 0;
    this.state.multiplier = 1;
    this.state.energy = 0;
    this.state.energyActive = false;
  }

  private _cycleBar(bar: number): number {
    return (bar - this.firstBar) % CYCLE;
  }

  update(time: number, deltaSeconds: number): void {
    const state = this.state;
    while (this.nextBar * RIFF_DURATION < time + AHEAD) {
      const energy = ENERGY_BARS.includes(this._cycleBar(this.nextBar));
      for (const [step, lane, steps = 0] of RIFF) {
        const noteTime = this.nextBar * RIFF_DURATION + step * STEP;
        const duration = steps * STEP;
        state.notes.push({
          time: noteTime, duration, end: noteTime + duration, lane, open: false, energy, state: NoteState.Pending, holding: false, releaseTime: 0,
        });
      }
      this.nextBar++;
    }

    const bar = Math.floor(time / RIFF_DURATION);
    if (bar !== this.currentBar && bar >= this.firstBar) {
      this.currentBar = bar;
      const cycleBar = this._cycleBar(bar);
      if (cycleBar === 0) {
        this._resetScore();
      } else if (cycleBar === ACTIVATE_BAR) {
        state.energyActive = true;
      }
      // a frase brilhante terminou no riff anterior
      if (ENERGY_BARS.includes(cycleBar - 1)) {
        state.energy = Math.min(1, state.energy + ENERGY_PER_PHRASE);
      }
    }
    if (state.energyActive) {
      state.energy = Math.max(0, state.energy - ENERGY_DRAIN * deltaSeconds);
      state.energyActive = state.energy > 0;
    }

    this.releases = this.releases.filter(({ lane, releaseAt }) => {
      if (releaseAt > time) {
        return true;
      }
      this.stage.setPressed(lane, false);
      return false;
    });

    for (const note of state.notes) {
      if (note.time > time) {
        break;
      }
      if (note.state === NoteState.Pending) {
        note.state = NoteState.Hit;
        note.holding = note.duration > 0;
        note.releaseTime = note.time;
        this.combo++;
        state.multiplier = Math.min(4, 1 + Math.floor(this.combo / 10));
        this.stage.setPressed(note.lane, true);
        this.stage.hitEffect(note.lane, true, state.energyActive);
        this.releases.push({ lane: note.lane, releaseAt: Math.max(note.end, note.time + PRESS) });
      }
      if (note.holding) {
        if (time >= note.end) {
          note.holding = false;
          note.releaseTime = note.end;
        } else {
          this.stage.sustainSpark(note.lane, deltaSeconds);
        }
      }
    }
    while (state.notes.length && state.notes[0].end < time - 1) {
      state.notes.shift();
    }
  }
}
