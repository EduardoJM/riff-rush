// Biblioteca de músicas: public/songs.json lista as músicas e aponta para os
// charts em public/charts/. Tudo é servido como arquivo estático.
//
// Formato de cada música em songs.json:
//   {
//     "nome": "Iron Man",
//     "banda": "Black Sabbath",
//     "ano": 1970,                                   (opcional)
//     "youtube": "https://www.youtube.com/watch?v=…",
//     "pularInicio": 2,                              (s; opcional: adianta as notas; negativo atrasa; o vídeo não muda)
//     "chart": "charts/black-sabbath-iron-man/notes.chart",   (.chart ou .mid)
//     "ini": "charts/black-sabbath-iron-man/song.ini", (opcional)
//     "cover": "charts/black-sabbath-iron-man/album.jpg", (opcional: capa do álbum)
//     "charter": "SucreMondes"                       (opcional: quem fez as notas)
//   }
import { messages, UserError } from '../i18n/index.ts';
import type { Messages } from '../i18n/pt.ts';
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
  /** segundos a adiantar as notas (negativo atrasa) */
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
  error: UserError;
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
    throw new UserError(() => messages().errors.fileNotFound(path));
  }
  return res;
}

export const CHART_FILE_RE = /\.(chart|midi?)$/i;
const isMidPath = (p: string): boolean => /\.midi?$/i.test(p);

/** Interpreta o conteúdo de um chart, .chart ou .mid, pela extensão do arquivo. */
export function parseChartFile(buffer: ArrayBuffer, path: string): ParsedChart {
  return isMidPath(path) ? parseMid(buffer) : parseChart(decodeChartText(buffer));
}

/** Confere uma entrada do songs.json; devolve qual é o problema ou null. */
export function validateEntry(entry: unknown): keyof Messages['songsJson'] | null {
  if (!entry || typeof entry !== 'object') {
    return 'invalidEntry';
  }
  const e = entry as Record<string, unknown>;
  if (typeof e.nome !== 'string' || !e.nome.trim()) {
    return 'nome';
  }
  if (typeof e.banda !== 'string' || !e.banda.trim()) {
    return 'banda';
  }
  if (typeof e.chart !== 'string' || !CHART_FILE_RE.test(e.chart)) {
    return 'chart';
  }
  if (typeof e.youtube !== 'string' || !parseYouTubeId(e.youtube)) {
    return 'youtube';
  }
  if (e.pularInicio != null && !Number.isFinite(Number(e.pularInicio))) {
    return 'pularInicio';
  }
  if (e.ini != null && typeof e.ini !== 'string') {
    return 'ini';
  }
  if (e.cover != null && typeof e.cover !== 'string') {
    return 'cover';
  }
  if (e.charter != null && typeof e.charter !== 'string') {
    return 'charter';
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
    throw err instanceof SyntaxError
      ? new UserError(() => messages().errors.songsNotJson(err.message), { cause: err })
      : err;
  }
  const list: unknown = Array.isArray(data) ? data : (data as { songs?: unknown } | null)?.songs;
  if (!Array.isArray(list)) {
    throw new UserError(() => messages().errors.songsNoList);
  }
  return list.map((entry: unknown, i): LibraryEntry => {
    const error = validateEntry(entry);
    if (!error) {
      return normalize(entry as SongJsonEntry);
    }
    const e = entry as { nome?: unknown; banda?: unknown } | null;
    return {
      id: `invalida:${i}`,
      name: (typeof e?.nome === 'string' && e.nome.trim()) || `songs.json #${i + 1}`,
      artist: typeof e?.banda === 'string' ? e.banda : '',
      error: new UserError(() => `songs.json: ${messages().songsJson[error]}`),
    };
  });
}

/**
 * O erro ao carregar uma música vale para sempre? Os do próprio conteúdo
 * (arquivo que não existe, chart ilegível ou sem notas) são UserError e valem.
 * Os outros, como a queda da rede (o fetch rejeita com TypeError), passam:
 * vale tentar de novo.
 */
export function isPermanentLoadError(error: unknown): boolean {
  return error instanceof UserError;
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
