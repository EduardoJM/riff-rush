// Parser do formato .chart (Clone Hero / Moonscraper / FeedBack).
//
// Estrutura do arquivo:
//   [Song]       { Resolution = 192, Offset = 0, Name = "…", MusicStream = "song.ogg" … }
//   [SyncTrack]  { 0 = TS 4   |  0 = B 120000 (BPM × 1000)  |  0 = A 123 (âncora, ignorada) }
//   [Events]     { 0 = E "section Intro" }
//   [ExpertSingle], [HardDoubleBass], … {
//       768 = N 0 192   nota: traste 0–4, 5 = forçada, 6 = tap, 7 = aberta; sustain em ticks
//       768 = S 2 1536  frase de star power
//       768 = E solo    eventos locais
//   }

import type { Messages } from '../i18n/pt.ts';
import { messages, UserError } from '../i18n/index.ts';
import type { DifficultyKey } from '../config.ts';

/** Nome da dificuldade como aparece no arquivo. */
export type ChartDiffName = 'Easy' | 'Medium' | 'Hard' | 'Expert';

export const CHART_DIFFS: Readonly<Record<DifficultyKey, ChartDiffName>> = {
  easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert',
};

export interface Instrument {
  /** sufixo da trilha no .chart ("Single", "DoubleBass"…) */
  key: keyof Messages['instrument'];
  stems: string[];
}

/** Nota como está no arquivo, em ticks. */
export interface RawNote {
  tick: number;
  /** traste 0–4, ou nota aberta */
  fret: number | 'open';
  /** sustain (ticks) */
  len: number;
}

/** Frase de star power ("energia" no jogo), em ticks. */
export interface Phrase {
  tick: number;
  len: number;
}

export interface NoteFlags {
  forced?: boolean;
  tap?: boolean;
}

/** Uma dificuldade de um instrumento. */
export interface Track {
  notes: RawNote[];
  phrases: Phrase[];
  /** tick → marcações das notas nesse tick */
  flags: Map<number, NoteFlags>;
}

export interface Tempo {
  tick: number;
  bpm: number;
}

export interface TimeSig {
  tick: number;
  /** batidas por compasso */
  num: number;
  /** figura de cada batida (4 = semínima) */
  den: number;
}

export interface Section {
  tick: number;
  name: string;
}

/** Dados brutos de um .chart ou .mid (ainda em ticks). */
export interface ParsedChart {
  /** campos de [Song] (Name, Artist, Resolution…) */
  meta: Record<string, string>;
  /** ticks por semínima */
  resolution: number;
  /** segundos somados a todas as notas */
  offset: number;
  tempos: Tempo[];
  timeSigs: TimeSig[];
  sections: Section[];
  /** instrumento → dificuldade → trilha */
  tracks: Record<string, Partial<Record<ChartDiffName, Track>>>;
}

/** Nota do jogo, em segundos. */
export interface SongNote {
  time: number;
  /** pista (0 em notas abertas, que ocupam todas) */
  lane: number;
  /** nota aberta: uma barra que atravessa a pista, acertada com qualquer tecla */
  open: boolean;
  /** duração (s); 0 em notas curtas */
  duration: number;
  /** índice da frase de energia, ou null */
  phrase: number | null;
}

export interface Beat {
  time: number;
  /** primeira batida do compasso */
  strong: boolean;
}

// Instrumentos de 5 trastes que o jogo sabe tocar, em ordem de preferência.
export const INSTRUMENTS: readonly Instrument[] = [
  { key: 'Single', stems: ['guitar'] },
  { key: 'DoubleGuitar', stems: ['guitar'] },
  { key: 'DoubleRhythm', stems: ['rhythm'] },
  { key: 'DoubleBass', stems: ['bass', 'rhythm'] },
  { key: 'Keyboard', stems: ['keys'] },
];

const SECTION_RE = /^\[(.+)\]$/;
const EVENT_RE = /^(\d+)\s*=\s*([A-Za-z]+)\s*(.*)$/;
const KV_RE = /^([A-Za-z0-9_]+)\s*=\s*(.*)$/;

