// Alterna as cenas do fundo de tempos em tempos, com um esmaecer cruzado.
//
// Para a troca não travar a tela, o trabalho pesado sai do momento da troca:
// - alguns segundos antes, a próxima cena é preparada quando o navegador está
//   ocioso (monta o conteúdo na primeira vez, ajusta ao tamanho da tela e liga
//   as animações), ainda transparente;
// - na troca, só a opacidade das camadas muda, o que o navegador faz na
//   composição, sem redesenhar a página;
// - só uma cena anima de cada vez: a preparada espera parada, e a que sai
//   congela enquanto a outra esmaece por cima.
//
// Além do rodízio, pode haver uma cena de abertura, que só entra quando pedida
// (`playIntro`, no começo de cada música), fica o tempo dela e devolve a tela à
// próxima cena do rodízio.
import type { Scene, SceneFrame } from './scene.ts';

export interface SceneDirectorOptions {
  /** quanto tempo (s) cada cena fica na tela, se a cena não tiver `duration` própria */
  interval?: number;
  /** quanto tempo (s) antes da troca a próxima cena é preparada (no máximo metade do tempo da cena) */
  prepareAhead?: number;
  /** duração (s) do esmaecer cruzado (igual à transição do CSS) */
  fade?: number;
  /** quanto tempo (s) a troca pode esperar uma batida da música */
  beatWait?: number;
  /** cena de abertura, fora do rodízio: só entra com `playIntro` */
  intro?: Scene;
  /** roda uma tarefa quando o navegador estiver ocioso (trocável nos testes) */
  whenIdle?: (task: () => void) => void;
}

type Phase = 'starting' | 'first' | 'showing' | 'preparing' | 'ready' | 'fading';

/** pulso a partir do qual o frame conta como "na batida" */
const ON_BEAT = 0.85;

/** Roda a tarefa quando o navegador estiver ocioso; sem requestIdleCallback, logo depois. */
function defaultWhenIdle(task: () => void): void {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => task(), { timeout: 1000 });
  } else {
    setTimeout(task, 0);
  }
}

export class SceneDirector {
  private readonly scenes: Scene[];
  private readonly intro: Scene | null;
  private readonly interval: number;
  private readonly prepareAhead: number;
  private readonly fade: number;
  private readonly beatWait: number;
  private readonly whenIdle: (task: () => void) => void;
  private currentScene: Scene;
  private nextScene: Scene | null = null;
  /** posição no rodízio da última cena do rodízio que entrou */
  private rotationIndex = 0;
  private phase: Phase = 'starting';
  /** a abertura foi pedida e ainda não começou a entrar */
  private introRequested = false;
  /** segundos com a cena atual na tela */
  private elapsed = 0;
  /** segundos desde o começo do esmaecer */
  private fadeElapsed = 0;

  constructor(private readonly container: HTMLElement, scenes: Scene[], options: SceneDirectorOptions = {}) {
    if (!scenes.length) {
      throw new Error('SceneDirector: informe pelo menos uma cena');
    }
    this.scenes = scenes;
    this.currentScene = scenes[0];
    this.intro = options.intro ?? null;
    this.interval = options.interval ?? 45;
    this.fade = options.fade ?? 1.5;
    this.prepareAhead = options.prepareAhead ?? 6;
    this.beatWait = options.beatWait ?? 2;
    this.whenIdle = options.whenIdle ?? defaultWhenIdle;
  }

  /** Cena na tela (ou saindo, durante o esmaecer). */
  get current(): Scene {
    return this.currentScene;
  }

  /** Cena que vai entrar, enquanto é preparada ou durante o esmaecer. */
  get next(): Scene | null {
    return this.nextScene;
  }

  /**
   * Monta todas as cenas de uma vez, sem mostrar (baixa os vídeos, interpreta
   * os SVGs). Para chamar num momento de espera, como o carregamento da música;
   * sem isso, cada cena é montada pouco antes de entrar.
   */
  load(): Promise<void> {
    const scenes = this.intro ? [this.intro, ...this.scenes] : this.scenes;
    return Promise.all(scenes.map((scene) => scene.load(this.container))).then(() => {});
  }

