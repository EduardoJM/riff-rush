// Controles de videogame (Xbox, PlayStation e genéricos) pela Gamepad API.
// O navegador não avisa quando um botão é apertado: o estado é lido a cada
// frame (poll) e comparado com o anterior para achar o que foi apertado/solto.

import { messages } from './i18n/index.ts';

/** Botões no layout "standard" da Gamepad API (Xbox / PlayStation). */
export const PadButton = {
  A: 0, // ✕
  B: 1, // ○
  X: 2, // □
  Y: 3, // △
  LB: 4, // L1
  RB: 5, // R1
  LT: 6, // L2
  RT: 7, // R2
  Select: 8, // View / Share / Create
  Start: 9, // Menu / Options
  LS: 10,
  RS: 11,
  Up: 12,
  Down: 13,
  Left: 14,
  Right: 15,
  Home: 16,
} as const;

/** Botão de cada ação do controle (índices do layout "standard"). */
export interface PadBindings {
  /** pistas 1–5 */
  lanes: number[];
  energy: number;
  /** pausa/continua (também volta no menu) */
  pause: number;
  /** menu: aperta o item em foco */
  confirm: number;
  /** menu: volta uma tela */
  back: number;
}

/** Uma ação configurável: uma pista ("lane:0"…"lane:4") ou as outras. */
export type PadSlot = `lane:${number}` | 'energy' | 'pause' | 'confirm' | 'back';

/** Padrão: ombros e gatilhos e A/✕ nas pistas, Y/△ energia, Start pausa, A/B no menu. */
export const DEFAULT_PAD: Readonly<PadBindings> = {
  lanes: [PadButton.LB, PadButton.LT, PadButton.RT, PadButton.RB, PadButton.A],
  energy: PadButton.Y,
  pause: PadButton.Start,
  confirm: PadButton.A,
  back: PadButton.B,
};
/** Botão central (Xbox/PS): o sistema costuma usar, não pode ser configurado. */
export const PAD_RESERVED: readonly number[] = [PadButton.Home];

/** Ações da partida e do menu: dentro de cada grupo, um botão só faz uma coisa. */
const GAME_SLOTS: readonly PadSlot[] = ['lane:0', 'lane:1', 'lane:2', 'lane:3', 'lane:4', 'energy', 'pause'];
const MENU_SLOTS: readonly PadSlot[] = ['confirm', 'back', 'pause'];

export function getPadSlot(bindings: Readonly<PadBindings>, slot: PadSlot): number {
  return slot.startsWith('lane:') ? bindings.lanes[Number(slot.slice(5))] : bindings[slot as Exclude<PadSlot, `lane:${number}`>];
}

function setPadSlot(bindings: PadBindings, slot: PadSlot, button: number): void {
  if (slot.startsWith('lane:')) {
    bindings.lanes[Number(slot.slice(5))] = button;
  } else {
    bindings[slot as Exclude<PadSlot, `lane:${number}`>] = button;
  }
}

/** Configuração válida: todos os botões existem e nenhum se repete dentro de um grupo. */
export function validPadBindings(value: unknown): value is PadBindings {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const partial = value as Partial<PadBindings>;
  if (!Array.isArray(partial.lanes) || partial.lanes.length !== DEFAULT_PAD.lanes.length) {
    return false;
  }
  const isUsableButton = (button: unknown): boolean =>
    Number.isInteger(button) && (button as number) >= 0 && !PAD_RESERVED.includes(button as number);
  if (![...partial.lanes, partial.energy, partial.pause, partial.confirm, partial.back].every(isUsableButton)) {
    return false;
  }
  const bindings = partial as PadBindings;
  return [GAME_SLOTS, MENU_SLOTS].every((group) => new Set(group.map((slot) => getPadSlot(bindings, slot))).size === group.length);
}

/**
 * Põe `button` na ação `slot`. Se outra ação do mesmo grupo já usava esse
 * botão, as duas trocam. Devolve a nova configuração, ou a ação que impede a
 * troca (quando trocar deixaria outro grupo com botão repetido).
 */
export function assignPadButton(
  bindings: Readonly<PadBindings>, slot: PadSlot, button: number,
): { ok: true; bindings: PadBindings } | { ok: false; conflict: PadSlot | null } {
  if (PAD_RESERVED.includes(button)) {
    return { ok: false, conflict: null };
  }
  const next: PadBindings = { ...bindings, lanes: [...bindings.lanes] };
  const previousButton = getPadSlot(bindings, slot);
  const groups = [GAME_SLOTS, MENU_SLOTS].filter((group) => group.includes(slot));
  const other = groups.flat().find((otherSlot) => otherSlot !== slot && getPadSlot(bindings, otherSlot) === button) ?? null;
  if (other) {
    setPadSlot(next, other, previousButton);
  }
  setPadSlot(next, slot, button);
  return validPadBindings(next) ? { ok: true, bindings: next } : { ok: false, conflict: other };
}

export type PadStyle = 'xbox' | 'playstation';

const LABELS: Readonly<Record<PadStyle, readonly string[]>> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→', 'Xbox'],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS'],
};

/** Qual família de controle é, pelo nome que o navegador dá (Sony = 054c). */
export function padStyle(pad: Gamepad | null): PadStyle {
  return pad && /054c|playstation|dualshock|dualsense|sony/i.test(pad.id) ? 'playstation' : 'xbox';
}

