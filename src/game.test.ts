import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from './audio/engine.ts';
import { ChartSong } from './chart/chartSong.ts';
import { parseChart } from './chart/parseChart.ts';
import type { VideoClock } from './clock.ts';
import type * as GameModule from './game.ts';
import type { Stage } from './stage.ts';

// game.ts importa hud/shake.ts, que consulta window.matchMedia ao ser carregado
let gameModule: typeof GameModule;
beforeAll(async () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  gameModule = await import('./game.ts');
});

/** Relógio controlado pelo teste: o tempo só anda com `advance`. */
class FakeClock {
  songTime = -3;
  phase = 'playing';
  waiting = false;
  blocked = false;
  ended = false;
  loadProgress = 1;
  paused = false;
  tick(): number { return this.songTime; }
  peek(): number { return this.songTime; }
  pause(): void { this.paused = true; }
  resume(): void { this.paused = false; }
  stop(): void { this.phase = 'stopped'; }
}

/** Objeto em que todo método chamado existe e não faz nada (pista e HUD falsos). */
const doNothing = <T>(): T => new Proxy({}, { get: () => () => undefined }) as T;

/** Áudio falso; os métodos ficam acessíveis para o teste conferir as chamadas. */
function fakeEngine() {
  return {
    ensure: vi.fn(),
    playSticks: vi.fn(),
    playRise: vi.fn(),
    playApplause: vi.fn(() => Promise.resolve(0)),
    stopApplause: vi.fn(),
    playThunder: vi.fn(),
    setEnergyFx: vi.fn(),
    playMiss: vi.fn(),
  };
}

/** Uma partida de Expert com as notas do .chart (192 ticks por semínima, 120 BPM: tick 384 = 1 s). */
function startGame(noteLines: string): { game: GameModule.Game; clock: FakeClock; engine: ReturnType<typeof fakeEngine> } {
  const chart = parseChart(`[Song]\n{\nResolution = 192\n}\n[SyncTrack]\n{\n0 = B 120000\n}\n[ExpertSingle]\n{\n${noteLines}\n}\n`);
  const engine = fakeEngine();
  const game = new gameModule.Game({ stage: doNothing<Stage>(), engine: engine as unknown as AudioEngine, hud: doNothing(), onFinish: () => undefined });
  game.setup(new ChartSong({ chart }), 'expert');
  const clock = new FakeClock();
  game.start(clock as unknown as VideoClock);
  return { game, clock, engine };
}

describe('Game.pause', () => {
  it('para os aplausos', () => {
    const { game, engine } = startGame('384 = N 0 0');
    game.pause();
    expect(engine.stopApplause).toHaveBeenCalled();
  });
});
