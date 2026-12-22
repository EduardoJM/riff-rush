/// <reference types="node" />
// Confere que todas as músicas de public/songs.json carregam e têm notas.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ChartSong } from './chartSong.ts';
import { parseChartFile, validateEntry } from './library.ts';
import { parseIni } from './parseChart.ts';

const publicFolder = new URL('../../public/', import.meta.url);
const readPublic = (path: string): Buffer => readFileSync(new URL(path, publicFolder));

interface SongEntry {
  nome: string;
  chart: string;
  ini?: string;
  pularInicio?: number;
}

const data: unknown = JSON.parse(readPublic('songs.json').toString('utf-8'));
const entries = (Array.isArray(data) ? data : (data as { songs: unknown[] }).songs) as SongEntry[];

describe('public/songs.json', () => {
  it('tem músicas', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it.each(entries.map((entry) => [entry.nome, entry] as const))('%s carrega e tem notas', (_name, entry) => {
    expect(validateEntry(entry)).toBeNull();
    const file = readPublic(entry.chart);
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const song = new ChartSong({
      chart: parseChartFile(buffer, entry.chart),
      ini: entry.ini ? parseIni(readPublic(entry.ini).toString('utf-8')) : {},
      info: { title: entry.nome, skip: Number(entry.pularInicio) || 0 },
    });
    expect(song.available.length).toBeGreaterThan(0);
    for (const difficulty of song.available) {
      expect(song.buildChart(difficulty).notes.length).toBeGreaterThan(0);
    }
  });
});
