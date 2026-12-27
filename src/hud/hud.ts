// HUD da partida: pontos, combo, multiplicador, energia, contagem e avisos.
import { $ } from '../dom.ts';
import type { GameHud, JudgeKind } from '../game.ts';
import { formatNumber, messages } from '../i18n/index.ts';
import type { LoadingScreen } from '../loading/loadingScreen.ts';
import { applyShake } from './shake.ts';

export class Hud implements GameHud {
  /** último valor mostrado em cada campo (evita mexer no DOM à toa) */
  private shown: Record<string, unknown> = {};
  private readonly elements = {
    score: $('score'), combo: $('combo'), multiplier: $('mult'), energy: $('energy'),
    energyHint: $('energyHint'), progress: $('progress'), judgement: $('judgement'),
    countdown: $('countdown'), status: $('videoStatus'),
  };
  // o que balança junto com os aplausos
  private readonly shakingElements = [$('backdrop'), $('scene'), $('videoWrap'), $('hud')];
  private zapTimer: number | undefined;

  constructor(private readonly loadingScreen: LoadingScreen) {}

  /** Chama `update` só se o valor do campo mudou. */
  private _set(field: string, value: unknown, update: () => void): void {
    if (this.shown[field] === value) {
      return;
    }
    this.shown[field] = value;
    update();
  }
  reset(): void { this.shown = {}; }
  score(value: number): void { this._set('score', value, () => (this.elements.score.textContent = formatNumber(value))); }
  combo(value: number): void {
    this._set('combo', value, () => {
      this.elements.combo.textContent = String(value);
      this.elements.combo.parentElement?.classList.toggle('hot', value >= 30);
    });
  }
  multiplier(value: number, energy: boolean): void {
    const element = this.elements.multiplier;
    this._set('multiplier', value + (energy ? 'e' : ''), () => {
      element.textContent = 'x' + value;
      element.dataset.level = String(Math.min(value, 4));
      element.classList.toggle('energy', energy);
      element.classList.remove('bump');
      void element.offsetWidth;
      element.classList.add('bump');
    });
  }
  energy(value: number, active: boolean, ready: boolean): void {
    this._set('energy', Math.round(value * 200), () => (this.elements.energy.style.width = value * 100 + '%'));
    this._set('energyState', `${active}${ready}`, () => {
      this.elements.energy.parentElement?.classList.toggle('active', active);
      this.elements.energy.parentElement?.classList.toggle('ready', ready);
      this.elements.energyHint.classList.toggle('show', ready);
    });
  }
  /** Flash elétrico na barra de energia quando ela sobe. */
  energyZap(): void {
    const bar = this.elements.energy.parentElement;
    if (!bar) {
      return;
    }
    bar.classList.remove('zap');
    void bar.offsetWidth;
    bar.classList.add('zap');
    clearTimeout(this.zapTimer);
    this.zapTimer = window.setTimeout(() => bar.classList.remove('zap'), 460);
  }
  progress(fraction: number): void {
    this._set('progress', Math.round(fraction * 500), () => (this.elements.progress.style.width = Math.min(100, fraction * 100) + '%'));
  }
  countdown(value: number): void {
    const element = this.elements.countdown;
    this._set('countdown', value, () => {
      element.textContent = value ? String(value) : '';
      element.classList.remove('pop');
      if (value) {
        void element.offsetWidth; element.classList.add('pop');
      }
    });
  }
  /** Desloca a tela inteira (pista, vídeo e HUD); 0, 0, 0 volta ao normal. */
  shake(x: number, y: number, degrees: number): void {
    applyShake(this.shakingElements, x, y, degrees);
  }
  loading(progress: number | null): void {
    if (progress === null) {
      this.loadingScreen.hide();
    } else {
      this.loadingScreen.show(messages().loading.title, progress);
    }
  }
  status(text: string): void { this._set('status', text, () => (this.elements.status.textContent = text)); }
  judge(text: string, kind: JudgeKind): void {
    const element = this.elements.judgement;
    element.textContent = text;
    element.className = 'judgement ' + kind;
    void element.offsetWidth;
    element.classList.add('show');
  }
}
