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
//     "ini": "charts/black-sabbath-iron-man/song.ini", (opcional)
//     "cover": "charts/black-sabbath-iron-man/album.jpg", (opcional: capa do álbum)
//     "charter": "SucreMondes"                       (opcional: quem fez as notas)
//   }
import { parseChart, decodeChartText, parseIni, type ParsedChart } from './parseChart.ts';
import { parseMid } from './parseMid.ts';
import { ChartSong } from './chartSong.ts';
import { parseYouTubeId } from '../integrations/youtube.ts';

/** Música como está escrita no songs.json (já validada). */
interface SongJsonEntry {
  nome: string;
  banda: string;
  ano?: string | number;
  youtube: string;
  inicioNoVideo?: number | string;
  pularInicio?: number | string;
  chart: string;
  ini?: string;
  cover?: string;
  charter?: string;
}

/** Música da lista, pronta para o menu. */
export interface LibrarySong {
  id: string;
  name: string;
  artist: string;
  year: string | number;
  videoId: string;
  /** segundo do vídeo em que o tempo 0 do chart acontece */
  videoStart: number;
  /** segundos a adiantar as notas */
  skip: number;
  /** caminho do chart, relativo a public/ */
  chart: string;
  /** caminho do song.ini, relativo a public/ */
  ini: string | null;
  /** URL da capa do álbum, pronta para um <img>; null se não tiver */
  coverUrl: string | null;
  /** quem fez as notas; se vazio, vale o que estiver no chart/song.ini */
  charter: string;
  error?: undefined;
}

/** Entrada do songs.json com problema: aparece no menu com o motivo. */
export interface BrokenLibrarySong {
  id: string;
  name: string;
  artist: string;
  error: string;
}

export type LibraryEntry = LibrarySong | BrokenLibrarySong;

/** A entrada está correta no songs.json (tem vídeo e chart)? */
export function isPlayable(e: LibraryEntry): e is LibrarySong {
  return !e.error;
}

const BASE = import.meta.env?.BASE_URL ?? '/';

async function fetchFile(path: string): Promise<Response> {
  const res = await fetch(BASE + path.replace(/^\/+/, ''), { cache: 'no-cache' });
  // o servidor de desenvolvimento devolve o index.html para arquivos que não existem
  const html = (res.headers.get('content-type') || '').includes('text/html');
  if (!res.ok || html) {
    throw new Error(`Arquivo não encontrado: ${path}`);
  }
  return res;
}

export const CHART_FILE_RE = /\.(chart|midi?)$/i;
const isMidPath = (p: string): boolean => /\.midi?$/i.test(p);

/** Interpreta o conteúdo de um chart, .chart ou .mid, pela extensão do arquivo. */
export function parseChartFile(buffer: ArrayBuffer, path: string): ParsedChart {
  return isMidPath(path) ? parseMid(buffer) : parseChart(decodeChartText(buffer));
}

/** Confere uma entrada do songs.json; devolve a mensagem de erro ou null. */
export function validateEntry(entry: unknown): string | null {
  if (!entry || typeof entry !== 'object') {
    return 'entrada inválida';
  }
  const e = entry as Record<string, unknown>;
  if (typeof e.nome !== 'string' || !e.nome.trim()) {
    return 'falta "nome"';
  }
  if (typeof e.banda !== 'string' || !e.banda.trim()) {
    return 'falta "banda"';
  }
  if (typeof e.chart !== 'string' || !CHART_FILE_RE.test(e.chart)) {
    return '"chart" deve apontar para um arquivo .chart ou .mid';
  }
  if (typeof e.youtube !== 'string' || !parseYouTubeId(e.youtube)) {
    return '"youtube" não é um link do YouTube válido';
  }
  if (e.inicioNoVideo != null && !Number.isFinite(Number(e.inicioNoVideo))) {
    return '"inicioNoVideo" deve ser um número (segundos)';
  }
  if (e.pularInicio != null && !(Number(e.pularInicio) >= 0)) {
    return '"pularInicio" deve ser um número de segundos (0 ou mais)';
  }
  if (e.ini != null && typeof e.ini !== 'string') {
    return '"ini" deve ser um caminho';
  }
  if (e.cover != null && typeof e.cover !== 'string') {
    return '"cover" deve ser um caminho';
  }
  if (e.charter != null && typeof e.charter !== 'string') {
    return '"charter" deve ser um texto';
  }
  return null;
}

function normalize(e: SongJsonEntry): LibrarySong {
  return {
    id: 'lib:' + e.chart,
    name: e.nome.trim(),
    artist: e.banda.trim(),
    year: e.ano ?? '',
    videoId: parseYouTubeId(e.youtube) ?? '', // já validado: nunca vazio
    videoStart: Number(e.inicioNoVideo) || 0,
    skip: Number(e.pularInicio) || 0,
    chart: e.chart,
    ini: e.ini || null,
    charter: e.charter?.trim() ?? '',
    coverUrl: e.cover ? BASE + e.cover.replace(/^\/+/, '') : null,
  };
}

/**
 * Lê public/songs.json. Uma entrada com problema não derruba a lista: ela vem
 * com `error` preenchido, para o menu mostrar o que está errado.
 */
export async function fetchLibrary(): Promise<LibraryEntry[]> {
  let data: unknown;
  try {
    data = await (await fetchFile('songs.json')).json();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(err instanceof SyntaxError ? `songs.json não é um JSON válido: ${message}` : message, { cause: err });
  }
  const list: unknown = Array.isArray(data) ? data : (data as { songs?: unknown } | null)?.songs;
  if (!Array.isArray(list)) {
    throw new Error('songs.json precisa ter uma lista "songs".');
  }
  return list.map((entry: unknown, i): LibraryEntry => {
    const error = validateEntry(entry);
    if (!error) {
      return normalize(entry as SongJsonEntry);
    }
    const e = entry as { nome?: unknown; banda?: unknown } | null;
    return {
      id: `invalida:${i}`,
      name: (typeof e?.nome === 'string' && e.nome.trim()) || `Música ${i + 1}`,
      artist: typeof e?.banda === 'string' ? e.banda : '',
      error: `songs.json: ${error}`,
    };
  });
}

/** Baixa e interpreta o chart de uma música da lista. */
export async function loadLibrarySong(entry: LibrarySong): Promise<ChartSong> {
  const data = await (await fetchFile(entry.chart)).arrayBuffer();
  const iniText = entry.ini ? await (await fetchFile(entry.ini)).text() : '';
  return new ChartSong({
    chart: parseChartFile(data, entry.chart),
    ini: iniText ? parseIni(iniText) : {},
    info: {
      id: entry.id, title: entry.name, artist: entry.artist, year: entry.year, skip: entry.skip, charter: entry.charter,
    },
  });
}
