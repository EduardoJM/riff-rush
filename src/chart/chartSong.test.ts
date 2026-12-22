import { describe, expect, it } from 'vitest';
import { UserError } from '../i18n/index.ts';
import { ChartSong } from './chartSong.ts';
import { parseChart } from './parseChart.ts';

// 192 ticks por semínima a 120 BPM: tick 192 = 0,5 s
const secondsToTick = (seconds: number): number => Math.round(seconds * 384);

/** .chart com uma nota a cada segundo, de `from` até `to` (s), em cada dificuldade pedida. */
function chartText(difficulties: Record<string, [from: number, to: number]>, songFields = ''): string {
  const tracks = Object.entries(difficulties).map(([difficulty, [from, to]]) => {
    const lines: string[] = [];
    for (let second = from; second <= to; second++) {
      lines.push(`${secondsToTick(second)} = N ${second % 5} 0`);
    }
    return `[${difficulty}Single]\n{\n${lines.join('\n')}\n}`;
  });
  return `[Song]\n{\nResolution = 192\nName = "Do Chart"\nArtist = "Banda do Chart"\n${songFields}}\n[SyncTrack]\n{\n0 = B 120000\n}\n${tracks.join('\n')}\n`;
}

describe('ChartSong', () => {
  it('usa os dados do songs.json antes dos do song.ini e do chart', () => {
    const chart = parseChart(chartText({ Expert: [0, 60] }));
    const fromChart = new ChartSong({ chart });
    expect(fromChart.title).toBe('Do Chart');
    expect(fromChart.artistName).toBe('Banda do Chart');

    const fromIni = new ChartSong({ chart, ini: { name: 'Do Ini', artist: 'Banda do Ini', charter: 'Fulano' } });
    expect(fromIni.title).toBe('Do Ini');
    expect(fromIni.charter).toBe('Fulano');

    const fromInfo = new ChartSong({ chart, ini: { name: 'Do Ini' }, info: { title: 'Da Lista', artist: 'Banda da Lista' } });
    expect(fromInfo.title).toBe('Da Lista');
    expect(fromInfo.artistName).toBe('Banda da Lista');
  });

  it('marca como incompleta a dificuldade que cobre pouco da música', () => {
    const song = new ChartSong({ chart: parseChart(chartText({ Expert: [0, 100], Hard: [0, 100], Easy: [0, 10] })) });
    expect(song.available).toEqual(['hard', 'expert']);
    expect(song.incomplete).toEqual(['easy']);
    expect(song.hasDifficulty('easy')).toBe(false);
  });

  it('pularInicio positivo adianta as notas e descarta as que ficam antes do zero', () => {
    const song = new ChartSong({ chart: parseChart(chartText({ Expert: [0, 60] })), info: { skip: 2.5 } });
    const notes = song.buildChart('expert').notes;
    expect(notes[0].time).toBeCloseTo(0.5); // a nota de 3 s
    expect(notes).toHaveLength(58);
  });

  it('pularInicio negativo atrasa as notas', () => {
    const song = new ChartSong({ chart: parseChart(chartText({ Expert: [0, 60] })), info: { skip: -12.5 } });
    const built = song.buildChart('expert');
    expect(built.start).toBeCloseTo(12.5);
    expect(built.notes).toHaveLength(61);
  });

  it('o delay do song.ini (ms) atrasa as notas', () => {
    const song = new ChartSong({ chart: parseChart(chartText({ Expert: [0, 60] })), ini: { delay: '1500' } });
    expect(song.buildChart('expert').start).toBeCloseTo(1.5);
  });

  it('usa o song_length do song.ini como duração da música', () => {
    const song = new ChartSong({ chart: parseChart(chartText({ Expert: [0, 60] })), ini: { song_length: '90000' } });
    expect(song.length).toBe(90);
  });

  it('usa pelo menos as pistas da dificuldade, e mais se o chart precisar', () => {
    const song = new ChartSong({ chart: parseChart(chartText({ Expert: [0, 60], Easy: [0, 60] })) });
    expect(song.buildChart('expert').lanes).toBe(5);
    expect(song.buildChart('easy').lanes).toBe(5); // as notas do teste vão até a pista 4
  });

  it('recusa um chart sem instrumento de 5 trastes', () => {
    expect(() => new ChartSong({ chart: parseChart('[Song]\n{\n}\n[ExpertDrums]\n{\n0 = N 0 0\n}\n') })).toThrow(UserError);
  });
});
