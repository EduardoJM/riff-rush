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
import type { ChartDiffName, NoteFlags, ParsedChart, Phrase, RawNote, Section, Tempo, TimeSig, Track } from './parseChart.ts';

/** Evento de uma trilha MIDI, com tick absoluto. */
type MidiEvent =
  | { tick: number; kind: 'meta'; type: number; data: Uint8Array }
  | { tick: number; kind: 'sysex'; data: Uint8Array }
  | { tick: number; kind: 'on' | 'off'; note: number };

/** Nota MIDI com duração (note on + note off). */
interface MidiNote {
  tick: number;
  note: number;
  len: number;
}

/** Intervalo [início, fim) em ticks. */
type Range = [number, number];

const DIFF_BASE: Readonly<Record<ChartDiffName, number>> = { Easy: 60, Medium: 72, Hard: 84, Expert: 96 };
const DIFF_BY_INDEX: readonly ChartDiffName[] = ['Easy', 'Medium', 'Hard', 'Expert'];
const STAR_POWER = 116;
const TAP = 104;

// nome da trilha no .mid → chave usada pelo .chart (ver INSTRUMENTS em parseChart.js)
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
  /** bytes */
  readonly b: Uint8Array;
  /** posição atual */
  p = 0;

  constructor(bytes: Uint8Array) {
    this.b = bytes;
  }
  get done(): boolean { return this.p >= this.b.length; }
  u8(): number {
    if (this.p >= this.b.length) {
      throw new UserError(() => messages().errors.midEnd);
    }
    return this.b[this.p++];
  }
  u16(): number { return (this.u8() << 8) | this.u8(); }
  u32(): number { return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0; }
  str(n: number): string { return String.fromCharCode(...this.bytes(n)); }
  bytes(n: number): Uint8Array {
    if (this.p + n > this.b.length) {
      throw new UserError(() => messages().errors.midEnd);
    }
    const out = this.b.subarray(this.p, this.p + n);
    this.p += n;
    return out;
  }
  /** Número de tamanho variável (7 bits por byte). */
  vlq(): number {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const c = this.u8();
      v = (v << 7) | (c & 0x7f);
      if (!(c & 0x80)) {
        return v;
      }
    }
    throw new UserError(() => messages().errors.midVarLength);
  }
}

const decodeText = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes).replace(/\0+$/, '');

/** Lê os eventos de uma trilha, com tick absoluto. */
function readTrack(r: Reader): MidiEvent[] {
  const events: MidiEvent[] = [];
  let tick = 0;
  let status = 0;
  while (!r.done) {
    tick += r.vlq();
    const b = r.u8();
    if (b === 0xff) {
      const type = r.u8();
      const data = r.bytes(r.vlq());
      if (type === 0x2f) {
        break;
      } // fim da trilha
      events.push({ tick, kind: 'meta', type, data });
      continue;
    }
    if (b === 0xf0 || b === 0xf7) {
      events.push({ tick, kind: 'sysex', data: r.bytes(r.vlq()) });
      continue;
    }
    // running status: o byte de status pode ser omitido e repetir o anterior
    let d1: number;
    if (b & 0x80) {
      status = b;
      d1 = r.u8();
    } else {
      if (!status) {
        throw new UserError(() => messages().errors.midNoStatus);
      }
      d1 = b;
    }
    const cmd = status & 0xf0;
    const d2 = cmd === 0xc0 || cmd === 0xd0 ? 0 : r.u8();
    if (cmd === 0x90 && d2 > 0) {
      events.push({ tick, kind: 'on', note: d1 });
    } else if (cmd === 0x80 || cmd === 0x90) {
      events.push({ tick, kind: 'off', note: d1 });
    }
  }
  return events;
}

