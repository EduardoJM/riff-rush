// Cena feita de um vídeo em loop, sem som. O vídeo vai na página num <video>
// do tamanho original, posicionado por transform (só compõe, sem redesenhar a
// página), e a subclasse controla o resto a cada frame (batida, energia),
// normalmente com camadas por cima do vídeo.
//
// O vídeo só toca enquanto a cena está na tela; preparado ou saindo, fica
// parado no quadro em que estava. Sem loop, o vídeo toca uma vez, do começo,
// cada vez que a cena entra, e a cena fica na tela o tempo do vídeo.
import { coverView, placementTransform, placeView, type ViewSize } from './placement.ts';
import { Scene, type SceneFrame } from './scene.ts';

export interface VideoSceneOptions {
  /**
   * Como o vídeo ocupa a tela. `horizon` (padrão): cobre a largura e o céu, com
   * o horizonte do vídeo no da pista. `cover`: cobre a tela toda, centralizado.
   */
  fit?: 'horizon' | 'cover';
  /**
   * Repete o vídeo sem parar (padrão). Com `false`, toca uma vez, do começo, a
   * cada entrada da cena, e a cena fica na tela o tempo do vídeo.
   */
  loop?: boolean;
  /**
   * y do horizonte no quadro do vídeo, em pixels do vídeo. A cena é ajustada
   * para esse y ficar no horizonte da pista. Padrão: o pé do quadro.
   */
  horizon?: number;
  /** cor do chão, que preenche o que sobra abaixo do vídeo quando a tela é mais alta que ele */
  ground?: string;
  /** quanto tempo (s) o `prepare` espera o vídeo carregar antes de mostrar a cena assim mesmo */
  loadTimeout?: number;
}

/** Espera o vídeo ter o primeiro quadro (ou falhar, ou passar do tempo). */
function waitForFirstFrame(video: HTMLVideoElement, timeoutSeconds: number): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timeout);
      video.removeEventListener('loadeddata', finish);
      video.removeEventListener('error', finish);
      resolve();
    };
    const timeout = setTimeout(finish, timeoutSeconds * 1000);
    video.addEventListener('loadeddata', finish);
    video.addEventListener('error', finish);
  });
}

export abstract class VideoScene extends Scene {
  /** o vídeo na página, depois do `build` */
  protected video: HTMLVideoElement | null = null;
  private view: ViewSize = { width: 1920, height: 1080, horizon: 1080 };

  /** `source`: URL do vídeo (por exemplo, o `import` de um .mp4 pelo Vite). */
  constructor(
    private readonly source: string,
    private readonly options: VideoSceneOptions = {},
  ) {
    super();
  }

  protected async build(root: HTMLElement): Promise<void> {
    const video = document.createElement('video');
    video.className = 'scene-video';
    video.muted = true;
    video.loop = this.loops;
    video.playsInline = true;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.setAttribute('aria-hidden', 'true');
    video.src = this.source;
    root.style.backgroundColor = this.options.ground ?? '#07020f';
    root.append(video);
    this.video = video;

    await waitForFirstFrame(video, this.options.loadTimeout ?? 10);
    const width = video.videoWidth || this.view.width;
    const height = video.videoHeight || this.view.height;
    this.view = { width, height, horizon: this.options.horizon ?? height };
    if (!this.loops && Number.isFinite(video.duration) && this.duration === undefined) {
      this.duration = video.duration;
    }
    // o tamanho fica o do vídeo; a escala vem do transform
    video.width = width;
    video.height = height;
  }

  /** Sem loop, volta o vídeo para o começo antes de cada entrada. */
  async prepare(container: HTMLElement, frame: SceneFrame): Promise<void> {
    await super.prepare(container, frame);
    if (this.video && !this.loops) {
      this.video.currentTime = 0;
    }
  }

  protected layout(frame: SceneFrame): void {
    if (this.video) {
      const placement = this.options.fit === 'cover' ? coverView(this.view, frame) : placeView(this.view, frame);
      this.video.style.transform = placementTransform(placement);
    }
  }

  protected resume(): void {
    this.root?.classList.remove('scene-paused');
    // sem som, o navegador deixa tocar sem gesto; se recusar, fica no quadro parado
    void this.video?.play().catch(() => {});
  }

  protected pause(): void {
    this.root?.classList.add('scene-paused');
    this.video?.pause();
  }

  private get loops(): boolean {
    return this.options.loop ?? true;
  }

  /** Por padrão o vídeo só toca; a subclasse sobrescreve para reagir à música. */
  protected animate(_frame: SceneFrame): void {}
}
