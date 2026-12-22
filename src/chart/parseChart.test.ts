import { describe, expect, it } from 'vitest';
import { UserError } from '../i18n/index.ts';
import {
  buildBeats, buildNotes, decodeChartText, makeTiming, parseChart, parseIni, pickInstrument,
} from './parseChart.ts';

// 192 ticks por semínima, 120 BPM: cada semínima dura 0,5 s
const CHART_TEXT = `[Song]
{
  Name = "Música de Teste"
  Artist = "Banda"
  Resolution = 192
  Offset = 0
}
[SyncTrack]
{
  0 = TS 4
  0 = B 120000
  768 = B 240000
}
[Events]
{
  0 = E "section Intro"
  384 = E "section Verso_1"
}
[ExpertSingle]
{
  0 = N 0 0
  192 = N 1 0
  192 = N 5 0
  384 = N 2 192
  576 = N 7 0
  576 = N 6 0
  768 = N 4 20
  768 = S 2 192
}
[EasyDoubleBass]
{
  0 = N 0 0
}
`;

describe('parseChart', () => {
  const chart = parseChart(CHART_TEXT);

  it('lê os campos de [Song]', () => {
    expect(chart.meta.Name).toBe('Música de Teste');
    expect(chart.meta.Artist).toBe('Banda');
    expect(chart.resolution).toBe(192);
    expect(chart.offset).toBe(0);
  });

  it('lê andamentos e fórmulas de compasso', () => {
    expect(chart.tempos).toEqual([{ tick: 0, bpm: 120 }, { tick: 768, bpm: 240 }]);
    expect(chart.timeSignatures).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
  });

  it('lê as seções, trocando _ por espaço', () => {
    expect(chart.sections).toEqual([{ tick: 0, name: 'Intro' }, { tick: 384, name: 'Verso 1' }]);
  });

  it('separa notas, notas abertas, marcações e frases de energia', () => {
    const track = chart.tracks.Single?.Expert;
    expect(track?.notes).toEqual([
      { tick: 0, fret: 0, length: 0 },
      { tick: 192, fret: 1, length: 0 },
      { tick: 384, fret: 2, length: 192 },
      { tick: 576, fret: 'open', length: 0 },
      { tick: 768, fret: 4, length: 20 },
    ]);
    expect(track?.phrases).toEqual([{ tick: 768, length: 192 }]);
    expect(track?.flags.get(192)).toEqual({ forced: true });
    expect(track?.flags.get(576)).toEqual({ tap: true });
  });

  it('separa as trilhas por instrumento e dificuldade', () => {
    expect(Object.keys(chart.tracks).sort()).toEqual(['DoubleBass', 'Single']);
    expect(chart.tracks.DoubleBass?.Easy?.notes).toHaveLength(1);
  });

  it('usa 120 BPM e 4/4 quando o arquivo não informa', () => {
    const minimal = parseChart('[Song]\n{\n}\n[ExpertSingle]\n{\n0 = N 0 0\n}\n');
    expect(minimal.tempos).toEqual([{ tick: 0, bpm: 120 }]);
    expect(minimal.timeSignatures).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
    expect(minimal.resolution).toBe(192);
  });

  it('recusa um texto que não é .chart', () => {
    expect(() => parseChart('qualquer coisa')).toThrow(UserError);
  });
});

describe('decodeChartText', () => {
  it('remove o BOM do UTF-8', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('[Song]')]);
    expect(decodeChartText(bytes.buffer)).toBe('[Song]');
  });

  it('lê UTF-16 little endian pelo BOM', () => {
    const text = '[Song]';
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) {
      bytes[2 + i * 2] = text.charCodeAt(i);
    }
    expect(decodeChartText(bytes.buffer)).toBe(text);
  });
});

describe('makeTiming', () => {
  it('converte ticks em segundos respeitando as trocas de andamento', () => {
    const toSeconds = makeTiming(parseChart(CHART_TEXT));
    expect(toSeconds(0)).toBe(0);
    expect(toSeconds(192)).toBeCloseTo(0.5);
    expect(toSeconds(768)).toBeCloseTo(2);
    // depois do tick 768 a semínima dura 0,25 s
    expect(toSeconds(960)).toBeCloseTo(2.25);
  });
});

describe('pickInstrument', () => {
  it('escolhe o primeiro instrumento da lista de preferência', () => {
    expect(pickInstrument(parseChart(CHART_TEXT))?.key).toBe('Single');
  });

  it('devolve null sem instrumento de 5 trastes', () => {
    expect(pickInstrument(parseChart('[Song]\n{\n}\n'))).toBeNull();
  });
});

