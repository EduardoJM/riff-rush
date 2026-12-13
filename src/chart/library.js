// Biblioteca de músicas: public/songs.json lista as músicas e aponta para os
// charts em public/charts/. Tudo é servido como arquivo estático.
//
// Formato de cada música em songs.json:
//   {
//     "nome": "Iron Man",
//     "banda": "Black Sabbath",
//     "ano": 1970,                                   (opcional)
//     "youtube": "https://www.youtube.com/watch?v=…",
//     "inicioNoVideo": 0.5,                          (s; opcional, padrão 0)
//     "pularInicio": 8,                              (s; opcional: adianta as notas esse tanto; o vídeo não muda)
//     "chart": "charts/black-sabbath-iron-man/notes.chart",   (.chart ou .mid)
//     "ini": "charts/black-sabbath-iron-man/song.ini" (opcional)
//   }
import { parseChart, decodeChartText, parseIni } from './parseChart.js';
import { parseMid } from './parseMid.js';
import { ChartSong } from './chartSong.js';
import { parseYouTubeId } from '../video.js';

const BASE = import.meta.env?.BASE_URL ?? '/';

async function fetchFile(path) {
  const res = await fetch(BASE + path.replace(/^\/+/, ''), { cache: 'no-cache' });
  // o servidor de desenvolvimento devolve o index.html para arquivos que não existem
  const html = (res.headers.get('content-type') || '').includes('text/html');
  if (!res.ok || html) throw new Error(`Arquivo não encontrado: ${path}`);
  return res;
}

export const CHART_FILE_RE = /\.(chart|midi?)$/i;
const isMidPath = (p) => /\.midi?$/i.test(p);

/** Interpreta o conteúdo de um chart, .chart ou .mid, pela extensão do arquivo. */
export function parseChartFile(buffer, path) {
  return isMidPath(path) ? parseMid(buffer) : parseChart(decodeChartText(buffer));
}

/** Confere uma entrada do songs.json; devolve a mensagem de erro ou null. */
export function validateEntry(e) {
  if (!e || typeof e !== 'object') return 'entrada inválida';
  if (typeof e.nome !== 'string' || !e.nome.trim()) return 'falta "nome"';
  if (typeof e.banda !== 'string' || !e.banda.trim()) return 'falta "banda"';
  if (typeof e.chart !== 'string' || !CHART_FILE_RE.test(e.chart)) return '"chart" deve apontar para um arquivo .chart ou .mid';
  if (!parseYouTubeId(e.youtube)) return '"youtube" não é um link do YouTube válido';
  if (e.inicioNoVideo != null && !Number.isFinite(Number(e.inicioNoVideo))) return '"inicioNoVideo" deve ser um número (segundos)';
  if (e.pularInicio != null && !(Number(e.pularInicio) >= 0)) return '"pularInicio" deve ser um número de segundos (0 ou mais)';
  if (e.ini != null && typeof e.ini !== 'string') return '"ini" deve ser um caminho';
  return null;
}

function normalize(e) {
  return {
    id: 'lib:' + e.chart,
    name: e.nome.trim(),
    artist: e.banda.trim(),
    year: e.ano ?? '',
    videoId: parseYouTubeId(e.youtube),
    videoStart: Number(e.inicioNoVideo) || 0,
    skip: Number(e.pularInicio) || 0,
    chart: e.chart,
    ini: e.ini || null,
  };
}

/**
 * Lê public/songs.json. Uma entrada com problema não derruba a lista: ela vem
 * com `error` preenchido, para o menu mostrar o que está errado.
 */
export async function fetchLibrary() {
  let data;
  try {
    data = await (await fetchFile('songs.json')).json();
  } catch (err) {
    throw new Error(err instanceof SyntaxError ? `songs.json não é um JSON válido: ${err.message}` : err.message);
  }
  const list = Array.isArray(data) ? data : data?.songs;
  if (!Array.isArray(list)) throw new Error('songs.json precisa ter uma lista "songs".');
  return list.map((e, i) => {
    const error = validateEntry(e);
    if (!error) return normalize(e);
    return {
      id: `invalida:${i}`,
      name: (typeof e?.nome === 'string' && e.nome.trim()) || `Música ${i + 1}`,
      artist: typeof e?.banda === 'string' ? e.banda : '',
      error: `songs.json: ${error}`,
    };
  });
}

/** Baixa e interpreta o chart de uma música da lista. */
export async function loadLibrarySong(entry) {
  const data = await (await fetchFile(entry.chart)).arrayBuffer();
  const iniText = entry.ini ? await (await fetchFile(entry.ini)).text() : '';
  return new ChartSong({
    chart: parseChartFile(data, entry.chart),
    ini: iniText ? parseIni(iniText) : {},
    info: { id: entry.id, title: entry.name, artist: entry.artist, year: entry.year, skip: entry.skip },
  });
}