/** Nome curto de um botão, no estilo do controle. */
export function padButtonLabel(button: number, style: PadStyle): string {
  return LABELS[style][button] ?? `B${button}`;
}

/** Nome amigável do controle conectado. */
export function padName(pad: Gamepad): string {
  if (padStyle(pad) === 'playstation') {
    return messages().controls.padPlayStation;
  }
  return /xbox|xinput|045e/i.test(pad.id) ? messages().controls.padXbox : messages().controls.padGeneric;
}

export interface PadHandlers {
  /** botão de cada ação */
  getBindings: () => Readonly<PadBindings>;
  /** partida rolando e não pausada */
  isPlaying: () => boolean;
  onPress: (lane: number) => void;
  onRelease: (lane: number) => void;
  onEnergy: () => void;
  /** Start: pausa/continua */
  onPause: () => void;
  /**
   * Chamado antes de tudo a cada botão apertado (e repetido para o direcional seguro
   * fora da partida). Devolve true se usou o botão (menu, trocar botão da pista).
   */
  onButton?: (button: number, repeat: boolean) => boolean;
  /** controle conectado ou desconectado */
  onChange?: (pad: Gamepad | null) => void;
}

/** botões que repetem quando seguros (fora da partida) */
const NAVIGATION_REPEAT: readonly number[] = [PadButton.Up, PadButton.Down, PadButton.Left, PadButton.Right];
const STICK_DEAD_ZONE = 0.6;
const REPEAT_DELAY = 400; // ms até começar a repetir ↑/↓ seguros
const REPEAT_EVERY = 110; // ms entre repetições

export class GamepadInput {
  private readonly handlers: PadHandlers;
  private previousPressed: boolean[] = [];
  /** pistas apertadas agora (para soltar se o controle cair) */
  private held = new Set<number>();
  private repeatAt = new Map<number, number>();
  private index: number | null = null;

  constructor(handlers: PadHandlers) {
    this.handlers = handlers;
    window.addEventListener('gamepadconnected', () => this._refresh());
    window.addEventListener('gamepaddisconnected', () => this._refresh());
  }

  /** Controle em uso agora, se houver. */
  get pad(): Gamepad | null {
    return this.index === null ? null : navigator.getGamepads()[this.index] ?? null;
  }

  /** Lê o controle e dispara os eventos. Chamar a cada frame. */
  poll(): void {
    const pad = this.pad ?? this._pick();
    if (!pad) {
      return;
    }
    const now = performance.now();
    const pressed = pad.buttons.map((button) => button.pressed);
    // analógico esquerdo também vale como direcional (menu)
    const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0;
    pressed[PadButton.Up] ||= y < -STICK_DEAD_ZONE;
    pressed[PadButton.Down] ||= y > STICK_DEAD_ZONE;
    pressed[PadButton.Left] ||= x < -STICK_DEAD_ZONE;
    pressed[PadButton.Right] ||= x > STICK_DEAD_ZONE;

    pressed.forEach((isPressed, i) => {
      const wasPressed = this.previousPressed[i] ?? false;
      if (isPressed && !wasPressed) {
        this._press(i);
        this.repeatAt.set(i, now + REPEAT_DELAY);
      } else if (!isPressed && wasPressed) {
        this._release(i);
        this.repeatAt.delete(i);
      } else if (isPressed && NAVIGATION_REPEAT.includes(i) && !this.handlers.isPlaying()) {
        const repeatTime = this.repeatAt.get(i) ?? Infinity;
        if (now >= repeatTime) {
          this.handlers.onButton?.(i, true);
          this.repeatAt.set(i, now + REPEAT_EVERY);
        }
      }
    });
    this.previousPressed = pressed;
  }

  private _press(button: number): void {
    if (this.handlers.onButton?.(button, false)) {
      return;
    }
    const bindings = this.handlers.getBindings();
    if (button === bindings.pause) {
      this.handlers.onPause();
      return;
    }
    if (!this.handlers.isPlaying()) {
      return;
    }
    if (button === bindings.energy) {
      this.handlers.onEnergy();
      return;
    }
    const lane = bindings.lanes.indexOf(button);
    if (lane >= 0) {
      this.held.add(lane);
      this.handlers.onPress(lane);
    }
  }

  private _release(button: number): void {
    const lane = this.handlers.getBindings().lanes.indexOf(button);
    if (lane >= 0 && this.held.delete(lane)) {
      this.handlers.onRelease(lane);
    }
  }

  /** Primeiro controle conectado (de preferência com o layout "standard"). */
  private _pick(): Gamepad | null {
    const pads = navigator.getGamepads().filter((gamepad): gamepad is Gamepad => !!gamepad && gamepad.connected);
    const pad = pads.find((gamepad) => gamepad.mapping === 'standard') ?? pads[0] ?? null;
    if (pad && pad.index !== this.index) {
      this.index = pad.index;
      this.previousPressed = pad.buttons.map((button) => button.pressed); // não conta o que já estava apertado
      this.handlers.onChange?.(pad);
    }
    return pad;
  }

  private _refresh(): void {
    const current = this.pad;
    if (current?.connected) {
      return;
    }
    // o controle em uso caiu: solta as pistas e procura outro
    for (const lane of this.held) {
      this.handlers.onRelease(lane);
    }
    this.held.clear();
    this.repeatAt.clear();
    this.index = null;
    this.previousPressed = [];
    if (!this._pick()) {
      this.handlers.onChange?.(null);
    }
  }
}
