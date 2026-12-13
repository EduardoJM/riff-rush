// Música vinda de um .chart ou notes.mid do Clone Hero. Só notas e tempo: o som vem do
// vídeo do YouTube.

import { CHART_DIFFS, pickInstrument, buildNotes, buildBeats } from './parseChart.js';
import { DIFFICULTIES } from '../config.js';

// Uma dificuldade cujas notas cobrem menos que isso da música é tratada como
// inacabada (comum: charters que só terminaram o Expert e deixaram restos nas
// outras dificuldades).
const MIN_COVERAGE = 0.4;

export class ChartSong {
  /**
   * @param {object} o
   * @param {ReturnType<import('./parseChart.js').parseChart>} o.chart
   * @param {Record<string,string>} [o.ini]  song.ini
   * @param {string} [o.fallbackName]
   * @param {{id?:string, title?:string, artist?:string, year?:string|number, skip?:number}} [o.info]
   *   dados da lista de músicas (songs.json), que têm prioridade sobre o chart.
   *   skip: segundos a adiantar as notas (e o compasso); as que ficariam antes do zero
   *   são descartadas. O vídeo não muda
   */
  constructor({ chart, ini = {}, fallbackName, info = {} }) {
    this.chart = chart;
    this.instrument = pickInstrument(chart);
    if (!this.instrument) {
      throw new Error('O chart não tem trilha de guitarra, baixo ou teclado de 5 trastes (bateria não é suportada).');
    }
    this.skip = Math.max(0, Number(info.skip) || 0);
    // song.ini: positivo atrasa as notas; pularInicio adianta
    this.delay = (Number(ini.delay) || 0) / 1000 - this.skip;

    this.title = info.title || ini.name || chart.meta.Name || fallbackName || 'Sem nome';
    this.artistName = info.artist || ini.artist || chart.meta.Artist || '';
    this.year = info.year || ini.year || '';
    this.charter = ini.charter || ini.frets || chart.meta.Charter || '';
    this.id = info.id || `chart:${this.artistName} - ${this.title}`;

    const track = chart.tracks[this.instrument.key];
    this.available = Object.keys(CHART_DIFFS).filter((k) => track[CHART_DIFFS[k]]);

    this._charts = {};
    const built = this.available.map((d) => [d, this.buildChart(d)]).filter(([, c]) => c.notes.length);
    const first = Math.min(...built.map(([, c]) => c.start));
    const last = Math.max(...built.map(([, c]) => c.end));
    const iniLength = Number(ini.song_length) / 1000 - this.skip;
    // tamanho da música: o do song.ini, se houver; senão, até a última nota
    const songEnd = iniLength > 0 ? iniLength : last;
    const span = Math.max(1, Math.min(songEnd, last) - first);

    this.incomplete = [];
    for (const [d, c] of built) {
      const covered = Math.min(c.end, songEnd) - Math.max(c.start, first);
      if (covered / span < MIN_COVERAGE) this.incomplete.push(d);
    }
    this.available = built.map(([d]) => d).filter((d) => !this.incomplete.includes(d));
    if (!this.available.length) {
      // nada passou no critério: melhor deixar jogar do que bloquear tudo
      this.available = built.map(([d]) => d);
      this.incomplete = [];
    }
    if (!this.available.length) throw new Error('O chart não tem notas.');

    this.length = songEnd;
    this.duration = Math.max(songEnd, last) + 2.5;
    this.beats = buildBeats(chart, this.duration, this.delay);
    this.bpm = chart.tempos[0].bpm;
  }

  get artist() {
    const diffs = this.available.map((d) => DIFFICULTIES[d].label).join(', ');
    return [this.artistName, this.instrument.label, diffs].filter(Boolean).join(' · ');
  }

  hasDifficulty(d) {
    return this.available.includes(d);
  }

  buildChart(diffKey) {
    if (this._charts[diffKey]) return this._charts[diffKey];
    const res = buildNotes(this.chart, this.instrument.key, CHART_DIFFS[diffKey], this.delay);
    if (!res) throw new Error(`Este chart não tem a dificuldade ${DIFFICULTIES[diffKey].label}.`);
    const lanes = Math.min(5, Math.max(DIFFICULTIES[diffKey].lanes, res.maxFret + 1));
    // pularInicio: as notas que ficaram antes do zero são descartadas
    const notes = res.notes.filter((n) => n.time >= 0);
    const start = notes.length ? notes[0].time : 0;
    const end = notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0);
    return (this._charts[diffKey] = { lanes, notes, skippedOpen: res.skippedOpen, start, end });
  }
}
