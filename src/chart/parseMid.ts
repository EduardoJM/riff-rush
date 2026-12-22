// Parser do formato notes.mid (Clone Hero / Rock Band / Phase Shift).
//
// Devolve a mesma estrutura que parseChart(), então o resto do jogo não precisa
// saber de onde o chart veio.
//
// Estrutura do arquivo (MIDI tipo 1):
//   trilha 0            mapa de andamentos (meta 0x51) e fórmulas de compasso (0x58)
//   "EVENTS"            textos "[section Intro]" / "[prc_intro]"
//   "PART GUITAR" etc.  notas por dificuldade:
//       Easy 60–64, Medium 72–76, Hard 84–88, Expert 96–100   (verde → laranja)
//       nota base − 1 (59/71/83/95) = aberta com [ENHANCED_OPENS]
//       base + 5 / + 6 = HOPO / strum forçado, 104 = tap, 116 = star power
//       SysEx "PS" (F0 50 53 00 00 <dif> <tipo> <liga> F7): tipo 1 = notas
//       abertas, tipo 4 = tap; dif 0–3 ou 0xFF (todas)

import { messages, UserError } from '../i18n/index.ts';
import type { ChartDifficultyName, NoteFlags, ParsedChart, Phrase, RawNote, Section, Tempo, TimeSignature, Track } from './parseChart.ts';

/** Evento de uma trilha MIDI, com tick absoluto. */
type MidiEvent =
  | { tick: number; kind: 'meta'; type: number; data: Uint8Array }
  | { tick: number; kind: 'sysex'; data: Uint8Array }
  | { tick: number; kind: 'on' | 'off'; note: number };

/** Nota MIDI com duração (note on + note off). */
interface MidiNote {
  tick: number;
  note: number;
  length: number;
}

/** Intervalo [início, fim) em ticks. */
type Range = [number, number];

const DIFFICULTY_BASE_NOTE: Readonly<Record<ChartDifficultyName, number>> = { Easy: 60, Medium: 72, Hard: 84, Expert: 96 };
const DIFFICULTY_BY_INDEX: readonly ChartDifficultyName[] = ['Easy', 'Medium', 'Hard', 'Expert'];
const STAR_POWER_NOTE = 116;
const TAP_NOTE = 104;

// nome da trilha no .mid → chave usada pelo .chart (ver INSTRUMENTS em parseChart.ts)
const TRACK_KEYS: Readonly<Record<string, string>> = {
  'PART GUITAR': 'Single',
  'T1 GEMS': 'Single', // charts muito antigos
  'PART GUITAR COOP': 'DoubleGuitar',
  'PART RHYTHM': 'DoubleRhythm',
  'PART BASS': 'DoubleBass',
  'PART KEYS': 'Keyboard',
};

/** Leitor sequencial de bytes. */
class Reader {
  readonly bytes: Uint8Array;
  /** posição atual */
  position = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  get done(): boolean { return this.position >= this.bytes.length; }
  readUint8(): number {
    if (this.position >= this.bytes.length) {
      throw new UserError(() => messages().errors.midEnd);
    }
    return this.bytes[this.position++];
  }
  readUint16(): number { return (this.readUint8() << 8) | this.readUint8(); }
  readUint32(): number {
    return ((this.readUint8() << 24) | (this.readUint8() << 16) | (this.readUint8() << 8) | this.readUint8()) >>> 0;
  }
  readString(length: number): string { return String.fromCharCode(...this.readBytes(length)); }
  readBytes(length: number): Uint8Array {
    if (this.position + length > this.bytes.length) {
      throw new UserError(() => messages().errors.midEnd);
    }
    const slice = this.bytes.subarray(this.position, this.position + length);
    this.position += length;
    return slice;
  }
  /** Número de tamanho variável (7 bits por byte). */
  readVariableLength(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.readUint8();
      value = (value << 7) | (byte & 0x7f);
      if (!(byte & 0x80)) {
        return value;
      }
    }
    throw new UserError(() => messages().errors.midVarLength);
  }
}

const decodeText = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes).replace(/\0+$/, '');

/** Lê os eventos de uma trilha, com tick absoluto. */
function readTrack(reader: Reader): MidiEvent[] {
  const events: MidiEvent[] = [];
  let tick = 0;
  let status = 0;
  while (!reader.done) {
    tick += reader.readVariableLength();
    const byte = reader.readUint8();
    if (byte === 0xff) {
      const type = reader.readUint8();
      const data = reader.readBytes(reader.readVariableLength());
      if (type === 0x2f) {
        break;
      } // fim da trilha
      events.push({ tick, kind: 'meta', type, data });
      continue;
    }
    if (byte === 0xf0 || byte === 0xf7) {
      events.push({ tick, kind: 'sysex', data: reader.readBytes(reader.readVariableLength()) });
      continue;
    }
    // running status: o byte de status pode ser omitido e repetir o anterior
    let firstData: number;
    if (byte & 0x80) {
      status = byte;
      firstData = reader.readUint8();
    } else {
      if (!status) {
        throw new UserError(() => messages().errors.midNoStatus);
      }
      firstData = byte;
    }
    const command = status & 0xf0;
    const secondData = command === 0xc0 || command === 0xd0 ? 0 : reader.readUint8();
    if (command === 0x90 && secondData > 0) {
      events.push({ tick, kind: 'on', note: firstData });
    } else if (command === 0x80 || command === 0x90) {
      events.push({ tick, kind: 'off', note: firstData });
    }
  }
  return events;
}

