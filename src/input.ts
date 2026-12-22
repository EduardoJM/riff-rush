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
  onCapture?: (event: KeyboardEvent) => boolean;
}

export function bindKeyboard({
  getKeys, onPress, onRelease, onEnergy, onPause, isPlaying, onCapture,
}: KeyboardOptions): void {
  const laneOf = (code: string): number => getKeys().findIndex((binding) => binding.code === code);

  window.addEventListener('keydown', (event) => {
    if (onCapture?.(event)) {
      event.preventDefault();
      return;
    }
    if (event.code === 'Escape') {
      onPause();
      return;
    }
    if (!isPlaying()) {
      return;
    }
    if (event.code === 'Space' || event.code === 'ShiftRight' || event.code === 'Enter' || event.code === 'NumpadEnter') {
      event.preventDefault();
      if (!event.repeat) {
        onEnergy();
      }
      return;
    }
    const lane = laneOf(event.code);
    if (lane < 0) {
      return;
    }
    event.preventDefault();
    if (!event.repeat) {
      onPress(lane);
    }
  });
  window.addEventListener('keyup', (event) => {
    const lane = laneOf(event.code);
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
export function keyLabel(event: KeyboardEvent): string {
  if (event.code.startsWith('Key')) {
    return event.code.slice(3);
  }
  if (event.code.startsWith('Digit')) {
    return event.code.slice(5);
  }
  if (event.code.startsWith('Numpad')) {
    return 'N' + event.code.slice(6);
  }
  const named: Record<string, string> = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
    ShiftLeft: '⇧', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'AltGr',
    Backspace: '⌫', CapsLock: 'Caps',
  };
  if (named[event.code]) {
    return named[event.code];
  }
  if (event.key && event.key.length === 1) {
    return event.key.toUpperCase();
  }
  return event.code.slice(0, 4);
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
    const button = document.createElement('button');
    button.className = 'touch-lane';
    button.style.setProperty('--c', LANE_COLORS[i]);
    button.textContent = keys[i].label;
    const release = (event: PointerEvent): void => { event.preventDefault(); onRelease(i); button.classList.remove('down'); };
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      button.setPointerCapture?.(event.pointerId);
      onPress(i);
      button.classList.add('down');
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    container.appendChild(button);
  }
  const energyButton = document.createElement('button');
  energyButton.className = 'touch-energy';
  energyButton.textContent = '⚡';
  energyButton.addEventListener('pointerdown', (event) => { event.preventDefault(); onEnergy(); });
  container.appendChild(energyButton);
}
