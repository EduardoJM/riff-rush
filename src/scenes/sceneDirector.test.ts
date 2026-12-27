import { describe, expect, it } from 'vitest';
import { Scene, type SceneFrame } from './scene.ts';
import { SceneDirector } from './sceneDirector.ts';

/** Cena que só registra o que o diretor pediu. */
class FakeScene extends Scene {
  readonly calls: string[] = [];
  updates = 0;
  constructor(readonly name: string, readonly duration?: number) {
    super();
  }
  protected build(): void {}
  protected animate(): void {}
  load(): Promise<void> {
    this.calls.push('load');
    return Promise.resolve();
  }
  prepare(): Promise<void> {
    this.calls.push('prepare');
    return Promise.resolve();
  }
  show(): void { this.calls.push('show'); }
  hide(): void { this.calls.push('hide'); }
  release(): void { this.calls.push('release'); }
  update(): void { this.updates++; }
}

const frame = (deltaSeconds: number, pulse = 0): SceneFrame => ({
  width: 1600, height: 900, pixelRatio: 1, centerX: 800, horizonY: 270,
  time: 0, deltaSeconds, pulse, energyMix: 0, energyRgb: [0, 0, 0],
});

/** Diretor com tarefas ociosas guardadas, para o teste decidir quando rodam. */
function setup(sceneCount = 2, durations: (number | undefined)[] = [], intro?: FakeScene) {
  const scenes = Array.from({ length: sceneCount }, (_, i) => new FakeScene(`scene${i}`, durations[i]));
  const idleTasks: (() => void)[] = [];
  const director = new SceneDirector({} as HTMLElement, scenes, {
    interval: 10, prepareAhead: 3, fade: 1, beatWait: 2, intro,
    whenIdle: (task) => idleTasks.push(task),
  });
  const runIdle = async (): Promise<void> => {
    idleTasks.splice(0).forEach((task) => task());
    await Promise.resolve();
    await Promise.resolve();
  };
  /** avança `seconds` em frames de 0,5 s */
  const advance = (seconds: number, pulse = 0): void => {
    for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.5) {
      director.update(frame(0.5, pulse));
    }
  };
  return { scenes, director, idleTasks, runIdle, advance };
}

/** Começa com a primeira cena na tela. */
async function started(sceneCount = 2, durations: (number | undefined)[] = [], intro?: FakeScene) {
  const context = setup(sceneCount, durations, intro);
  context.director.update(frame(0));
  await Promise.resolve();
  await Promise.resolve();
  return context;
}