/** Junta note on/off em notas com duração. */
function pairNotes(events: MidiEvent[]): MidiNote[] {
  const openNotes = new Map<number, number[]>(); // nota → pilha de ticks de início
  const paired: MidiNote[] = [];
  for (const event of events) {
    if (event.kind === 'on') {
      let starts = openNotes.get(event.note);
      if (!starts) {
        starts = [];
        openNotes.set(event.note, starts);
      }
      starts.push(event.tick);
    } else if (event.kind === 'off') {
      const starts = openNotes.get(event.note);
      const tick = starts?.shift();
      if (tick !== undefined) {
        paired.push({ tick, note: event.note, length: event.tick - tick });
      }
    }
  }
  // note on sem note off: vira nota sem duração
  for (const [note, starts] of openNotes) {
    for (const tick of starts) {
      paired.push({ tick, note, length: 0 });
    }
  }
  return paired.sort((first, second) => first.tick - second.tick || first.note - second.note);
}

/** Intervalos [início, fim) ligados por SysEx "PS" de um tipo, por dificuldade. */
function sysexRanges(events: MidiEvent[], wantType: number): Record<ChartDifficultyName, Range[]> {
  const ranges: Record<ChartDifficultyName, Range[]> = { Easy: [], Medium: [], Hard: [], Expert: [] };
  const startedAt: Partial<Record<ChartDifficultyName, number | null>> = {};
  for (const event of events) {
    if (event.kind !== 'sysex') {
      continue;
    }
    const data = event.data;
    // F0 já foi consumido: 50 53 00 00 <dif> <tipo> <liga> F7
    if (data.length < 7 || data[0] !== 0x50 || data[1] !== 0x53 || data[2] !== 0x00 || data[3] !== 0x00) {
      continue;
    }
    if (data[5] !== wantType) {
      continue;
    }
    const difficulties = data[4] === 0xff ? DIFFICULTY_BY_INDEX : [DIFFICULTY_BY_INDEX[data[4]]].filter(Boolean);
    for (const difficulty of difficulties) {
      if (data[6]) {
        startedAt[difficulty] ??= event.tick;
      } else {
        const start = startedAt[difficulty];
        if (start != null) {
          ranges[difficulty].push([start, event.tick]);
          startedAt[difficulty] = null;
        }
      }
    }
  }
  for (const difficulty of DIFFICULTY_BY_INDEX) {
    const start = startedAt[difficulty];
    if (start != null) {
      ranges[difficulty].push([start, Infinity]);
    }
  }
  return ranges;
}

const inRanges = (ranges: Range[], tick: number): boolean => ranges.some(([start, end]) => tick >= start && tick < end);

/** Converte uma trilha de instrumento nas trilhas por dificuldade do .chart. */
function buildInstrument(events: MidiEvent[]): Partial<Record<ChartDifficultyName, Track>> {
  const notes = pairNotes(events);
  const openRanges = sysexRanges(events, 1);
  const tapRanges = sysexRanges(events, 4);
  const phrases: Phrase[] = notes.filter((note) => note.note === STAR_POWER_NOTE).map((note) => ({ tick: note.tick, length: note.length }));
  const tapNotes = notes.filter((note) => note.note === TAP_NOTE);

  const byDifficulty: Partial<Record<ChartDifficultyName, Track>> = {};
  for (const difficulty of DIFFICULTY_BY_INDEX) {
    const base = DIFFICULTY_BASE_NOTE[difficulty];
    const list: RawNote[] = [];
    const flags = new Map<number, NoteFlags>();
    for (const note of notes) {
      const fretOffset = note.note - base;
      if (fretOffset >= 0 && fretOffset <= 4) {
        // verde dentro de um trecho de notas abertas (SysEx) vira aberta
        const fret = fretOffset === 0 && inRanges(openRanges[difficulty], note.tick) ? 'open' : fretOffset;
        list.push({ tick: note.tick, fret, length: note.length });
      } else if (fretOffset === -1) {
        list.push({ tick: note.tick, fret: 'open', length: note.length }); // [ENHANCED_OPENS]
      } else if (fretOffset === 5 || fretOffset === 6) {
        const noteFlags = flags.get(note.tick) || {};
        noteFlags.forced = true;
        flags.set(note.tick, noteFlags);
      }
    }
    if (!list.length) {
      continue;
    }
    for (const listed of list) {
      const tap = inRanges(tapRanges[difficulty], listed.tick) || tapNotes.some((tapNote) => listed.tick >= tapNote.tick && listed.tick < tapNote.tick + Math.max(1, tapNote.length));
      if (tap) {
        flags.set(listed.tick, { ...flags.get(listed.tick), tap: true });
      }
    }
    // acordes têm um só sustain no .chart; no .mid cada nota tem o seu: mantém como está
    byDifficulty[difficulty] = { notes: list, phrases, flags };
  }
  return byDifficulty;
}