  /**
   * Põe a cena de abertura na tela (do começo), por cima da que estiver lá. Se
   * houver uma troca no meio, a abertura entra logo depois dela.
   */
  playIntro(): void {
    if (this.intro && this.currentScene !== this.intro && this.nextScene !== this.intro) {
      this.introRequested = true;
    }
  }

  /** Um frame: anima a cena na tela (ou a que entra) e avança a troca. */
  update(frame: SceneFrame): void {
    if (this.phase === 'starting') {
      this._startFirst(frame);
      return;
    }
    if (this.phase === 'first') {
      return; // a primeira cena ainda está sendo preparada
    }
    if (this.phase === 'fading') {
      this.nextScene?.update(frame);
      this.fadeElapsed += frame.deltaSeconds;
      if (this.fadeElapsed >= this.fade) {
        this._finishFade();
      }
      return;
    }

    this.currentScene.update(frame);
    this.elapsed += frame.deltaSeconds;
    if (this.introRequested) {
      this._prepareIntro(frame);
      return;
    }
    const isIntro = this.currentScene === this.intro;
    // com uma cena só no rodízio, ela fica; da abertura sempre se volta ao rodízio
    if (this.scenes.length < 2 && !isIntro) {
      return;
    }
    const duration = this.currentScene.duration ?? this.interval;
    const prepareAhead = Math.min(this.prepareAhead, duration / 2);
    if (this.phase === 'showing' && this.elapsed >= duration - prepareAhead) {
      this._prepareNext(frame);
    }
    // a troca espera uma batida, mas não mais que beatWait; a abertura sai quando acaba
    const due = this.elapsed >= duration;
    const onBeat = isIntro || frame.pulse >= ON_BEAT || this.elapsed >= duration + this.beatWait;
    if (this.phase === 'ready' && due && onBeat) {
      this._startFade();
    }
  }

  /** Primeira cena: aparece assim que estiver pronta. */
  private _startFirst(frame: SceneFrame): void {
    this.phase = 'first';
    void this.currentScene.prepare(this.container, frame).then(() => {
      this.currentScene.show();
      this.phase = 'showing';
      this.elapsed = 0;
    });
  }

  private _prepareNext(frame: SceneFrame): void {
    this.phase = 'preparing';
    const index = (this.rotationIndex + 1) % this.scenes.length;
    const scene = this.scenes[index];
    this.nextScene = scene;
    this.whenIdle(() => this._prepare(scene, frame));
  }

  /** A abertura entra assim que estiver pronta, sem esperar o navegador ficar ocioso. */
  private _prepareIntro(frame: SceneFrame): void {
    const intro = this.intro;
    if (!intro) {
      return;
    }
    this.introRequested = false;
    // a cena do rodízio que estava sendo preparada fica para depois da abertura
    const pending = this.nextScene;
    if (pending && pending !== this.currentScene) {
      pending.release();
    }
    this.phase = 'preparing';
    this.nextScene = intro;
    this._prepare(intro, frame, () => this._startFade());
  }

  /** Prepara a cena e, se ela ainda for a próxima, marca como pronta (ou já troca). */
  private _prepare(scene: Scene, frame: SceneFrame, onReady?: () => void): void {
    void scene.prepare(this.container, frame).then(() => {
      if (this.nextScene !== scene || this.phase !== 'preparing') {
        // a troca mudou de planos (a abertura passou na frente): volta a esconder
        if (scene !== this.currentScene && scene !== this.nextScene) {
          scene.release();
        }
        return;
      }
      this.phase = 'ready';
      onReady?.();
    });
  }

  private _startFade(): void {
    this.phase = 'fading';
    this.fadeElapsed = 0;
    this.currentScene.hide();
    this.nextScene?.show();
  }

  private _finishFade(): void {
    this.currentScene.release();
    const next = this.nextScene ?? this.currentScene;
    this.currentScene = next;
    this.nextScene = null;
    const index = this.scenes.indexOf(next);
    if (index >= 0) {
      this.rotationIndex = index;
    }
    this.phase = 'showing';
    this.elapsed = 0;
  }
}
