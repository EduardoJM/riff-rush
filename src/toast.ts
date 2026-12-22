// Aviso rápido no pé da tela.
import { $ } from './dom.ts';

let toastTimer: number | undefined;
export function toast(msg: string, ms = 2500): void {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.add('hidden'), ms);
}
