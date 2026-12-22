import { describe, expect, it } from 'vitest';
import { UserError } from '../i18n/index.ts';
import { isPermanentLoadError, validateEntry } from './library.ts';

const VALID_ENTRY = {
  nome: 'Iron Man',
  banda: 'Black Sabbath',
  youtube: 'https://www.youtube.com/watch?v=5s7_WbiR79E',
  chart: 'charts/black-sabbath-iron-man/notes.chart',
};

describe('validateEntry', () => {
  it('aceita uma entrada completa', () => {
    expect(validateEntry(VALID_ENTRY)).toBeNull();
    expect(validateEntry({ ...VALID_ENTRY, chart: 'charts/x/notes.mid', pularInicio: '2.5' })).toBeNull();
  });

  it('aceita pularInicio negativo', () => {
    expect(validateEntry({ ...VALID_ENTRY, pularInicio: -12.5 })).toBeNull();
  });

  it('aponta o campo com problema', () => {
    expect(validateEntry(null)).toBe('invalidEntry');
    expect(validateEntry('texto')).toBe('invalidEntry');
    expect(validateEntry({ ...VALID_ENTRY, nome: '  ' })).toBe('nome');
    expect(validateEntry({ ...VALID_ENTRY, banda: undefined })).toBe('banda');
    expect(validateEntry({ ...VALID_ENTRY, chart: 'charts/x/notes.txt' })).toBe('chart');
    expect(validateEntry({ ...VALID_ENTRY, youtube: 'https://example.com/video' })).toBe('youtube');
    expect(validateEntry({ ...VALID_ENTRY, pularInicio: 'dois' })).toBe('pularInicio');
    expect(validateEntry({ ...VALID_ENTRY, ini: 3 })).toBe('ini');
    expect(validateEntry({ ...VALID_ENTRY, cover: false })).toBe('cover');
    expect(validateEntry({ ...VALID_ENTRY, charter: 1 })).toBe('charter');
  });
});

describe('isPermanentLoadError', () => {
  it('guarda os erros do conteúdo da música', () => {
    expect(isPermanentLoadError(new UserError(() => 'chart sem notas'))).toBe(true);
  });

  it('deixa tentar de novo depois de uma queda da rede', () => {
    expect(isPermanentLoadError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isPermanentLoadError(new Error('qualquer outro'))).toBe(false);
  });
});
