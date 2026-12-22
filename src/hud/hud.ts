// HUD da partida: pontos, combo, multiplicador, energia, contagem e avisos.
import { $ } from '../dom.ts';
import type { GameHud, JudgeKind } from '../game.ts';
import { formatNumber } from '../i18n/index.ts';
import { applyShake } from './shake.ts';

export class Hud implements GameHud {
  /** último valor mostrado em cada campo (evita mexer no DOM à toa) */
  private c: Record<string, unknown> = {};
  private readonly el = {
    score: $('score'), combo: $('combo'), mult: $('mult'), energy: $('energy'),
    energyHint: $('energyHint'), progress: $('progress'), judgement: $('judgement'),
    countdown: $('countdown'), status: $('videoStatus'),
  };
  // o que balança junto com os aplausos
  private readonly shakingElements = [$('scene'), $('videoWrap'), $('hud')];
  private zapTimer: number | undefined;

  private _set(k: string, v: unknown, fn: () => void): void {
    if (this.c[k] === v) {
      return;
    }
    this.c[k] = v;
    fn();
  }
  reset(): void { this.c = {}; }
  score(v: number): void { this._set('score', v, () => (this.el.score.textContent = formatNumber(v))); }
  combo(v: number): void {
    this._set('combo', v, () => {
      this.el.combo.textContent = String(v);
      this.el.combo.parentElement?.classList.toggle('hot', v >= 30);
    });
  }
  mult(v: number, energy: boolean): void {
    this._set('mult', v + (energy ? 'e' : ''), () => {
      this.el.mult.textContent = 'x' + v;
      this.el.mult.dataset.level = String(Math.min(v, 4));
      this.el.mult.classList.toggle('energy', energy);
      this.el.mult.classList.remove('bump');
      void this.el.mult.offsetWidth;
      this.el.mult.classList.add('bump');
    });
  }
  energy(v: number, active: boolean, ready: boolean): void {
    this._set('energy', Math.round(v * 200), () => (this.el.energy.style.width = v * 100 + '%'));
    this._set('energyState', `${active}${ready}`, () => {
      this.el.energy.parentElement?.classList.toggle('active', active);
      this.el.energy.parentElement?.classList.toggle('ready', ready);
      this.el.energyHint.classList.toggle('show', ready);
    });
  }
  /** Flash elétrico na barra de energia quando ela sobe. */
  energyZap(): void {
    const bar = this.el.energy.parentElement;
    if (!bar) {
      return;
    }
    bar.classList.remove('zap');
    void bar.offsetWidth;
    bar.classList.add('zap');
    clearTimeout(this.zapTimer);
    this.zapTimer = window.setTimeout(() => bar.classList.remove('zap'), 460);
  }
  progress(p: number): void { this._set('progress', Math.round(p * 500), () => (this.el.progress.style.width = Math.min(100, p * 100) + '%')); }
  countdown(v: number): void {
    this._set('countdown', v, () => {
      this.el.countdown.textContent = v ? String(v) : '';
      this.el.countdown.classList.remove('pop');
      if (v) {
        void this.el.countdown.offsetWidth; this.el.countdown.classList.add('pop');
      }
    });
  }
  /** Desloca a tela inteira (pista, vídeo e HUD); 0, 0, 0 volta ao normal. */
  shake(x: number, y: number, degrees: number): void {
    applyShake(this.shakingElements, x, y, degrees);
  }
  status(text: string): void { this._set('status', text, () => (this.el.status.textContent = text)); }
  judge(text: string, cls: JudgeKind): void {
    const el = this.el.judgement;
    el.textContent = text;
    el.className = 'judgement ' + cls;
    void el.offsetWidth;
    el.classList.add('show');
  }
}