/** O arquivo começa com "MThd"? */
export function isMidi(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return bytes.length === 4 && bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64;
}

/**
 * Lê um notes.mid e devolve os dados brutos (em ticks), no mesmo formato de
 * parseChart(). Lança erro se não for um MIDI válido.
 */
export function parseMid(buffer: ArrayBuffer): ParsedChart {
  const reader = new Reader(new Uint8Array(buffer));
  if (reader.bytes.length < 14 || reader.readString(4) !== 'MThd') {
    throw new UserError(() => messages().errors.notMid);
  }
  const headerLength = reader.readUint32();
  const format = reader.readUint16();
  const trackCount = reader.readUint16();
  const division = reader.readUint16();
  reader.readBytes(headerLength - 6);
  if (division & 0x8000) {
    throw new UserError(() => messages().errors.midSmpte);
  }
  if (format === 2) {
    throw new UserError(() => messages().errors.midType2);
  }
  const resolution = division || 480;

  const tracks: { name: string; events: MidiEvent[] }[] = [];
  for (let i = 0; i < trackCount && !reader.done; i++) {
    const chunkType = reader.readString(4);
    const chunkLength = reader.readUint32();
    const body = reader.readBytes(chunkLength);
    if (chunkType !== 'MTrk') {
      continue;
    } // bloco desconhecido: ignora
    const events = readTrack(new Reader(body));
    const nameEvent = events.find((event) => event.kind === 'meta' && event.type === 0x03);
    // (find não estreita o tipo da união sozinho)
    const nameData = nameEvent?.kind === 'meta' ? nameEvent.data : null;
    tracks.push({ name: nameData ? decodeText(nameData).trim() : '', events });
  }
  if (!tracks.length) {
    throw new UserError(() => messages().errors.midNoTracks);
  }

  // andamentos e compassos: normalmente na trilha 0, mas aceita de qualquer uma
  const tempos: Tempo[] = [];
  const timeSignatures: TimeSignature[] = [];
  for (const track of tracks) {
    if (TRACK_KEYS[track.name.toUpperCase()]) {
      continue;
    }
    for (const event of track.events) {
      if (event.kind !== 'meta') {
        continue;
      }
      if (event.type === 0x51 && event.data.length >= 3) {
        const microsecondsPerBeat = (event.data[0] << 16) | (event.data[1] << 8) | event.data[2];
        if (microsecondsPerBeat > 0) {
          tempos.push({ tick: event.tick, bpm: 60e6 / microsecondsPerBeat });
        }
      } else if (event.type === 0x58 && event.data.length >= 2 && event.data[0] > 0) {
        timeSignatures.push({ tick: event.tick, numerator: event.data[0], denominator: Math.pow(2, event.data[1]) });
      }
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

  // seções da música (trilha EVENTS)
  const sections: Section[] = [];
  const eventsTrack = tracks.find((track) => track.name.toUpperCase() === 'EVENTS');
  for (const event of eventsTrack?.events || []) {
    if (event.kind !== 'meta' || (event.type !== 0x01 && event.type !== 0x06)) {
      continue;
    }
    const text = decodeText(event.data).trim().replace(/^\[(.*)\]$/, '$1');
    const match = text.match(/^(?:section|prc)[ _](.+)$/);
    if (match) {
      sections.push({ tick: event.tick, name: match[1].replace(/_/g, ' ') });
    }
  }

  const instruments: ParsedChart['tracks'] = {};
  for (const track of tracks) {
    const key = TRACK_KEYS[track.name.toUpperCase()];
    if (!key || instruments[key]) {
      continue;
    }
    const difficulties = buildInstrument(track.events);
    if (Object.keys(difficulties).length) {
      instruments[key] = difficulties;
    }
  }

  // o .mid não tem [Song]: nome, artista e offset vêm do song.ini
  // (o nome da trilha 0 costuma ser lixo, como "wewillrockyou1")
  return { meta: {}, resolution, offset: 0, tempos, timeSignatures, sections, tracks: instruments };
}