describe('SceneDirector', () => {
  it('mostra a primeira cena assim que ela fica pronta', async () => {
    const { scenes } = await started();
    expect(scenes[0].calls).toEqual(['prepare', 'show']);
    expect(scenes[1].calls).toEqual([]);
  });

  it('prepara a próxima cena com antecedência, quando o navegador está ocioso', async () => {
    const { scenes, idleTasks, runIdle, advance } = await started();
    advance(6.5);
    expect(idleTasks).toHaveLength(0);
    advance(0.5); // 7 s = 10 - 3
    expect(idleTasks).toHaveLength(1);
    expect(scenes[1].calls).toEqual([]);
    await runIdle();
    expect(scenes[1].calls).toEqual(['prepare']);
  });

  it('troca na primeira batida depois do intervalo, com esmaecer cruzado', async () => {
    const { scenes, director, runIdle, advance } = await started();
    advance(7);
    await runIdle();
    advance(3); // 10 s, sem batida
    expect(scenes[1].calls).toEqual(['prepare']);
    advance(0.5, 1); // batida
    expect(scenes[0].calls.at(-1)).toBe('hide');
    expect(scenes[1].calls.at(-1)).toBe('show');
    expect(director.current).toBe(scenes[0]);
    advance(1); // fim do esmaecer
    expect(scenes[0].calls.at(-1)).toBe('release');
    expect(director.current).toBe(scenes[1]);
    expect(director.next).toBeNull();
  });

  it('sem batida, troca depois de esperar beatWait', async () => {
    const { scenes, runIdle, advance } = await started();
    advance(7);
    await runIdle();
    advance(4.5);
    expect(scenes[1].calls).toEqual(['prepare']);
    advance(0.5); // 12 s = 10 + 2
    expect(scenes[1].calls.at(-1)).toBe('show');
  });

  it('não troca antes de a próxima cena estar pronta', async () => {
    const { scenes, runIdle, advance } = await started();
    advance(15, 1);
    expect(scenes[1].calls).toEqual([]);
    await runIdle();
    advance(0.5, 1);
    expect(scenes[1].calls).toEqual(['prepare', 'show']);
  });

  it('anima uma cena de cada vez: a que entra durante o esmaecer, depois só ela', async () => {
    const { scenes, runIdle, advance } = await started();
    advance(7);
    await runIdle();
    advance(3);
    scenes[0].updates = 0;
    scenes[1].updates = 0;
    advance(0.5, 1); // começa o esmaecer
    advance(0.5);
    expect(scenes[0].updates).toBe(1); // o frame da batida, antes do esmaecer
    expect(scenes[1].updates).toBe(1);
    advance(0.5);
    scenes[0].updates = 0;
    scenes[1].updates = 0;
    advance(1);
    expect(scenes[0].updates).toBe(0);
    expect(scenes[1].updates).toBe(2);
  });

  it('dá a volta na lista de cenas', async () => {
    const { director, scenes, runIdle, advance } = await started(2);
    for (const expected of [scenes[1], scenes[0]]) {
      advance(7);
      await runIdle();
      advance(5); // passa do intervalo e da espera pela batida
      advance(1);
      expect(director.current).toBe(expected);
    }
  });

  it('com uma cena só, nunca prepara troca', async () => {
    const { idleTasks, advance } = await started(1);
    advance(60, 1);
    expect(idleTasks).toHaveLength(0);
  });

  it('exige pelo menos uma cena', () => {
    expect(() => new SceneDirector({} as HTMLElement, [])).toThrow();
  });

  it('load monta todas as cenas sem mostrar nenhuma', async () => {
    const { scenes, director } = setup(3);
    await director.load();
    expect(scenes.map((scene) => scene.calls)).toEqual([['load'], ['load'], ['load']]);
  });

  it('usa o tempo da cena, quando ela tem um, no lugar do intervalo', async () => {
    const { scenes, idleTasks, runIdle, advance } = await started(2, [4]);
    advance(1.5);
    expect(idleTasks).toHaveLength(0);
    advance(0.5); // 2 s: a antecedência fica em metade do tempo da cena
    expect(idleTasks).toHaveLength(1);
    await runIdle();
    advance(2, 1); // 4 s, na batida
    expect(scenes[1].calls).toEqual(['prepare', 'show']);
  });

  it('sem tempo na cena, usa o intervalo do diretor', async () => {
    const { scenes, runIdle, advance } = await started(2, [undefined, 4]);
    advance(7);
    await runIdle();
    advance(2.5, 1);
    expect(scenes[1].calls).toEqual(['prepare']);
    advance(0.5, 1); // 10 s
    expect(scenes[1].calls).toEqual(['prepare', 'show']);
  });

  describe('abertura', () => {
    /** espera as promessas do `prepare` resolverem */
    const settle = async (): Promise<void> => {
      await Promise.resolve();
      await Promise.resolve();
    };

    it('entra logo, por cima da cena na tela, e volta para a próxima do rodízio quando acaba', async () => {
      const intro = new FakeScene('intro', 4);
      const { scenes, director, idleTasks, runIdle, advance } = await started(3, [], intro);
      advance(2);
      director.playIntro();
      advance(0.5);
      await settle();
      expect(intro.calls).toEqual(['prepare', 'show']);
      expect(scenes[0].calls.at(-1)).toBe('hide');
      advance(1); // fim do esmaecer
      expect(director.current).toBe(intro);
      advance(1);
      // a próxima do rodízio é preparada com antecedência, quando o navegador está ocioso
      expect(idleTasks).toHaveLength(0);
      advance(1); // 2 s = metade do tempo da abertura
      expect(idleTasks).toHaveLength(1);
      await runIdle();
      expect(scenes[1].calls).toEqual(['prepare']);
      advance(1.5);
      expect(scenes[1].calls).toEqual(['prepare']);
      advance(0.5); // 4 s: sai sem esperar batida
      expect(intro.calls.at(-1)).toBe('hide');
      expect(scenes[1].calls.at(-1)).toBe('show');
      advance(1);
      expect(director.current).toBe(scenes[1]);
      expect(intro.calls.at(-1)).toBe('release');
    });

    it('não faz parte do rodízio', async () => {
      const intro = new FakeScene('intro', 4);
      const { scenes, director, runIdle, advance } = await started(2, [], intro);
      for (let round = 0; round < 3; round++) {
        advance(7);
        await runIdle();
        advance(5);
      }
      expect(intro.calls).toEqual([]);
      expect(scenes).toContain(director.current);
    });

    it('pedida no meio de uma troca, entra quando a troca termina', async () => {
      const intro = new FakeScene('intro', 4);
      const { scenes, director, runIdle, advance } = await started(2, [], intro);
      advance(7);
      await runIdle();
      advance(3.5, 1); // começa o esmaecer para a cena 1
      director.playIntro();
      expect(intro.calls).toEqual([]);
      advance(1); // fim do esmaecer
      expect(director.current).toBe(scenes[1]);
      advance(0.5);
      await settle();
      expect(intro.calls).toEqual(['prepare', 'show']);
    });

    it('esconde de novo a cena do rodízio que já estava preparada', async () => {
      const intro = new FakeScene('intro', 4);
      const { scenes, director, runIdle, advance } = await started(2, [], intro);
      advance(7);
      await runIdle();
      expect(scenes[1].calls).toEqual(['prepare']);
      director.playIntro();
      advance(0.5);
      expect(scenes[1].calls).toEqual(['prepare', 'release']);
    });

    it('sem abertura configurada, playIntro não faz nada', async () => {
      const { scenes, director, advance } = await started();
      director.playIntro();
      advance(1);
      expect(scenes[0].calls).toEqual(['prepare', 'show']);
    });

    it('load monta a abertura junto com as cenas', async () => {
      const intro = new FakeScene('intro', 4);
      const { director } = setup(2, [], intro);
      await director.load();
      expect(intro.calls).toEqual(['load']);
    });
  });
});
