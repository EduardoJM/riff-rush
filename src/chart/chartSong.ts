// Música vinda de um .chart ou notes.mid do Clone Hero. Só notas e tempo: o som vem do
// vídeo do YouTube.

import { messages, UserError } from '../i18n/index.ts';
import { CHART_DIFFS, pickInstrument, buildNotes, buildBeats } from './parseChart.ts';
import type { Beat, Instrument, ParsedChart, SongNote } from './parseChart.ts';
import { DIFFICULTIES, type DifficultyKey } from '../config.ts';

// Uma dificuldade cujas notas cobrem menos que isso da música é tratada como
// inacabada (comum: charters que só terminaram o Expert e deixaram restos nas
// outras dificuldades).
const MIN_COVERAGE = 0.4;

/** Dados da lista de músicas (songs.json), que têm prioridade sobre o chart. */
export interface SongInfo {
  id?: string;
  title?: string;
  artist?: string;
  year?: string | number;
  /** quem fez as notas (tem prioridade sobre o chart/song.ini) */
  charter?: string;
  /**
   * Segundos a adiantar as notas (e o compasso); negativo atrasa. As que
   * ficariam antes do zero são descartadas. O vídeo não muda.
   */
  skip?: number;
}

export interface ChartSongOptions {
  chart: ParsedChart;
  /** song.ini */
  ini?: Record<string, string>;
  fallbackName?: string;
  info?: SongInfo;
}

/** Notas de uma dificuldade, prontas para jogar. */
export interface BuiltChart {
  lanes: number;
  notes: SongNote[];
  /** tempo (s) da primeira nota */
  start: number;
  /** tempo (s) em que a última nota termina */
  end: number;
}

export class ChartSong {
  readonly chart: ParsedChart;
  readonly instrument: Instrument;
  /** segundos adiantados (pularInicio); negativo atrasa */
  readonly skip: number;
  /** deslocamento (s) aplicado a todas as notas */
  readonly delay: number;
  readonly title: string;
  readonly artistName: string;
  readonly year: string | number;
  readonly charter: string;
  readonly id: string;
  /** dificuldades jogáveis */
  available: DifficultyKey[];
  /** dificuldades que existem mas estão quase vazias */
  incomplete: DifficultyKey[];
  /** duração da música (s) */
  readonly length: number;
  /** até quando desenhar as batidas (s) */
  readonly duration: number;
  readonly beats: Beat[];
  /** andamento inicial */
  readonly bpm: number;
  private _charts: Partial<Record<DifficultyKey, BuiltChart>> = {};

  constructor({ chart, ini = {}, fallbackName, info = {} }: ChartSongOptions) {
    this.chart = chart;
    const instrument = pickInstrument(chart);
    if (!instrument) {
      throw new UserError(() => messages().errors.noTrack);
    }
    this.instrument = instrument;
    this.skip = Number(info.skip) || 0;
    // song.ini: positivo atrasa as notas; pularInicio positivo adianta
    this.delay = (Number(ini.delay) || 0) / 1000 - this.skip;

    this.title = info.title || ini.name || chart.meta.Name || fallbackName || messages().errors.unnamedSong;
    this.artistName = info.artist || ini.artist || chart.meta.Artist || '';
    this.year = info.year || ini.year || '';
    this.charter = info.charter || ini.charter || ini.frets || chart.meta.Charter || '';
    this.id = info.id || `chart:${this.artistName} - ${this.title}`;

    const track = chart.tracks[this.instrument.key] ?? {};
    this.available = (Object.keys(CHART_DIFFS) as DifficultyKey[]).filter((k) => track[CHART_DIFFS[k]]);

    const built = this.available
      .map((d): [DifficultyKey, BuiltChart] => [d, this.buildChart(d)])
      .filter(([, c]) => c.notes.length);
    const first = Math.min(...built.map(([, c]) => c.start));
    const last = Math.max(...built.map(([, c]) => c.end));
    const iniLength = Number(ini.song_length) / 1000 - this.skip;
    // tamanho da música: o do song.ini, se houver; senão, até a última nota
    const songEnd = iniLength > 0 ? iniLength : last;
    const span = Math.max(1, Math.min(songEnd, last) - first);

    this.incomplete = [];
    for (const [d, c] of built) {
      const covered = Math.min(c.end, songEnd) - Math.max(c.start, first);
      if (covered / span < MIN_COVERAGE) {
        this.incomplete.push(d);
      }
    }
    this.available = built.map(([d]) => d).filter((d) => !this.incomplete.includes(d));
    if (!this.available.length) {
      // nada passou no critério: melhor deixar jogar do que bloquear tudo
      this.available = built.map(([d]) => d);
      this.incomplete = [];
    }
    if (!this.available.length) {
      throw new UserError(() => messages().errors.noNotes);
    }

    this.length = songEnd;
    this.duration = Math.max(songEnd, last) + 2.5;
    this.beats = buildBeats(chart, this.duration, this.delay);
    this.bpm = chart.tempos[0].bpm;
  }

  get artist(): string {
    const diffs = this.available.map((d) => messages().html[d]).join(', ');
    return [this.artistName, messages().instrument[this.instrument.key], diffs].filter(Boolean).join(' · ');
  }

  hasDifficulty(d: DifficultyKey): boolean {
    return this.available.includes(d);
  }

  buildChart(diffKey: DifficultyKey): BuiltChart {
    const cached = this._charts[diffKey];
    if (cached) {
      return cached;
    }
    const res = buildNotes(this.chart, this.instrument.key, CHART_DIFFS[diffKey], this.delay);
    if (!res) {
      throw new UserError(() => messages().errors.noDifficulty(messages().html[diffKey]));
    }
    const lanes = Math.min(5, Math.max(DIFFICULTIES[diffKey].lanes, res.maxFret + 1));
    // pularInicio: as notas que ficaram antes do zero são descartadas
    const notes = res.notes.filter((n) => n.time >= 0);
    const start = notes.length ? notes[0].time : 0;
    const end = notes.reduce((latest, note) => Math.max(latest, note.time + note.duration), 0);
    return (this._charts[diffKey] = { lanes, notes, start, end });
  }
}