/** Junta note on/off em notas com duração. */
function pairNotes(events: MidiEvent[]): MidiNote[] {
  const open = new Map<number, number[]>(); // nota → pilha de ticks de início
  const out: MidiNote[] = [];
  for (const e of events) {
    if (e.kind === 'on') {
      let starts = open.get(e.note);
      if (!starts) {
        starts = [];
        open.set(e.note, starts);
      }
      starts.push(e.tick);
    } else if (e.kind === 'off') {
      const starts = open.get(e.note);
      const tick = starts?.shift();
      if (tick !== undefined) {
        out.push({ tick, note: e.note, len: e.tick - tick });
      }
    }
  }
  // note on sem note off: vira nota sem duração
  for (const [note, starts] of open) {
    for (const tick of starts) {
      out.push({ tick, note, len: 0 });
    }
  }
  return out.sort((a, b) => a.tick - b.tick || a.note - b.note);
}

/** Intervalos [início, fim) ligados por SysEx "PS" de um tipo, por dificuldade. */
function sysexRanges(events: MidiEvent[], wantType: number): Record<ChartDiffName, Range[]> {
  const ranges: Record<ChartDiffName, Range[]> = { Easy: [], Medium: [], Hard: [], Expert: [] };
  const startedAt: Partial<Record<ChartDiffName, number | null>> = {};
  for (const e of events) {
    if (e.kind !== 'sysex') {
      continue;
    }
    const d = e.data;
    // F0 já foi consumido: 50 53 00 00 <dif> <tipo> <liga> F7
    if (d.length < 7 || d[0] !== 0x50 || d[1] !== 0x53 || d[2] !== 0x00 || d[3] !== 0x00) {
      continue;
    }
    if (d[5] !== wantType) {
      continue;
    }
    const diffs = d[4] === 0xff ? DIFF_BY_INDEX : [DIFF_BY_INDEX[d[4]]].filter(Boolean);
    for (const diff of diffs) {
      if (d[6]) {
        startedAt[diff] ??= e.tick;
      } else {
        const start = startedAt[diff];
        if (start != null) {
          ranges[diff].push([start, e.tick]);
          startedAt[diff] = null;
        }
      }
    }
  }
  for (const diff of DIFF_BY_INDEX) {
    const start = startedAt[diff];
    if (start != null) {
      ranges[diff].push([start, Infinity]);
    }
  }
  return ranges;
}

const inRanges = (ranges: Range[], tick: number): boolean => ranges.some(([a, b]) => tick >= a && tick < b);

/** Converte uma trilha de instrumento nas trilhas por dificuldade do .chart. */
function buildInstrument(events: MidiEvent[]): Partial<Record<ChartDiffName, Track>> {
  const notes = pairNotes(events);
  const openRanges = sysexRanges(events, 1);
  const tapRanges = sysexRanges(events, 4);
  const phrases: Phrase[] = notes.filter((n) => n.note === STAR_POWER).map((n) => ({ tick: n.tick, len: n.len }));
  const tapNotes = notes.filter((n) => n.note === TAP);

  const out: Partial<Record<ChartDiffName, Track>> = {};
  for (const diff of DIFF_BY_INDEX) {
    const base = DIFF_BASE[diff];
    const list: RawNote[] = [];
    const flags = new Map<number, NoteFlags>();
    for (const n of notes) {
      const k = n.note - base;
      if (k >= 0 && k <= 4) {
        // verde dentro de um trecho de notas abertas (SysEx) vira aberta
        const fret = k === 0 && inRanges(openRanges[diff], n.tick) ? 'open' : k;
        list.push({ tick: n.tick, fret, len: n.len });
      } else if (k === -1) {
        list.push({ tick: n.tick, fret: 'open', len: n.len }); // [ENHANCED_OPENS]
      } else if (k === 5 || k === 6) {
        const f = flags.get(n.tick) || {};
        f.forced = true;
        flags.set(n.tick, f);
      }
    }
    if (!list.length) {
      continue;
    }
    for (const n of list) {
      const tap = inRanges(tapRanges[diff], n.tick) || tapNotes.some((t) => n.tick >= t.tick && n.tick < t.tick + Math.max(1, t.len));
      if (tap) {
        flags.set(n.tick, { ...flags.get(n.tick), tap: true });
      }
    }
    // acordes têm um só sustain no .chart; no .mid cada nota tem o seu: mantém como está
    out[diff] = { notes: list, phrases, flags };
  }
  return out;
}

