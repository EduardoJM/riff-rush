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
export type ChartDifficultyName = 'Easy' | 'Medium' | 'Hard' | 'Expert';

export const CHART_DIFFICULTIES: Readonly<Record<DifficultyKey, ChartDifficultyName>> = {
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
  length: number;
}

/** Frase de star power ("energia" no jogo), em ticks. */
export interface Phrase {
  tick: number;
  length: number;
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

export interface TimeSignature {
  tick: number;
  /** batidas por compasso */
  numerator: number;
  /** figura de cada batida (4 = semínima) */
  denominator: number;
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
  timeSignatures: TimeSignature[];
  sections: Section[];
  /** instrumento → dificuldade → trilha */
  tracks: Record<string, Partial<Record<ChartDifficultyName, Track>>>;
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

const SECTION_PATTERN = /^\[(.+)\]$/;
const EVENT_PATTERN = /^(\d+)\s*=\s*([A-Za-z]+)\s*(.*)$/;
const KEY_VALUE_PATTERN = /^([A-Za-z0-9_]+)\s*=\s*(.*)$/;

/** Decodifica o arquivo respeitando BOM de UTF-8 / UTF-16. */
export function decodeChartText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

const unquote = (value: string): string => value.trim().replace(/^"(.*)"$/, '$1');

/**
 * Lê o texto do .chart e devolve os dados brutos (ainda em ticks).
 * Lança erro se não parecer um .chart.
 */
export function parseChart(text: string): ParsedChart {
  const sections: Record<string, string[]> = {};
  let current: string[] | null = null;
  let inBody = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const sectionHeader = line.match(SECTION_PATTERN);
    if (sectionHeader) {
      current = sections[sectionHeader[1].trim()] = [];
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
    const match = line.match(KEY_VALUE_PATTERN);
    if (match) {
      meta[match[1]] = unquote(match[2]);
    }
  }
  const resolution = Number(meta.Resolution) || 192;
  const offset = Number(meta.Offset) || 0;

  // [SyncTrack]
  const tempos: Tempo[] = [];
  const timeSignatures: TimeSignature[] = [];
  for (const line of sections.SyncTrack || []) {
    const match = line.match(EVENT_PATTERN);
    if (!match) {
      continue;
    }
    const tick = Number(match[1]);
    const values = match[3].trim().split(/\s+/).map(Number);
    if (match[2] === 'B' && values[0] > 0) {
      tempos.push({ tick, bpm: values[0] / 1000 });
    } else if (match[2] === 'TS' && values[0] > 0) {
      timeSignatures.push({ tick, numerator: values[0], denominator: Math.pow(2, Number.isFinite(values[1]) ? values[1] : 2) });
    }
  }
  tempos.sort((first, second) => first.tick - second.tick);
  if (!tempos.length || tempos[0].tick > 0) {
    tempos.unshift({ tick: 0, bpm: tempos[0]?.bpm || 120 });
  }
  timeSignatures.sort((first, second) => first.tick - second.tick);
  if (!timeSignatures.length || timeSignatures[0].tick > 0) {
    timeSignatures.unshift({ tick: 0, numerator: 4, denominator: 4 });
  }

  // [Events] — seções da música (para referência)
  const sectionsList: Section[] = [];
  for (const line of sections.Events || []) {
    const match = line.match(EVENT_PATTERN);
    if (match && match[2] === 'E') {
      const section = unquote(match[3]).match(/^section\s+(.+)$/);
      if (section) {
        sectionsList.push({ tick: Number(match[1]), name: section[1].replace(/_/g, ' ') });
      }
    }
  }

  // Trilhas de notas: "<Dificuldade><Instrumento>"
  const tracks: ParsedChart['tracks'] = {};
  for (const [name, lines] of Object.entries(sections)) {
    const trackName = name.match(/^(Easy|Medium|Hard|Expert)(.+)$/);
    if (!trackName) {
      continue;
    }
    const difficulty = trackName[1] as ChartDifficultyName;
    const notes: RawNote[] = [];
    const phrases: Phrase[] = [];
    const flags = new Map<number, NoteFlags>();
    for (const line of lines) {
      const event = line.match(EVENT_PATTERN);
      if (!event) {
        continue;
      }
      const tick = Number(event[1]);
      const values = event[3].trim().split(/\s+/).map(Number);
      if (event[2] === 'N') {
        const [fret, length = 0] = values;
        if (fret >= 0 && fret <= 4) {
          notes.push({ tick, fret, length });
        } else if (fret === 7) {
          notes.push({ tick, fret: 'open', length });
        } else if (fret === 5 || fret === 6) {
          const noteFlags = flags.get(tick) || {};
          noteFlags[fret === 5 ? 'forced' : 'tap'] = true;
          flags.set(tick, noteFlags);
        }
      } else if (event[2] === 'S' && values[0] === 2) {
        phrases.push({ tick, length: values[1] || 0 });
      }
    }
    if (notes.length) {
      notes.sort((first, second) => first.tick - second.tick);
      phrases.sort((first, second) => first.tick - second.tick);
      (tracks[trackName[2]] ||= {})[difficulty] = { notes, phrases, flags };
    }
  }

  return { meta, resolution, offset, tempos, timeSignatures, sections: sectionsList, tracks };
}

/** Conversor tick -> segundos usando o mapa de andamentos. */
export function makeTiming(chart: Pick<ParsedChart, 'resolution' | 'tempos'>): (tick: number) => number {
  const { resolution, tempos } = chart;
  const marks: { tick: number; bpm: number; seconds: number }[] = [];
  let seconds = 0;
  for (let i = 0; i < tempos.length; i++) {
    if (i > 0) {
      const previous = tempos[i - 1];
      seconds += ((tempos[i].tick - previous.tick) / resolution) * (60 / previous.bpm);
    }
    marks.push({ tick: tempos[i].tick, bpm: tempos[i].bpm, seconds });
  }
  return (tick: number): number => {
    let low = 0, high = marks.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (marks[middle].tick <= tick) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const mark = marks[low];
    return mark.seconds + ((tick - mark.tick) / resolution) * (60 / mark.bpm);
  };
}

/** Escolhe o instrumento a usar: o primeiro da lista de preferência presente no arquivo. */
export function pickInstrument(chart: ParsedChart): Instrument | null {
  return INSTRUMENTS.find((instrument) => chart.tracks[instrument.key]) || null;
}

/**
 * Converte uma trilha (instrumento + dificuldade) em notas do jogo, em segundos.
 * Notas abertas (sem traste) viram notas com `open`, que ocupam todas as pistas.
 */
export function buildNotes(
  chart: ParsedChart,
  instrumentKey: string,
  chartDifficulty: ChartDifficultyName,
  extraOffset = 0,
): { notes: SongNote[]; maxFret: number } | null {
  const track = chart.tracks[instrumentKey]?.[chartDifficulty];
  if (!track) {
    return null;
  }
  const toSeconds = makeTiming(chart);
  const shift = chart.offset + extraOffset;

  // o fim da frase é exclusivo, como no Clone Hero/YARG: com duas frases
  // encostadas, a nota da fronteira é da segunda. Frase de tamanho 0 vale só
  // para a nota no próprio tick.
  const phraseOf = (tick: number): number | null => {
    for (let i = 0; i < track.phrases.length; i++) {
      const phrase = track.phrases[i];
      if (tick >= phrase.tick && (tick < phrase.tick + phrase.length || tick === phrase.tick)) {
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
    const time = toSeconds(rawNote.tick) + shift;
    // sustains muito curtos (menos de 1/4 de tempo) viram notas normais
    const duration = rawNote.length > chart.resolution / 4 ? toSeconds(rawNote.tick + rawNote.length) + shift - time : 0;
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
export function buildBeats(chart: ParsedChart, untilSeconds: number, extraOffset = 0): Beat[] {
  const toSeconds = makeTiming(chart);
  const shift = chart.offset + extraOffset;
  const { resolution, timeSignatures } = chart;
  const beats: Beat[] = [];
  for (let i = 0; i < timeSignatures.length; i++) {
    const timeSignature = timeSignatures[i];
    const end = timeSignatures[i + 1]?.tick ?? Infinity;
    const beatTicks = resolution * (4 / timeSignature.denominator);
    let beatIndex = 0;
    for (let tick = timeSignature.tick; tick < end; tick += beatTicks, beatIndex++) {
      const time = toSeconds(tick) + shift;
      if (time > untilSeconds) {
        return beats;
      }
      beats.push({ time, strong: beatIndex % timeSignature.numerator === 0 });
    }
  }
  return beats;
}

/** song.ini: [song] name = … artist = … delay = … */
export function parseIni(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^([^=;#[]+?)\s*=\s*(.*)$/);
    if (match) {
      fields[match[1].toLowerCase()] = match[2].trim();
    }
  }
  return fields;
}
