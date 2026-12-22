import { describe, expect, it } from 'vitest';
import { UserError } from '../i18n/index.ts';
import { isMidi, parseMid } from './parseMid.ts';

// Monta um MIDI tipo 1 pequeno para os testes.

/** Evento com tick absoluto e os bytes dele (sem o delta). */
interface TestEvent {
  tick: number;
  bytes: number[];
}

function variableLength(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) {
    bytes.unshift((rest & 0x7f) | 0x80);
  }
  return bytes;
}

const textBytes = (text: string): number[] => [...new TextEncoder().encode(text)];
const trackName = (name: string): TestEvent => ({ tick: 0, bytes: [0xff, 0x03, ...variableLength(name.length), ...textBytes(name)] });
const textEvent = (tick: number, text: string): TestEvent => ({ tick, bytes: [0xff, 0x01, ...variableLength(text.length), ...textBytes(text)] });
const tempo = (tick: number, beatsPerMinute: number): TestEvent => {
  const microseconds = Math.round(60e6 / beatsPerMinute);
  return { tick, bytes: [0xff, 0x51, 0x03, (microseconds >> 16) & 0xff, (microseconds >> 8) & 0xff, microseconds & 0xff] };
};
const timeSignature = (tick: number, numerator: number, denominatorPower: number): TestEvent =>
  ({ tick, bytes: [0xff, 0x58, 0x04, numerator, denominatorPower, 24, 8] });
/** Nota com note on e note off (note off como note on de velocidade 0). */
const note = (tick: number, key: number, duration: number): TestEvent[] => [
  { tick, bytes: [0x90, key, 100] },
  { tick: tick + duration, bytes: [0x90, key, 0] },
];
/** SysEx "PS" do Phase Shift: liga/desliga um trecho (1 = notas abertas, 4 = tap). */
const phaseShiftSysex = (tick: number, difficulty: number, type: number, enabled: boolean): TestEvent => {
  const data = [0x50, 0x53, 0x00, 0x00, difficulty, type, enabled ? 1 : 0, 0xf7];
  return { tick, bytes: [0xf0, ...variableLength(data.length), ...data] };
};

function track(events: TestEvent[]): number[] {
  const sorted = [...events].sort((first, second) => first.tick - second.tick);
  const body: number[] = [];
  let previousTick = 0;
  for (const event of sorted) {
    body.push(...variableLength(event.tick - previousTick), ...event.bytes);
    previousTick = event.tick;
  }
  body.push(0x00, 0xff, 0x2f, 0x00);
  const length = body.length;
  return [...textBytes('MTrk'), (length >>> 24) & 0xff, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff, ...body];
}

function midiFile(tracks: TestEvent[][], resolution = 480): ArrayBuffer {
  const header = [
    ...textBytes('MThd'), 0, 0, 0, 6,
    0, 1, // tipo 1
    0, tracks.length,
    (resolution >> 8) & 0xff, resolution & 0xff,
  ];
  return new Uint8Array([...header, ...tracks.flatMap(track)]).buffer;
}

const EXPERT = 96;
const EASY = 60;

const SONG = midiFile([
  [trackName('lixo'), tempo(0, 120), timeSignature(0, 3, 2), tempo(1920, 60)],
  [trackName('EVENTS'), textEvent(0, '[section Intro]'), textEvent(960, '[prc_verse_1]')],
  [
    trackName('PART GUITAR'),
    ...note(0, EXPERT, 0),
    ...note(480, EXPERT + 2, 480),
    ...note(480, EXPERT + 5, 1), // HOPO forçado
    ...note(960, EXPERT - 1, 0), // aberta ([ENHANCED_OPENS])
    ...note(1440, EXPERT + 4, 0),
    ...note(1440, 104, 1), // tap
    ...note(1440, 116, 480), // star power
    // Easy: verde dentro de um trecho de notas abertas (SysEx) vira aberta
    phaseShiftSysex(0, 0, 1, true),
    ...note(0, EASY, 0),
    phaseShiftSysex(240, 0, 1, false),
    ...note(480, EASY, 0),
  ],
  [trackName('PART BASS'), ...note(0, EXPERT + 1, 0)],
]);

describe('parseMid', () => {
  const chart = parseMid(SONG);

  it('reconhece o cabeçalho MIDI', () => {
    expect(isMidi(SONG)).toBe(true);
    expect(isMidi(new TextEncoder().encode('[Song]').buffer)).toBe(false);
  });

  it('lê resolução, andamentos e fórmulas de compasso', () => {
    expect(chart.resolution).toBe(480);
    expect(chart.tempos).toEqual([{ tick: 0, bpm: 120 }, { tick: 1920, bpm: 60 }]);
    expect(chart.timeSignatures).toEqual([{ tick: 0, numerator: 3, denominator: 4 }]);
  });

  it('lê as seções da trilha EVENTS', () => {
    expect(chart.sections).toEqual([{ tick: 0, name: 'Intro' }, { tick: 960, name: 'verse 1' }]);
  });

  it('converte as notas do Expert, com nota aberta e sustain', () => {
    expect(chart.tracks.Single?.Expert?.notes).toEqual([
      { tick: 0, fret: 0, length: 0 },
      { tick: 480, fret: 2, length: 480 },
      { tick: 960, fret: 'open', length: 0 },
      { tick: 1440, fret: 4, length: 0 },
    ]);
  });

  it('lê marcações e frases de energia', () => {
    const expert = chart.tracks.Single?.Expert;
    expect(expert?.flags.get(480)).toEqual({ forced: true });
    expect(expert?.flags.get(1440)).toEqual({ tap: true });
    expect(expert?.phrases).toEqual([{ tick: 1440, length: 480 }]);
  });

  it('transforma em aberta a nota verde dentro do trecho de SysEx', () => {
    expect(chart.tracks.Single?.Easy?.notes.map((rawNote) => rawNote.fret)).toEqual(['open', 0]);
  });

  it('separa os instrumentos pelo nome da trilha', () => {
    expect(Object.keys(chart.tracks).sort()).toEqual(['DoubleBass', 'Single']);
    expect(chart.tracks.DoubleBass?.Expert?.notes).toEqual([{ tick: 0, fret: 1, length: 0 }]);
  });

  it('recusa um arquivo que não é MIDI', () => {
    expect(() => parseMid(new TextEncoder().encode('não é midi, mas é longo').buffer)).toThrow(UserError);
  });

  it('recusa um MIDI cortado no meio', () => {
    expect(() => parseMid(SONG.slice(0, 40))).toThrow(UserError);
  });
});