/** Decodifica o arquivo respeitando BOM de UTF-8 / UTF-16. */
export function decodeChartText(buffer: ArrayBuffer): string {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xff && b[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(b);
  }
  if (b[0] === 0xfe && b[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(b);
  }
  return new TextDecoder('utf-8').decode(b).replace(/^\uFEFF/, '');
}

const unquote = (s: string): string => s.trim().replace(/^"(.*)"$/, '$1');

/**
 * Lê o texto do .chart e devolve os dados brutos (ainda em ticks).
 * Lança erro se não parecer um .chart.
 */
export function parseChart(text: string): ParsedChart {
  const sections: Record<string, string[]> = {};
  let current: string[] | null = null;
  let inBody = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    const sec = line.match(SECTION_RE);
    if (sec) {
      current = sections[sec[1].trim()] = [];
      inBody = false;
      continue;
    }
    if (line === '{') {
      inBody = true; continue;
    }
    if (line === '}') {
      inBody = false; current = null; continue;
    }
    if (current && inBody) {
      current.push(line);
    }
  }

  if (!sections.Song && !sections.SyncTrack) {
    throw new UserError(() => messages().errors.notChart);
  }

  // [Song]
  const meta: Record<string, string> = {};
  for (const line of sections.Song || []) {
    const m = line.match(KV_RE);
    if (m) {
      meta[m[1]] = unquote(m[2]);
    }
  }
  const resolution = Number(meta.Resolution) || 192;
  const offset = Number(meta.Offset) || 0;

  // [SyncTrack]
  const tempos: Tempo[] = [];
  const timeSigs: TimeSig[] = [];
  for (const line of sections.SyncTrack || []) {
    const m = line.match(EVENT_RE);
    if (!m) {
      continue;
    }
    const tick = Number(m[1]);
    const args = m[3].trim().split(/\s+/).map(Number);
    if (m[2] === 'B' && args[0] > 0) {
      tempos.push({ tick, bpm: args[0] / 1000 });
    } else if (m[2] === 'TS' && args[0] > 0) {
      timeSigs.push({ tick, num: args[0], den: Math.pow(2, Number.isFinite(args[1]) ? args[1] : 2) });
    }
  }
  tempos.sort((a, b) => a.tick - b.tick);
  if (!tempos.length || tempos[0].tick > 0) {
    tempos.unshift({ tick: 0, bpm: tempos[0]?.bpm || 120 });
  }
  timeSigs.sort((a, b) => a.tick - b.tick);
  if (!timeSigs.length || timeSigs[0].tick > 0) {
    timeSigs.unshift({ tick: 0, num: 4, den: 4 });
  }

  // [Events] — seções da música (para referência)
  const sectionsList: Section[] = [];
  for (const line of sections.Events || []) {
    const m = line.match(EVENT_RE);
    if (m && m[2] === 'E') {
      const s = unquote(m[3]).match(/^section\s+(.+)$/);
      if (s) {
        sectionsList.push({ tick: Number(m[1]), name: s[1].replace(/_/g, ' ') });
      }
    }
  }

  // Trilhas de notas: "<Dificuldade><Instrumento>"
  const tracks: ParsedChart['tracks'] = {};
  for (const [name, lines] of Object.entries(sections)) {
    const m = name.match(/^(Easy|Medium|Hard|Expert)(.+)$/);
    if (!m) {
      continue;
    }
    const diff = m[1] as ChartDiffName;
    const notes: RawNote[] = [];
    const phrases: Phrase[] = [];
    const flags = new Map<number, NoteFlags>();
    for (const line of lines) {
      const e = line.match(EVENT_RE);
      if (!e) {
        continue;
      }
      const tick = Number(e[1]);
      const args = e[3].trim().split(/\s+/).map(Number);
      if (e[2] === 'N') {
        const [fret, len = 0] = args;
        if (fret >= 0 && fret <= 4) {
          notes.push({ tick, fret, len });
        } else if (fret === 7) {
          notes.push({ tick, fret: 'open', len });
        } else if (fret === 5 || fret === 6) {
          const f = flags.get(tick) || {};
          f[fret === 5 ? 'forced' : 'tap'] = true;
          flags.set(tick, f);
        }
      } else if (e[2] === 'S' && args[0] === 2) {
        phrases.push({ tick, len: args[1] || 0 });
      }
    }
    if (notes.length) {
      notes.sort((a, b) => a.tick - b.tick);
      phrases.sort((a, b) => a.tick - b.tick);
      (tracks[m[2]] ||= {})[diff] = { notes, phrases, flags };
    }
  }

  return { meta, resolution, offset, tempos, timeSigs, sections: sectionsList, tracks };
}

