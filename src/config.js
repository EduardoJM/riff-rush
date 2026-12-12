// Configurações globais do jogo.

export const LANE_CSS = ['#18e0ff', '#ff2e88', '#a8ff2e', '#ffae1a', '#9a5cff'];

// Teclas padrão por pista (KeyboardEvent.code + rótulo exibido).
// O jogador pode trocar no menu; a escolha fica no localStorage.
export const DEFAULT_KEYS = [
  { code: 'KeyA', label: 'A' },
  { code: 'KeyS', label: 'S' },
  { code: 'KeyJ', label: 'J' },
  { code: 'KeyK', label: 'K' },
  { code: 'KeyL', label: 'L' },
];

// Teclas com função fixa, que não podem ser usadas nas pistas.
export const RESERVED_CODES = ['Escape', 'Space', 'Enter', 'NumpadEnter', 'ShiftRight', 'Tab'];

export const DIFFICULTIES = {
  easy:   { label: 'Fácil',   lanes: 3, window: 0.13, perfect: 0.05,  speed: 9 },
  medium: { label: 'Médio',   lanes: 4, window: 0.11, perfect: 0.045, speed: 11 },
  hard:   { label: 'Difícil', lanes: 5, window: 0.095, perfect: 0.04, speed: 13 },
  expert: { label: 'Expert',  lanes: 5, window: 0.085, perfect: 0.035, speed: 15 },
};

export const LEAD_IN = 3;            // segundos antes da música começar
export const NOTE_POINTS = 50;       // pontos por nota
export const SUSTAIN_PPS = 60;       // pontos por segundo segurando nota longa
export const ENERGY_PER_PHRASE = 0.25;
export const ENERGY_DRAIN = 1 / 14;  // barra cheia dura ~14 s
