import { LANE_COLORS, type KeyBinding } from './config.ts';

/** Ações do jogo disparadas pelos controles (teclado ou toque). */
export interface LaneHandlers {
  /** apertou a pista */
  onPress: (lane: number) => void;
  /** soltou a pista */
  onRelease: (lane: number) => void;
  /** ativar a energia */
  onEnergy: () => void;
}

export interface KeyboardOptions extends LaneHandlers {
  /** teclas atuais por pista */
  getKeys: () => readonly KeyBinding[];
  onPause: () => void;
  /** se há uma partida rolando (fora dela, só o Esc funciona) */
  isPlaying: () => boolean;
  /**
   * Se retornar true, a tecla foi consumida pela tela de configuração e não
   * vai para o jogo.
   */
  onCapture?: (e: KeyboardEvent) => boolean;
}

export function bindKeyboard({
  getKeys, onPress, onRelease, onEnergy, onPause, isPlaying, onCapture,
}: KeyboardOptions): void {
  const laneOf = (code: string): number => getKeys().findIndex((k) => k.code === code);

  window.addEventListener('keydown', (e) => {
    if (onCapture?.(e)) {
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape') {
      onPause();
      return;
    }
    if (!isPlaying()) {
      return;
    }
    if (e.code === 'Space' || e.code === 'ShiftRight' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      if (!e.repeat) {
        onEnergy();
      }
      return;
    }
    const lane = laneOf(e.code);
    if (lane < 0) {
      return;
    }
    e.preventDefault();
    if (!e.repeat) {
      onPress(lane);
    }
  });
  window.addEventListener('keyup', (e) => {
    const lane = laneOf(e.code);
    if (lane >= 0) {
      onRelease(lane);
    }
  });
  window.addEventListener('blur', () => {
    for (let i = 0; i < 5; i++) {
      onRelease(i);
    }
  });
}

/** Rótulo curto para mostrar uma tecla capturada. */
export function keyLabel(e: KeyboardEvent): string {
  if (e.code.startsWith('Key')) {
    return e.code.slice(3);
  }
  if (e.code.startsWith('Digit')) {
    return e.code.slice(5);
  }
  if (e.code.startsWith('Numpad')) {
    return 'N' + e.code.slice(6);
  }
  const named: Record<string, string> = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
    ShiftLeft: '⇧', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'AltGr',
    Backspace: '⌫', CapsLock: 'Caps',
  };
  if (named[e.code]) {
    return named[e.code];
  }
  if (e.key && e.key.length === 1) {
    return e.key.toUpperCase();
  }
  return e.code.slice(0, 4);
}

/** Botões na tela para celular/tablet. */
export function buildTouch(
  container: HTMLElement,
  lanes: number,
  keys: readonly KeyBinding[],
  { onPress, onRelease, onEnergy }: LaneHandlers,
): void {
  container.innerHTML = '';
  for (let i = 0; i < lanes; i++) {
    const b = document.createElement('button');
    b.className = 'touch-lane';
    b.style.setProperty('--c', LANE_COLORS[i]);
    b.textContent = keys[i].label;
    const up = (e: PointerEvent): void => { e.preventDefault(); onRelease(i); b.classList.remove('down'); };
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
