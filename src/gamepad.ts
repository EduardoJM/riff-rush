// Controles de videogame (Xbox, PlayStation e genéricos) pela Gamepad API.
// O navegador não avisa quando um botão é apertado: o estado é lido a cada
// frame (poll) e comparado com o anterior para achar o que foi apertado/solto.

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

/** Botões das pistas 1–5 (padrão): ombros e gatilhos, e A/✕ para a 5ª. */
export const DEFAULT_PAD_LANES: readonly number[] = [PadButton.LB, PadButton.LT, PadButton.RT, PadButton.RB, PadButton.A];
/** Botões que ativam a energia. */
export const PAD_ENERGY: readonly number[] = [PadButton.Y, PadButton.Select];
/** Botões que não podem ir para uma pista. */
export const PAD_RESERVED: readonly number[] = [...PAD_ENERGY, PadButton.Start, PadButton.Home];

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
    return 'Controle PlayStation';
  }
  return /xbox|xinput|045e/i.test(pad.id) ? 'Controle Xbox' : 'Controle';
}

export interface PadHandlers {
  /** botão de cada pista */
  getLanes: () => readonly number[];
  /** partida rolando e não pausada */
  isPlaying: () => boolean;
  onPress: (lane: number) => void;
  onRelease: (lane: number) => void;
  onEnergy: () => void;
  /** Start: pausa/continua */
  onPause: () => void;
  /**
   * Chamado antes de tudo a cada botão apertado (e repetido para ↑/↓ seguros
   * fora da partida). Devolve true se usou o botão (menu, trocar botão da pista).
   */
  onButton?: (button: number, repeat: boolean) => boolean;
  /** controle conectado ou desconectado */
  onChange?: (pad: Gamepad | null) => void;
}

const STICK_DEAD = 0.6;
const REPEAT_DELAY = 400; // ms até começar a repetir ↑/↓ seguros
const REPEAT_EVERY = 110; // ms entre repetições

export class GamepadInput {
  private readonly h: PadHandlers;
  private prev: boolean[] = [];
  /** pistas apertadas agora (para soltar se o controle cair) */
  private held = new Set<number>();
  private repeatAt = new Map<number, number>();
  private index: number | null = null;

  constructor(handlers: PadHandlers) {
    this.h = handlers;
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
    const pressed = pad.buttons.map((b) => b.pressed);
    // analógico esquerdo também vale como direcional (menu)
    const y = pad.axes[1] ?? 0;
    pressed[PadButton.Up] ||= y < -STICK_DEAD;
    pressed[PadButton.Down] ||= y > STICK_DEAD;

    pressed.forEach((on, i) => {
      const was = this.prev[i] ?? false;
      if (on && !was) {
        this._press(i);
        this.repeatAt.set(i, now + REPEAT_DELAY);
      } else if (!on && was) {
        this._release(i);
        this.repeatAt.delete(i);
      } else if (on && (i === PadButton.Up || i === PadButton.Down) && !this.h.isPlaying()) {
        const at = this.repeatAt.get(i) ?? Infinity;
        if (now >= at) {
          this.h.onButton?.(i, true);
          this.repeatAt.set(i, now + REPEAT_EVERY);
        }
      }
    });
    this.prev = pressed;
  }

  private _press(button: number): void {
    if (this.h.onButton?.(button, false)) {
      return;
    }
    if (button === PadButton.Start) {
      this.h.onPause();
      return;
    }
    if (!this.h.isPlaying()) {
      return;
    }
    if (PAD_ENERGY.includes(button)) {
      this.h.onEnergy();
      return;
    }
    const lane = this.h.getLanes().indexOf(button);
    if (lane >= 0) {
      this.held.add(lane);
      this.h.onPress(lane);
    }
  }

  private _release(button: number): void {
    const lane = this.h.getLanes().indexOf(button);
    if (lane >= 0 && this.held.delete(lane)) {
      this.h.onRelease(lane);
    }
  }

  /** Primeiro controle conectado (de preferência com o layout "standard"). */
  private _pick(): Gamepad | null {
    const pads = navigator.getGamepads().filter((p): p is Gamepad => !!p && p.connected);
    const pad = pads.find((p) => p.mapping === 'standard') ?? pads[0] ?? null;
    if (pad && pad.index !== this.index) {
      this.index = pad.index;
      this.prev = pad.buttons.map((b) => b.pressed); // não conta o que já estava apertado
      this.h.onChange?.(pad);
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
      this.h.onRelease(lane);
    }
    this.held.clear();
    this.repeatAt.clear();
    this.index = null;
    this.prev = [];
    if (!this._pick()) {
      this.h.onChange?.(null);
    }
  }
}
