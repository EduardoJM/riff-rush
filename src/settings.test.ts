import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS } from './config.ts';
import { DEFAULT_PAD } from './gamepad.ts';
import { parseSettings } from './settings.ts';

describe('parseSettings', () => {
  it('usa o padrão quando não há nada salvo', () => {
    const settings = parseSettings({});
    expect(settings.difficulty).toBe('expert');
    expect(settings.keys).toEqual(DEFAULT_KEYS);
    expect(settings.pad).toEqual(DEFAULT_PAD);
    expect(settings.lang).toBeUndefined();
  });

  it('mantém o que está válido', () => {
    const keys = [
      { code: 'KeyQ', label: 'Q' }, { code: 'KeyW', label: 'W' }, { code: 'KeyE', label: 'E' },
      { code: 'KeyR', label: 'R' }, { code: 'KeyT', label: 'T' },
    ];
    const settings = parseSettings({ difficulty: 'easy', keys, lang: 'pt', song: 'lib:x.chart' });
    expect(settings).toMatchObject({ difficulty: 'easy', keys, lang: 'pt', song: 'lib:x.chart' });
  });

  it('volta ao padrão o que estiver inválido', () => {
    const settings = parseSettings({
      difficulty: 'impossível',
      keys: [{ code: 'KeyA', label: 'A' }], // faltam pistas
      pad: 'qualquer coisa',
      lang: 'xx',
    });
    expect(settings.difficulty).toBe('expert');
    expect(settings.keys).toEqual(DEFAULT_KEYS);
    expect(settings.pad).toEqual(DEFAULT_PAD);
    expect(settings.lang).toBeUndefined();
  });

  it('recusa a mesma tecla em duas pistas', () => {
    const repeated = DEFAULT_KEYS.map(() => ({ code: 'KeyA', label: 'A' }));
    expect(parseSettings({ keys: repeated }).keys).toEqual(DEFAULT_KEYS);
  });

  it('aceita os botões do controle no formato antigo (só as pistas)', () => {
    const lanes = [...DEFAULT_PAD.lanes].reverse();
    expect(parseSettings({ pad: lanes }).pad).toEqual({ ...DEFAULT_PAD, lanes });
  });

  it('descarta opções de versões antigas', () => {
    expect(parseSettings({ volume: 50, offset: 10 })).not.toHaveProperty('volume');
  });

  it('não altera o objeto lido', () => {
    const stored = { volume: 50 };
    parseSettings(stored);
    expect(stored).toEqual({ volume: 50 });
  });
});
