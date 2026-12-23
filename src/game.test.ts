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
    setEnergyEffect: vi.fn(),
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

describe('nota longa durante a pausa', () => {
  // nota longa na pista 0, de 1 s a 3 s, e uma nota curta na pista 1 em 1,875 s
  const LONG_NOTE = '384 = N 0 768\n720 = N 1 0';

  /** Acerta a nota longa e pausa no meio dela (em 1,5 s). */
  function pauseInTheMiddle(): ReturnType<typeof startGame> {
    const started = startGame(LONG_NOTE);
    started.clock.songTime = 1;
    started.game.update(0.016);
    started.game.press(0);
    started.clock.songTime = 1.5;
    started.game.update(0.016);
    started.game.pause();
    started.game.resume();
    return started;
  }

  it('continua depois da pausa se o jogador apertar a pista de novo', () => {
    const { game, clock } = pauseInTheMiddle();
    clock.songTime = 1.7;
    game.update(0.016);
    expect(game.notes[0].holding).toBe(true);
    game.press(0);
    clock.songTime = 3;
    game.update(0.016);
    expect(game.notes[0].releaseTime).toBe(3); // completa
  });

  it('apertar de novo não conta como erro, mesmo com outra nota perto', () => {
    const { game, clock, engine } = pauseInTheMiddle();
    clock.songTime = 1.8; // a nota curta de 1,875 s está dentro da janela de acerto
    game.press(0);
    expect(engine.playMiss).not.toHaveBeenCalled();
  });

  it('termina se o jogador não apertar a pista de novo', () => {
    const { game, clock } = pauseInTheMiddle();
    clock.songTime = 2;
    game.update(0.016);
    expect(game.notes[0].holding).toBe(false);
    expect(game.notes[0].releaseTime).toBe(2);
  });
});

describe('nota aberta', () => {
  it('é acertada com qualquer pista', () => {
    for (const lane of [0, 2, 4]) {
      const { game, clock, engine } = startGame('384 = N 7 0');
      clock.songTime = 1;
      game.press(lane);
      expect(game.notes[0].state).toBe(gameModule.NoteState.Hit);
      expect(engine.playMiss).not.toHaveBeenCalled();
    }
  });

  it('nota aberta longa continua enquanto qualquer pista estiver apertada', () => {
    const { game, clock } = startGame('384 = N 7 768');
    clock.songTime = 1;
    game.press(3);
    game.press(1);
    game.release(3); // ainda segura a pista 1
    clock.songTime = 2;
    game.update(0.016);
    expect(game.notes[0].holding).toBe(true);
    game.release(1);
    clock.songTime = 2.1;
    game.update(0.016);
    expect(game.notes[0].holding).toBe(false);
    expect(game.notes[0].releaseTime).toBeCloseTo(2.1);
  });
});

describe('tela de carregamento', () => {
  /** HUD que guarda as chamadas de `loading` e `status`. */
  function recordingHud() {
    const calls = { loading: [] as (number | null)[], status: [] as string[] };
    const hud = new Proxy({}, {
      get: (_target, property) => {
        if (property === 'loading') {
          return (progress: number | null) => calls.loading.push(progress);
        }
        if (property === 'status') {
          return (text: string) => calls.status.push(text);
        }
        return () => undefined;
      },
    });
    return { hud, calls };
  }

  function startWithHud() {
    const chart = parseChart('[Song]\n{\nResolution = 192\n}\n[SyncTrack]\n{\n0 = B 120000\n}\n[ExpertSingle]\n{\n3840 = N 0 0\n}\n');
    const { hud, calls } = recordingHud();
    const game = new gameModule.Game({ stage: doNothing<Stage>(), engine: fakeEngine() as unknown as AudioEngine, hud: hud as never, onFinish: () => undefined });
    game.setup(new ChartSong({ chart }), 'expert');
    const clock = new FakeClock();
    game.start(clock as unknown as VideoClock);
    return { game, clock, calls };
  }

  it('aparece com o progresso enquanto o vídeo carrega, sem o aviso de texto', () => {
    const { game, clock, calls } = startWithHud();
    clock.phase = 'loading';
    clock.waiting = true;
    clock.loadProgress = 0.4;
    game.update(1 / 60);
    expect(calls.loading.at(-1)).toBe(0.4);
    expect(calls.status.at(-1)).toBe('');
  });

  it('some quando a música começa e quando a partida é encerrada', () => {
    const { game, clock, calls } = startWithHud();
    clock.songTime = 0;
    game.update(1 / 60);
    expect(calls.loading.at(-1)).toBeNull();
    clock.phase = 'loading';
    clock.songTime = -3;
    game.update(1 / 60);
    game.stop();
    expect(calls.loading.at(-1)).toBeNull();
  });
});
