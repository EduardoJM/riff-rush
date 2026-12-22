// Música vinda de um .chart ou notes.mid do Clone Hero. Só notas e tempo: o som vem do
// vídeo do YouTube.

import { messages, UserError } from '../i18n/index.ts';
import { CHART_DIFFICULTIES, pickInstrument, buildNotes, buildBeats } from './parseChart.ts';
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
    this.available = (Object.keys(CHART_DIFFICULTIES) as DifficultyKey[]).filter((difficulty) => track[CHART_DIFFICULTIES[difficulty]]);

    const built = this.available
      .map((difficulty): [DifficultyKey, BuiltChart] => [difficulty, this.buildChart(difficulty)])
      .filter(([, builtChart]) => builtChart.notes.length);
    const first = Math.min(...built.map(([, builtChart]) => builtChart.start));
    const last = Math.max(...built.map(([, builtChart]) => builtChart.end));
    const iniLength = Number(ini.song_length) / 1000 - this.skip;
    // tamanho da música: o do song.ini, se houver; senão, até a última nota
    const songEnd = iniLength > 0 ? iniLength : last;
    const span = Math.max(1, Math.min(songEnd, last) - first);

    this.incomplete = [];
    for (const [difficulty, builtChart] of built) {
      const covered = Math.min(builtChart.end, songEnd) - Math.max(builtChart.start, first);
      if (covered / span < MIN_COVERAGE) {
        this.incomplete.push(difficulty);
      }
    }
    this.available = built.map(([difficulty]) => difficulty).filter((difficulty) => !this.incomplete.includes(difficulty));
    if (!this.available.length) {
      // nada passou no critério: melhor deixar jogar do que bloquear tudo
      this.available = built.map(([difficulty]) => difficulty);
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
    const difficulties = this.available.map((difficulty) => messages().html[difficulty]).join(', ');
    return [this.artistName, messages().instrument[this.instrument.key], difficulties].filter(Boolean).join(' · ');
  }

  hasDifficulty(difficulty: DifficultyKey): boolean {
    return this.available.includes(difficulty);
  }

  buildChart(difficulty: DifficultyKey): BuiltChart {
    const cached = this._charts[difficulty];
    if (cached) {
      return cached;
    }
    const result = buildNotes(this.chart, this.instrument.key, CHART_DIFFICULTIES[difficulty], this.delay);
    if (!result) {
      throw new UserError(() => messages().errors.noDifficulty(messages().html[difficulty]));
    }
    const lanes = Math.min(5, Math.max(DIFFICULTIES[difficulty].lanes, result.maxFret + 1));
    // pularInicio: as notas que ficaram antes do zero são descartadas
    const notes = result.notes.filter((note) => note.time >= 0);
    const start = notes.length ? notes[0].time : 0;
    const end = notes.reduce((latest, note) => Math.max(latest, note.time + note.duration), 0);
    return (this._charts[difficulty] = { lanes, notes, start, end });
  }
}
