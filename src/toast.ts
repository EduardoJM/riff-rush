// Aviso rápido no pé da tela.
import { $ } from './dom.ts';

let toastTimer: number | undefined;
/** Mostra `text` por `milliseconds` ms. */
export function toast(text: string, milliseconds = 2500): void {
  const element = $('toast');
  element.textContent = text;
  element.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.classList.add('hidden'), milliseconds);
}
