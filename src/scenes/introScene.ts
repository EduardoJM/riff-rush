// Abertura de cada música: a câmera se aproxima do amplificador do Riff Rush
// até o alto-falante (vídeo sem som). Toca uma vez, do começo, quando a
// contagem da música começa, e fica na tela o tempo do vídeo.
import introVideo from './riff-rush-zoom.mp4';
import { VideoScene } from './videoScene.ts';

export class IntroScene extends VideoScene {
  readonly name = 'intro';

  constructor() {
    super(introVideo, { loop: false, fit: 'cover', ground: '#000000' });
  }
}
