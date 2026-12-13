#!/usr/bin/env node
// Adiciona (ou atualiza) uma música na biblioteca do jogo.
//
//   npm run add-song -- "<pasta do Clone Hero>" --youtube <link> [--inicio <s>]
//                       [--nome "..."] [--banda "..."] [--ano 1970]
//
// Copia notes.chart ou notes.mid (e song.ini, se houver) para public/charts/<banda-musica>/,
// confere se o chart é válido e grava a entrada em public/songs.json.
// Nome, banda e ano vêm do song.ini/chart quando não são informados.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIni } from '../src/chart/parseChart.js';
import { ChartSong } from '../src/chart/chartSong.js';
import { validateEntry, parseChartFile } from '../src/chart/library.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const SONGS_JSON = path.join(PUBLIC, 'songs.json');

function fail(msg) {
  console.error(`Erro: ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) fail(`falta o valor de ${a}`);
      opts[a.slice(2)] = v;
      i++;
    } else opts._.push(a);
  }
  return opts;
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'musica';

const opts = parseArgs(process.argv.slice(2));
const dir = opts._[0];
if (!dir || !opts.youtube) {
  console.log('Uso: npm run add-song -- "<pasta do Clone Hero>" --youtube <link> [--inicio <s>] [--nome ".."] [--banda ".."] [--ano 1970]');
  process.exit(dir ? 1 : 0);
}
if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) fail(`pasta não encontrada: ${dir}`);

const files = fs.readdirSync(dir);
const find = (name) => files.find((f) => f.toLowerCase() === name);
// o Clone Hero prefere notes.mid quando a pasta tem os dois
const chartFile = find('notes.mid') || find('notes.chart') || files.find((f) => /\.(chart|midi?)$/i.test(f));
if (!chartFile) fail('não há arquivo .chart ou .mid nessa pasta.');
const chartName = /\.midi?$/i.test(chartFile) ? 'notes.mid' : 'notes.chart';
const iniFile = find('song.ini');

const chartBytes = fs.readFileSync(path.join(dir, chartFile));
const iniText = iniFile ? fs.readFileSync(path.join(dir, iniFile), 'utf8') : '';
const ini = iniText ? parseIni(iniText) : {};

let chart, song;
try {
  chart = parseChartFile(chartBytes.buffer.slice(chartBytes.byteOffset, chartBytes.byteOffset + chartBytes.length), chartFile);
  song = new ChartSong({ chart, ini, fallbackName: path.basename(dir) });
} catch (err) {
  fail(`chart inválido: ${err.message}`);
}

const nome = opts.nome || ini.name || chart.meta.Name || path.basename(dir);
const banda = opts.banda || ini.artist || chart.meta.Artist || '';
if (!banda) fail('não achei a banda no song.ini nem no chart: informe com --banda "..."');
const anoRaw = String(opts.ano || ini.year || chart.meta.Year || '').replace(/\D/g, '');
const ano = anoRaw ? Number(anoRaw) : undefined;

const folder = slug(`${banda} ${nome}`);
const rel = (f) => `charts/${folder}/${f}`;
const entry = {
  nome,
  banda,
  ...(ano ? { ano } : {}),
  youtube: opts.youtube,
  inicioNoVideo: Number(opts.inicio ?? 0),
  chart: rel(chartName),
  ...(iniFile ? { ini: rel('song.ini') } : {}),
};
const problem = validateEntry(entry);
if (problem) fail(problem);

const data = fs.existsSync(SONGS_JSON) ? JSON.parse(fs.readFileSync(SONGS_JSON, 'utf8')) : { songs: [] };
if (!Array.isArray(data.songs)) fail('public/songs.json precisa ter uma lista "songs".');

const out = path.join(PUBLIC, 'charts', folder);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, chartName), chartBytes);
// trocou de formato: remove o arquivo antigo para não ficar lixo na pasta
const other = path.join(out, chartName === 'notes.mid' ? 'notes.chart' : 'notes.mid');
if (fs.existsSync(other)) fs.rmSync(other);
if (iniFile) fs.writeFileSync(path.join(out, 'song.ini'), iniText);

// mesma pasta = mesma música (mesmo que o chart tenha mudado de .chart para .mid)
const i = data.songs.findIndex((s) => s.chart === entry.chart || s.chart?.startsWith(`charts/${folder}/`));
// ajustes feitos à mão no songs.json que o script não conhece continuam valendo
if (i >= 0 && data.songs[i].pularInicio != null) entry.pularInicio = data.songs[i].pularInicio;
if (i >= 0) data.songs[i] = entry;
else data.songs.push(entry);
fs.writeFileSync(SONGS_JSON, JSON.stringify(data, null, 2) + '\n');

console.log(`${i >= 0 ? 'Atualizada' : 'Adicionada'}: ${banda} - ${nome}${ano ? ` (${ano})` : ''}`);
console.log(`  chart: public/${entry.chart} · ${song.instrument.label} · ${song.available.join(', ')}`);
if (song.incomplete.length) console.log(`  aviso: dificuldades inacabadas: ${song.incomplete.join(', ')}`);