/** Conversor tick -> segundos usando o mapa de andamentos. */
export function makeTiming(chart: Pick<ParsedChart, 'resolution' | 'tempos'>): (tick: number) => number {
  const { resolution, tempos } = chart;
  const marks: { tick: number; bpm: number; sec: number }[] = [];
  let sec = 0;
  for (let i = 0; i < tempos.length; i++) {
    if (i > 0) {
      const prev = tempos[i - 1];
      sec += ((tempos[i].tick - prev.tick) / resolution) * (60 / prev.bpm);
    }
    marks.push({ tick: tempos[i].tick, bpm: tempos[i].bpm, sec });
  }
  return (tick: number): number => {
    let lo = 0, hi = marks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (marks[mid].tick <= tick) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    const m = marks[lo];
    return m.sec + ((tick - m.tick) / resolution) * (60 / m.bpm);
  };
}

/** Escolhe o instrumento a usar: o primeiro da lista de preferência presente no arquivo. */
export function pickInstrument(chart: ParsedChart): Instrument | null {
  return INSTRUMENTS.find((i) => chart.tracks[i.key]) || null;
}

/**
 * Converte uma trilha (instrumento + dificuldade) em notas do jogo, em segundos.
 * Notas abertas (sem traste) viram notas com `open`, que ocupam todas as pistas.
 */
export function buildNotes(
  chart: ParsedChart,
  instrumentKey: string,
  chartDiff: ChartDiffName,
  extraOffset = 0,
): { notes: SongNote[]; maxFret: number } | null {
  const track = chart.tracks[instrumentKey]?.[chartDiff];
  if (!track) {
    return null;
  }
  const toSec = makeTiming(chart);
  const shift = chart.offset + extraOffset;

  // o fim da frase é exclusivo, como no Clone Hero/YARG: com duas frases
  // encostadas, a nota da fronteira é da segunda. Frase de tamanho 0 vale só
  // para a nota no próprio tick.
  const phraseOf = (tick: number): number | null => {
    for (let i = 0; i < track.phrases.length; i++) {
      const phrase = track.phrases[i];
      if (tick >= phrase.tick && (tick < phrase.tick + phrase.len || tick === phrase.tick)) {
        return i;
      }
      if (phrase.tick > tick) {
        break;
      }
    }
    return null;
  };

  let maxFret = 0;
  const notes: SongNote[] = [];
  for (const rawNote of track.notes) {
    const open = rawNote.fret === 'open';
    const lane = rawNote.fret === 'open' ? 0 : rawNote.fret;
    if (!open) {
      maxFret = Math.max(maxFret, lane);
    }
    const time = toSec(rawNote.tick) + shift;
    // sustains muito curtos (menos de 1/4 de tempo) viram notas normais
    const duration = rawNote.len > chart.resolution / 4 ? toSec(rawNote.tick + rawNote.len) + shift - time : 0;
    notes.push({ time, lane, open, duration, phrase: phraseOf(rawNote.tick) });
  }
  // dois N iguais no mesmo tick (arquivo malformado): mantém um só
  const sameNote = (first: SongNote, second: SongNote): boolean =>
    first.time === second.time && first.lane === second.lane && first.open === second.open;
  notes.sort((first, second) => first.time - second.time || first.lane - second.lane || Number(first.open) - Number(second.open));
  const unique = notes.filter((note, i) => i === 0 || !sameNote(note, notes[i - 1]));
  return { notes: unique, maxFret };
}

/** Linhas de batida (uma por tempo, forte no início de cada compasso). */
export function buildBeats(chart: ParsedChart, untilSec: number, extraOffset = 0): Beat[] {
  const toSec = makeTiming(chart);
  const shift = chart.offset + extraOffset;
  const { resolution, timeSigs } = chart;
  const beats: Beat[] = [];
  for (let i = 0; i < timeSigs.length; i++) {
    const ts = timeSigs[i];
    const end = timeSigs[i + 1]?.tick ?? Infinity;
    const beatTicks = resolution * (4 / ts.den);
    let k = 0;
    for (let tick = ts.tick; tick < end; tick += beatTicks, k++) {
      const time = toSec(tick) + shift;
      if (time > untilSec) {
        return beats;
      }
      beats.push({ time, strong: k % ts.num === 0 });
    }
  }
  return beats;
}

/** song.ini: [song] name = … artist = … delay = … */
export function parseIni(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.trim().match(/^([^=;#[]+?)\s*=\s*(.*)$/);
    if (m) {
      out[m[1].toLowerCase()] = m[2].trim();
    }
  }
  return out;
}
