// Configurações globais do jogo.

/** Tecla de uma pista: código físico (KeyboardEvent.code) e rótulo exibido. */
export interface KeyBinding {
  code: string;
  label: string;
}

export type DifficultyKey = 'easy' | 'medium' | 'hard' | 'expert';

export interface Difficulty {
  /** nome exibido no menu */
  label: string;
  /** quantidade de pistas */
  lanes: number;
  /** janela de acerto (s) para mais ou para menos */
  window: number;
  /** janela (s) para o acerto contar como perfeito */
  perfect: number;
  /** velocidade das notas na pista */
  speed: number;
}

export const LANE_COLORS: readonly string[] = ['#18e0ff', '#ff2e88', '#a8ff2e', '#ffae1a', '#9a5cff'];

// Teclas padrão por pista (KeyboardEvent.code + rótulo exibido).
// O jogador pode trocar no menu; a escolha fica no localStorage.
export const DEFAULT_KEYS: readonly KeyBinding[] = [
  { code: 'KeyA', label: 'A' },
  { code: 'KeyS', label: 'S' },
  { code: 'KeyJ', label: 'J' },
  { code: 'KeyK', label: 'K' },
  { code: 'KeyL', label: 'L' },
];

// Teclas com função fixa, que não podem ser usadas nas pistas.
export const RESERVED_CODES: readonly string[] = ['Escape', 'Space', 'Enter', 'NumpadEnter', 'ShiftRight', 'Tab'];

export const DIFFICULTIES: Readonly<Record<DifficultyKey, Difficulty>> = {
  easy:   { label: 'Fácil',   lanes: 3, window: 0.13, perfect: 0.05,  speed: 9 },
  medium: { label: 'Médio',   lanes: 4, window: 0.11, perfect: 0.045, speed: 11 },
  hard:   { label: 'Difícil', lanes: 5, window: 0.095, perfect: 0.04, speed: 13 },
  expert: { label: 'Expert',  lanes: 5, window: 0.085, perfect: 0.035, speed: 15 },
};

export const LEAD_IN = 3;            // segundos antes da música começar
export const HIGHWAY_RISE = 0.9;     // duração (s) da pista subindo quando a contagem começa
export const NOTE_POINTS = 50;       // pontos por nota
export const SUSTAIN_PPS = 60;       // pontos por segundo segurando nota longa
export const ENERGY_PER_PHRASE = 0.25;
export const ENERGY_DRAIN = 1 / 14;  // barra cheia dura ~14 s
