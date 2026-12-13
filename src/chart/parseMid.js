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

const DIFF_BASE = { Easy: 60, Medium: 72, Hard: 84, Expert: 96 };
const DIFF_BY_INDEX = ['Easy', 'Medium', 'Hard', 'Expert'];
const STAR_POWER = 116;
const TAP = 104;

// nome da trilha no .mid → chave usada pelo .chart (ver INSTRUMENTS em parseChart.js)
const TRACK_KEYS = {
  'PART GUITAR': 'Single',
  'T1 GEMS': 'Single', // charts muito antigos
  'PART GUITAR COOP': 'DoubleGuitar',
  'PART RHYTHM': 'DoubleRhythm',
  'PART BASS': 'DoubleBass',
  'PART KEYS': 'Keyboard',
};

/** Leitor sequencial de bytes. */
class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.p = 0;
  }
  get done() { return this.p >= this.b.length; }
  u8() {
    if (this.p >= this.b.length) throw new Error('fim inesperado do arquivo');
    return this.b[this.p++];
  }
  u16() { return (this.u8() << 8) | this.u8(); }
  u32() { return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0; }
  str(n) { return String.fromCharCode(...this.bytes(n)); }
  bytes(n) {
    if (this.p + n > this.b.length) throw new Error('fim inesperado do arquivo');
    const out = this.b.subarray(this.p, this.p + n);
    this.p += n;
    return out;
  }
  /** Número de tamanho variável (7 bits por byte). */
  vlq() {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const c = this.u8();
      v = (v << 7) | (c & 0x7f);
      if (!(c & 0x80)) return v;
    }
    throw new Error('número de tamanho variável inválido');
  }
}

const decodeText = (bytes) => new TextDecoder('utf-8').decode(bytes).replace(/\0+$/, '');

/** Lê os eventos de uma trilha, com tick absoluto. */
function readTrack(r) {
  const events = [];
  let tick = 0;
  let status = 0;
  while (!r.done) {
    tick += r.vlq();
    let b = r.u8();
    if (b === 0xff) {
      const type = r.u8();
      const data = r.bytes(r.vlq());
      if (type === 0x2f) break; // fim da trilha
      events.push({ tick, kind: 'meta', type, data });
      continue;
    }
    if (b === 0xf0 || b === 0xf7) {
      events.push({ tick, kind: 'sysex', data: r.bytes(r.vlq()) });
      continue;
    }
    // running status: o byte de status pode ser omitido e repetir o anterior
    let d1;
    if (b & 0x80) {
      status = b;
      d1 = r.u8();
    } else {
      if (!status) throw new Error('evento MIDI sem status');
      d1 = b;
    }
    const cmd = status & 0xf0;
    const d2 = cmd === 0xc0 || cmd === 0xd0 ? 0 : r.u8();
    if (cmd === 0x90 && d2 > 0) events.push({ tick, kind: 'on', note: d1 });
    else if (cmd === 0x80 || cmd === 0x90) events.push({ tick, kind: 'off', note: d1 });
  }
  return events;
}

/** Junta note on/off em notas com duração. */
function pairNotes(events) {
  const open = new Map(); // nota → pilha de ticks de início
  const out = [];
  for (const e of events) {
    if (e.kind === 'on') {
      (open.get(e.note) || open.set(e.note, []).get(e.note)).push(e.tick);
    } else if (e.kind === 'off') {
      const starts = open.get(e.note);
      if (starts?.length) {
        const tick = starts.shift();
        out.push({ tick, note: e.note, len: e.tick - tick });
      }
    }
  }
  // note on sem note off: vira nota sem duração
  for (const [note, starts] of open) for (const tick of starts) out.push({ tick, note, len: 0 });
  return out.sort((a, b) => a.tick - b.tick || a.note - b.note);
}

/** Intervalos [início, fim) ligados por SysEx "PS" de um tipo, por dificuldade. */
function sysexRanges(events, wantType) {
  const ranges = { Easy: [], Medium: [], Hard: [], Expert: [] };
  const startedAt = {};
  for (const e of events) {
    if (e.kind !== 'sysex') continue;
    const d = e.data;
    // F0 já foi consumido: 50 53 00 00 <dif> <tipo> <liga> F7
    if (d.length < 7 || d[0] !== 0x50 || d[1] !== 0x53 || d[2] !== 0x00 || d[3] !== 0x00) continue;
    if (d[5] !== wantType) continue;
    const diffs = d[4] === 0xff ? DIFF_BY_INDEX : [DIFF_BY_INDEX[d[4]]].filter(Boolean);
    for (const diff of diffs) {
      if (d[6]) startedAt[diff] ??= e.tick;
      else if (startedAt[diff] != null) {
        ranges[diff].push([startedAt[diff], e.tick]);
        startedAt[diff] = null;
      }
    }
  }
  for (const diff of DIFF_BY_INDEX) if (startedAt[diff] != null) ranges[diff].push([startedAt[diff], Infinity]);
  return ranges;
}