/** O arquivo começa com "MThd"? */
export function isMidi(buffer: ArrayBuffer): boolean {
  const b = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return b.length === 4 && b[0] === 0x4d && b[1] === 0x54 && b[2] === 0x68 && b[3] === 0x64;
}

/**
 * Lê um notes.mid e devolve os dados brutos (em ticks), no mesmo formato de
 * parseChart(). Lança erro se não for um MIDI válido.
 */
export function parseMid(buffer: ArrayBuffer): ParsedChart {
  const r = new Reader(new Uint8Array(buffer));
  if (r.b.length < 14 || r.str(4) !== 'MThd') {
    throw new UserError(() => messages().errors.notMid);
  }
  const headerLen = r.u32();
  const format = r.u16();
  const trackCount = r.u16();
  const division = r.u16();
  r.bytes(headerLen - 6);
  if (division & 0x8000) {
    throw new UserError(() => messages().errors.midSmpte);
  }
  if (format === 2) {
    throw new UserError(() => messages().errors.midType2);
  }
  const resolution = division || 480;

  const tracks: { name: string; events: MidiEvent[] }[] = [];
  for (let i = 0; i < trackCount && !r.done; i++) {
    const id = r.str(4);
    const len = r.u32();
    const body = r.bytes(len);
    if (id !== 'MTrk') {
      continue;
    } // bloco desconhecido: ignora
    const events = readTrack(new Reader(body));
    const nameEv = events.find((e) => e.kind === 'meta' && e.type === 0x03);
    // (find não estreita o tipo da união sozinho)
    const nameData = nameEv?.kind === 'meta' ? nameEv.data : null;
    tracks.push({ name: nameData ? decodeText(nameData).trim() : '', events });
  }
  if (!tracks.length) {
    throw new UserError(() => messages().errors.midNoTracks);
  }

  // andamentos e compassos: normalmente na trilha 0, mas aceita de qualquer uma
  const tempos: Tempo[] = [];
  const timeSigs: TimeSig[] = [];
  for (const t of tracks) {
    if (TRACK_KEYS[t.name.toUpperCase()]) {
      continue;
    }
    for (const e of t.events) {
      if (e.kind !== 'meta') {
        continue;
      }
      if (e.type === 0x51 && e.data.length >= 3) {
        const usPerBeat = (e.data[0] << 16) | (e.data[1] << 8) | e.data[2];
        if (usPerBeat > 0) {
          tempos.push({ tick: e.tick, bpm: 60e6 / usPerBeat });
        }
      } else if (e.type === 0x58 && e.data.length >= 2 && e.data[0] > 0) {
        timeSigs.push({ tick: e.tick, num: e.data[0], den: Math.pow(2, e.data[1]) });
      }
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

  // seções da música (trilha EVENTS)
  const sections: Section[] = [];
  const events = tracks.find((t) => t.name.toUpperCase() === 'EVENTS');
  for (const e of events?.events || []) {
    if (e.kind !== 'meta' || (e.type !== 0x01 && e.type !== 0x06)) {
      continue;
    }
    const text = decodeText(e.data).trim().replace(/^\[(.*)\]$/, '$1');
    const m = text.match(/^(?:section|prc)[ _](.+)$/);
    if (m) {
      sections.push({ tick: e.tick, name: m[1].replace(/_/g, ' ') });
    }
  }

  const instruments: ParsedChart['tracks'] = {};
  for (const t of tracks) {
    const key = TRACK_KEYS[t.name.toUpperCase()];
    if (!key || instruments[key]) {
      continue;
    }
    const diffs = buildInstrument(t.events);
    if (Object.keys(diffs).length) {
      instruments[key] = diffs;
    }
  }

  // o .mid não tem [Song]: nome, artista e offset vêm do song.ini
  // (o nome da trilha 0 costuma ser lixo, como "wewillrockyou1")
  return { meta: {}, resolution, offset: 0, tempos, timeSigs, sections, tracks: instruments };
}