describe('buildNotes', () => {
  const chart = parseChart(CHART_TEXT);

  it('converte as notas em segundos, com as abertas marcadas', () => {
    const built = buildNotes(chart, 'Single', 'Expert');
    expect(built?.maxFret).toBe(4);
    expect(built?.notes.map((note) => [note.time, note.lane, note.open])).toEqual([
      [0, 0, false], [0.5, 1, false], [1, 2, false], [1.5, 0, true], [2, 4, false],
    ]);
  });

  it('nota aberta e nota verde no mesmo tick não são a mesma nota', () => {
    const openAndGreen = parseChart('[Song]\n{\n}\n[ExpertSingle]\n{\n0 = N 0 0\n0 = N 7 0\n}\n');
    expect(buildNotes(openAndGreen, 'Single', 'Expert')?.notes).toHaveLength(2);
  });

  it('nota aberta não aumenta o número de pistas', () => {
    const onlyOpen = parseChart('[Song]\n{\n}\n[ExpertSingle]\n{\n0 = N 7 0\n192 = N 1 0\n}\n');
    expect(buildNotes(onlyOpen, 'Single', 'Expert')?.maxFret).toBe(1);
  });

  it('transforma em nota longa só o sustain maior que 1/4 de tempo', () => {
    const notes = buildNotes(chart, 'Single', 'Expert')?.notes ?? [];
    expect(notes[2].duration).toBeCloseTo(0.5);
    expect(notes[4].duration).toBe(0); // sustain de 20 ticks
  });

  it('marca a frase de energia de cada nota', () => {
    const notes = buildNotes(chart, 'Single', 'Expert')?.notes ?? [];
    expect(notes.map((note) => note.phrase)).toEqual([null, null, null, null, 0]);
  });

  it('a nota no fim exato de uma frase de energia é da frase seguinte', () => {
    const adjacent = parseChart(`[Song]\n{\n}\n[ExpertSingle]\n{
0 = N 0 0
192 = N 1 0
384 = N 2 0
576 = N 3 0
0 = S 2 192
192 = S 2 192
}\n`);
    const phrases = buildNotes(adjacent, 'Single', 'Expert')?.notes.map((note) => note.phrase);
    expect(phrases).toEqual([0, 1, null, null]);
  });

  it('uma frase de energia de tamanho 0 vale para a nota no próprio tick', () => {
    const zeroLength = parseChart('[Song]\n{\n}\n[ExpertSingle]\n{\n0 = N 0 0\n192 = N 1 0\n0 = S 2 0\n}\n');
    expect(buildNotes(zeroLength, 'Single', 'Expert')?.notes.map((note) => note.phrase)).toEqual([0, null]);
  });

  it('soma o deslocamento extra a todas as notas', () => {
    const notes = buildNotes(chart, 'Single', 'Expert', -0.5)?.notes ?? [];
    expect(notes[0].time).toBeCloseTo(-0.5);
    expect(notes[1].time).toBeCloseTo(0);
  });

  it('mantém uma só nota quando o arquivo repete tick e traste', () => {
    const duplicated = parseChart('[Song]\n{\n}\n[ExpertSingle]\n{\n0 = N 1 0\n0 = N 1 0\n0 = N 2 0\n}\n');
    expect(buildNotes(duplicated, 'Single', 'Expert')?.notes).toHaveLength(2);
  });

  it('devolve null para uma dificuldade que não existe', () => {
    expect(buildNotes(chart, 'Single', 'Easy')).toBeNull();
  });
});

describe('buildBeats', () => {
  it('cria uma linha por tempo, forte no começo do compasso', () => {
    const beats = buildBeats(parseChart(CHART_TEXT), 2.5);
    expect(beats.map((beat) => beat.time)).toEqual([0, 0.5, 1, 1.5, 2, 2.25, 2.5]);
    expect(beats.map((beat) => beat.strong)).toEqual([true, false, false, false, true, false, false]);
  });
});

describe('parseIni', () => {
  it('lê as chaves em minúsculas e ignora seções e comentários', () => {
    const ini = parseIni('[song]\nName = Música\nDELAY=150\n; comentário\n# outro\nsong_length = 200000\n');
    expect(ini).toEqual({ name: 'Música', delay: '150', song_length: '200000' });
  });
});