const inRanges = (ranges, tick) => ranges.some(([a, b]) => tick >= a && tick < b);

/** Converte uma trilha de instrumento nas trilhas por dificuldade do .chart. */
function buildInstrument(events) {
  const notes = pairNotes(events);
  const openRanges = sysexRanges(events, 1);
  const tapRanges = sysexRanges(events, 4);
  const phrases = notes.filter((n) => n.note === STAR_POWER).map((n) => ({ tick: n.tick, len: n.len }));
  const tapNotes = notes.filter((n) => n.note === TAP);

  const out = {};
  for (const [diff, base] of Object.entries(DIFF_BASE)) {
    const list = [];
    const flags = new Map();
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
    if (!list.length) continue;
    for (const n of list) {
      const tap = inRanges(tapRanges[diff], n.tick) || tapNotes.some((t) => n.tick >= t.tick && n.tick < t.tick + Math.max(1, t.len));
      if (tap) flags.set(n.tick, { ...flags.get(n.tick), tap: true });
    }
    // acordes têm um só sustain no .chart; no .mid cada nota tem o seu: mantém como está
    out[diff] = { notes: list, phrases, flags };
  }
  return out;
}

/** O arquivo começa com "MThd"? */
export function isMidi(buffer) {
  const b = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return b.length === 4 && b[0] === 0x4d && b[1] === 0x54 && b[2] === 0x68 && b[3] === 0x64;
}

/**
 * Lê um notes.mid e devolve os dados brutos (em ticks), no mesmo formato de
 * parseChart(). Lança erro se não for um MIDI válido.
 */
export function parseMid(buffer) {
  const r = new Reader(new Uint8Array(buffer));
  if (r.b.length < 14 || r.str(4) !== 'MThd') throw new Error('Isso não parece um arquivo .mid (falta o cabeçalho MThd).');
  const headerLen = r.u32();
  const format = r.u16();
  const trackCount = r.u16();
  const division = r.u16();
  r.bytes(headerLen - 6);
  if (division & 0x8000) throw new Error('.mid com tempo em SMPTE não é suportado.');
  if (format === 2) throw new Error('.mid do tipo 2 não é suportado.');
  const resolution = division || 480;

  const tracks = [];
  for (let i = 0; i < trackCount && !r.done; i++) {
    const id = r.str(4);
    const len = r.u32();
    const body = r.bytes(len);
    if (id !== 'MTrk') continue; // bloco desconhecido: ignora
    const events = readTrack(new Reader(body));
    const nameEv = events.find((e) => e.kind === 'meta' && e.type === 0x03);
    tracks.push({ name: nameEv ? decodeText(nameEv.data).trim() : '', events });
  }
  if (!tracks.length) throw new Error('O .mid não tem trilhas.');

  // andamentos e compassos: normalmente na trilha 0, mas aceita de qualquer uma
  const tempos = [];
  const timeSigs = [];
  for (const t of tracks) {
    if (TRACK_KEYS[t.name.toUpperCase()]) continue;
    for (const e of t.events) {
      if (e.kind !== 'meta') continue;
      if (e.type === 0x51 && e.data.length >= 3) {
        const usPerBeat = (e.data[0] << 16) | (e.data[1] << 8) | e.data[2];
        if (usPerBeat > 0) tempos.push({ tick: e.tick, bpm: 60e6 / usPerBeat });
      } else if (e.type === 0x58 && e.data.length >= 2 && e.data[0] > 0) {
        timeSigs.push({ tick: e.tick, num: e.data[0], den: Math.pow(2, e.data[1]) });
      }
    }
  }
  tempos.sort((a, b) => a.tick - b.tick);
  if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, bpm: tempos[0]?.bpm || 120 });
  timeSigs.sort((a, b) => a.tick - b.tick);
  if (!timeSigs.length || timeSigs[0].tick > 0) timeSigs.unshift({ tick: 0, num: 4, den: 4 });

  // seções da música (trilha EVENTS)
  const sections = [];
  const events = tracks.find((t) => t.name.toUpperCase() === 'EVENTS');
  for (const e of events?.events || []) {
    if (e.kind !== 'meta' || (e.type !== 0x01 && e.type !== 0x06)) continue;
    const text = decodeText(e.data).trim().replace(/^\[(.*)\]$/, '$1');
    const m = text.match(/^(?:section|prc)[ _](.+)$/);
    if (m) sections.push({ tick: e.tick, name: m[1].replace(/_/g, ' ') });
  }

  const instruments = {};
  for (const t of tracks) {
    const key = TRACK_KEYS[t.name.toUpperCase()];
    if (!key || instruments[key]) continue;
    const diffs = buildInstrument(t.events);
    if (Object.keys(diffs).length) instruments[key] = diffs;
  }

  // o .mid não tem [Song]: nome, artista e offset vêm do song.ini
  // (o nome da trilha 0 costuma ser lixo, como "wewillrockyou1")
  return { meta: {}, resolution, offset: 0, tempos, timeSigs, sections, tracks: instruments };
}
