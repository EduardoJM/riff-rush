import { LANE_CSS } from './config.js';

/**
 * @param {object} o
 * @param {() => {code:string,label:string}[]} o.getKeys  teclas atuais por pista
 * @param {(e: KeyboardEvent) => boolean} [o.onCapture]  se retornar true, a tecla foi
 *   consumida pela tela de configuração e não vai para o jogo
 */
export function bindKeyboard({ getKeys, onPress, onRelease, onEnergy, onPause, isPlaying, onCapture }) {
  const laneOf = (code) => getKeys().findIndex((k) => k.code === code);

  window.addEventListener('keydown', (e) => {
    if (onCapture?.(e)) {
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape') {
      onPause();
      return;
    }
    if (!isPlaying()) return;
    if (e.code === 'Space' || e.code === 'ShiftRight' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      if (!e.repeat) onEnergy();
      return;
    }
    const lane = laneOf(e.code);
    if (lane < 0) return;
    e.preventDefault();
    if (!e.repeat) onPress(lane);
  });
  window.addEventListener('keyup', (e) => {
    const lane = laneOf(e.code);
    if (lane >= 0) onRelease(lane);
  });
  window.addEventListener('blur', () => {
    for (let i = 0; i < 5; i++) onRelease(i);
  });
}

/** Rótulo curto para mostrar uma tecla capturada. */
export function keyLabel(e) {
  if (e.code.startsWith('Key')) return e.code.slice(3);
  if (e.code.startsWith('Digit')) return e.code.slice(5);
  if (e.code.startsWith('Numpad')) return 'N' + e.code.slice(6);
  const named = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
    ShiftLeft: '⇧', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'AltGr',
    Backspace: '⌫', CapsLock: 'Caps',
  };
  if (named[e.code]) return named[e.code];
  if (e.key && e.key.length === 1) return e.key.toUpperCase();
  return e.code.slice(0, 4);
}

/** Botões na tela para celular/tablet. */
export function buildTouch(container, lanes, keys, { onPress, onRelease, onEnergy }) {
  container.innerHTML = '';
  for (let i = 0; i < lanes; i++) {
    const b = document.createElement('button');
    b.className = 'touch-lane';
    b.style.setProperty('--c', LANE_CSS[i]);
    b.textContent = keys[i].label;
    const up = (e) => { e.preventDefault(); onRelease(i); b.classList.remove('down'); };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture?.(e.pointerId);
      onPress(i);
      b.classList.add('down');
    });
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    container.appendChild(b);
  }
  const en = document.createElement('button');
  en.className = 'touch-energy';
  en.textContent = '⚡';
  en.addEventListener('pointerdown', (e) => { e.preventDefault(); onEnergy(); });
  container.appendChild(en);
}
