// Configurações do jogador e recordes, guardados no localStorage.
import { DIFFICULTIES, DEFAULT_KEYS, type DifficultyKey, type KeyBinding } from './config.ts';
import { DEFAULT_PAD, validPadBindings, type PadBindings } from './gamepad.ts';
import { isLanguageCode, type LanguageCode } from './i18n/index.ts';

export interface Settings {
  difficulty: DifficultyKey;
  keys: KeyBinding[];
  /** botão do controle de cada ação (índices da Gamepad API) */
  pad: PadBindings;
  /** id da última música escolhida */
  song?: string;
  /** idioma escolhido pelo jogador; sem escolha, vale o do navegador */
  lang?: LanguageCode;
}

const SETTINGS_KEY = 'riffrush.settings';
/** Configurações salvas; vazio se não houver ou se o JSON estiver estragado. */
function readStoredSettings(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch (error) {
    console.warn('configurações salvas inválidas; usando as padrão', error);
    return {};
  }
}

const validKeys = (keys: unknown): keys is KeyBinding[] =>
  Array.isArray(keys) && keys.length === DEFAULT_KEYS.length &&
  keys.every((binding: Partial<KeyBinding> | null) => binding && typeof binding.code === 'string' && typeof binding.label === 'string') &&
  new Set(keys.map((binding: KeyBinding) => binding.code)).size === keys.length;

/** Confere as configurações salvas; o que estiver inválido volta ao padrão. */
export function parseSettings(stored: Record<string, unknown>): Settings {
  stored = { ...stored };
  // opções de versões antigas que não existem mais
  for (const option of ['videos', 'speedMul', 'offset', 'volume']) {
    delete stored[option];
  }
  const settings = { difficulty: 'expert', ...stored } as unknown as Settings;
  if (!Object.hasOwn(DIFFICULTIES, settings.difficulty)) {
    settings.difficulty = 'expert';
  }
  if (!validKeys(settings.keys)) {
    settings.keys = DEFAULT_KEYS.map((binding) => ({ ...binding }));
  }
  // versão anterior guardava só as pistas (um array)
  const storedPad: unknown = Array.isArray(settings.pad) ? { ...DEFAULT_PAD, lanes: settings.pad } : settings.pad;
  settings.pad = validPadBindings(storedPad) ? storedPad : { ...DEFAULT_PAD, lanes: [...DEFAULT_PAD.lanes] };
  if (!isLanguageCode(settings.lang)) {
    delete settings.lang;
  }
  return settings;
}

/** Lê as configurações salvas (e limpa o que versões antigas deixaram). */
export function loadSettings(): Settings {
  localStorage.removeItem('riffrush.lastChart');
  return parseSettings(readStoredSettings());
}

export const saveSettings = (settings: Settings): void => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

const bestKey = (songId: string, difficulty: DifficultyKey): string => `riffrush.best.${songId}.${difficulty}`;
export const getBest = (songId: string, difficulty: DifficultyKey): number =>
  Number(localStorage.getItem(bestKey(songId, difficulty)) || 0);
export const saveBest = (songId: string, difficulty: DifficultyKey, score: number): void =>
  localStorage.setItem(bestKey(songId, difficulty), String(score));
