import './style.css';
import { Stage } from './stage.ts';
import { Game, type GameHud, type GameResult, type JudgeKind } from './game.ts';
import {
  DIFFICULTIES, LANE_COLORS, DEFAULT_KEYS, RESERVED_CODES, LEAD_IN,
  type DifficultyKey, type KeyBinding,
} from './config.ts';
import { AudioEngine } from './audio/engine.ts';
import { fetchLibrary, isPlayable, loadLibrarySong, type LibraryEntry } from './chart/library.ts';
import type { ChartSong } from './chart/chartSong.ts';
import type { Beat } from './chart/parseChart.ts';
import { bindKeyboard, buildTouch, keyLabel } from './input.ts';
import {
  GamepadInput, PadButton, DEFAULT_PAD, assignPadButton, getPadSlot, padButtonLabel, padName, padStyle,
  validPadBindings, type PadBindings, type PadSlot,
} from './gamepad.ts';
import { VideoPlayer } from './video.ts';
import { VideoClock } from './clock.ts';
import { Demo, DEMO_LANES } from './demo.ts';
import type { Point } from './utils/math/point.ts';

declare global {
  interface Window {
    /** objetos do jogo para depuração no console (só no `npm run dev`) */
    __riff?: unknown;
  }
}

/** Elemento da página pelo id; falha logo se ele não existir no index.html. */
function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Elemento #${id} não encontrado`);
  }
  return el as T;
}

/** Primeiro elemento dentro de `root` que casa com o seletor; falha se não houver. */
function find<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) {
    throw new Error(`Elemento "${selector}" não encontrado`);
  }
  return el;
}

// ------------------------------------------------------------ configurações

interface Settings {
  difficulty: DifficultyKey;
  keys: KeyBinding[];
  /** botão do controle de cada ação (índices da Gamepad API) */
  pad: PadBindings;
  /** id da última música escolhida */
  song?: string;
}

const SETTINGS_KEY = 'riffrush.settings';
const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as Record<string, unknown>;
// opções de versões antigas que não existem mais
for (const k of ['videos', 'speedMul', 'offset', 'volume']) {
  delete stored[k];
}
const settings = { difficulty: 'expert', ...stored } as unknown as Settings;
const validKeys = (k: unknown): k is KeyBinding[] =>
  Array.isArray(k) && k.length === DEFAULT_KEYS.length &&
  k.every((x: Partial<KeyBinding> | null) => x && typeof x.code === 'string' && typeof x.label === 'string') &&
  new Set(k.map((x: KeyBinding) => x.code)).size === k.length;
if (!validKeys(settings.keys)) {
  settings.keys = DEFAULT_KEYS.map((k) => ({ ...k }));
}
// versão anterior guardava só as pistas (um array)
const storedPad: unknown = Array.isArray(settings.pad) ? { ...DEFAULT_PAD, lanes: settings.pad } : settings.pad;
settings.pad = validPadBindings(storedPad) ? storedPad : { ...DEFAULT_PAD, lanes: [...DEFAULT_PAD.lanes] };
localStorage.removeItem('riffrush.lastChart');
const saveSettings = (): void => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const bestKey = (songId: string, diff: DifficultyKey): string => `riffrush.best.${songId}.${diff}`;
const getBest = (songId: string, diff: DifficultyKey): number => Number(localStorage.getItem(bestKey(songId, diff)) || 0);
const VOLUME = 100; // volume do vídeo do YouTube

// ---------------------------------------------------------------------- HUD

class Hud implements GameHud {
  /** último valor mostrado em cada campo (evita mexer no DOM à toa) */
  private c: Record<string, unknown> = {};
  private readonly el = {
    score: $('score'), combo: $('combo'), mult: $('mult'), energy: $('energy'),
    energyHint: $('energyHint'), progress: $('progress'), judgement: $('judgement'),
    countdown: $('countdown'), status: $('videoStatus'),
  };
  // o que balança junto com os aplausos
  private readonly shakeEls = [$('scene'), $('videoWrap'), $('hud')];
  private zapTimer: number | undefined;

  private _set(k: string, v: unknown, fn: () => void): void {
    if (this.c[k] === v) {
      return;
    }
    this.c[k] = v;
    fn();
  }
  reset(): void { this.c = {}; }
  score(v: number): void { this._set('score', v, () => (this.el.score.textContent = v.toLocaleString('pt-BR'))); }
  combo(v: number): void {
    this._set('combo', v, () => {
      this.el.combo.textContent = String(v);
      this.el.combo.parentElement?.classList.toggle('hot', v >= 30);
    });
  }
  mult(v: number, energy: boolean): void {
    this._set('mult', v + (energy ? 'e' : ''), () => {
      this.el.mult.textContent = 'x' + v;
      this.el.mult.dataset.level = String(Math.min(v, 4));
      this.el.mult.classList.toggle('energy', energy);
      this.el.mult.classList.remove('bump');
      void this.el.mult.offsetWidth;
      this.el.mult.classList.add('bump');
    });
  }
  energy(v: number, active: boolean, ready: boolean): void {
    this._set('energy', Math.round(v * 200), () => (this.el.energy.style.width = v * 100 + '%'));
    this._set('energyState', `${active}${ready}`, () => {
      this.el.energy.parentElement?.classList.toggle('active', active);
      this.el.energy.parentElement?.classList.toggle('ready', ready);
      this.el.energyHint.classList.toggle('show', ready);
    });
  }
  /** Flash elétrico na barra de energia quando ela sobe. */
  energyZap(): void {
    const bar = this.el.energy.parentElement;
    if (!bar) {
      return;
    }
    bar.classList.remove('zap');
    void bar.offsetWidth;
    bar.classList.add('zap');
    clearTimeout(this.zapTimer);
    this.zapTimer = window.setTimeout(() => bar.classList.remove('zap'), 460);
  }
  progress(p: number): void { this._set('progress', Math.round(p * 500), () => (this.el.progress.style.width = Math.min(100, p * 100) + '%')); }
  countdown(v: number): void {
    this._set('countdown', v, () => {
      this.el.countdown.textContent = v ? String(v) : '';
      this.el.countdown.classList.remove('pop');
      if (v) {
        void this.el.countdown.offsetWidth; this.el.countdown.classList.add('pop');
      }
    });
  }
  /** Desloca a tela inteira (pista, vídeo e HUD); 0, 0, 0 volta ao normal. */
  shake(x: number, y: number, deg: number): void {
    const still = !x && !y && !deg;
    const tr = still ? '' : `${x.toFixed(2)}px ${y.toFixed(2)}px`;
    const rot = still ? '' : `${deg.toFixed(3)}deg`;
    for (const el of this.shakeEls) {
      el.style.translate = tr; // propriedades separadas: não brigam com `transform` do CSS
      el.style.rotate = rot;
    }
  }
  status(text: string): void { this._set('status', text, () => (this.el.status.textContent = text)); }
  judge(text: string, cls: JudgeKind): void {
    const el = this.el.judgement;
    el.textContent = text;
    el.className = 'judgement ' + cls;
    void el.offsetWidth;
    el.classList.add('show');
  }
}

// ----------------------------------------------------------------- objetos

const engine = new AudioEngine();
const stage = new Stage($<HTMLCanvasElement>('scene'));
const hud = new Hud();
const video = new VideoPlayer($('videoWrap'));
const game = new Game({ stage, engine, hud, onFinish: showResults });
const demo = new Demo(stage); // pista tocando sozinha na tela inicial
let library: LibraryEntry[] = []; // músicas de songs.json
let entry: LibraryEntry | null = null; // música selecionada na lista
let song: ChartSong | null = null; // música selecionada, já carregada (null enquanto carrega)
const songCache = new Map<string, ChartSong | Error>(); // id → música ou o erro ao carregar

// acesso para depuração no console, só no `npm run dev`
if (import.meta.env.DEV) {
  window.__riff = { game, video, stage, settings };
}

stage.onLayout = () => video.place(stage.videoRect());
video.place(stage.videoRect());

const DIFF_ORDER = Object.keys(DIFFICULTIES) as DifficultyKey[];
/** Dificuldade que será jogada: a escolhida, ou a mais próxima que o chart tenha. */
function playDiff(): DifficultyKey {
  const s = song;
  if (!s || s.hasDifficulty(settings.difficulty)) {
    return settings.difficulty;
  }
  const want = DIFF_ORDER.indexOf(settings.difficulty);
  const closest = DIFF_ORDER.filter((d) => s.hasDifficulty(d))
    .sort((a, b) => Math.abs(DIFF_ORDER.indexOf(a) - want) - Math.abs(DIFF_ORDER.indexOf(b) - want))[0];
  return closest ?? settings.difficulty;
}
const currentLanes = (): number => (song ? song.buildChart(playDiff()).lanes : DIFFICULTIES[settings.difficulty].lanes);
const currentVideo = (): { id: string; offset: number } | null =>
  (entry && isPlayable(entry) ? { id: entry.videoId, offset: entry.videoStart } : null);

// ----------------------------------------------------------------- telas

type Screen = 'home' | 'menu' | 'pause';
const screens: Screen[] = ['home', 'menu', 'pause'];
const isHome = (): boolean => !$('home').classList.contains('hidden');
/** Mostra uma tela por cima do jogo; null = só a partida. */
function show(name: Screen | null): void {
  const menuWasHidden = $('menu').classList.contains('hidden');
  for (const s of screens) {
    $(s).classList.toggle('hidden', s !== name);
  }
  $('hud').classList.toggle('hidden', !(name === null || name === 'pause'));
  stage.setShowcase(name === 'home');
  if (name === 'menu' && menuWasHidden) {
    phoneIn();
  }
}

// ------------------------------------------- celular entrando e saindo da tela

let phoneLeaving = false;

/** O celular (com a mão) sobe do pé da tela. */
function phoneIn(): void {
  const rig = $('phoneRig');
  phoneLeaving = false;
  $('menu').classList.remove('leaving');
  rig.classList.remove('enter', 'leave');
  void rig.offsetWidth; // reinicia a animação
  rig.classList.add('enter');
}

/** O celular desce e sai da tela; depois chama `then`. */
function phoneOut(then: () => void): void {
  if (phoneLeaving) {
    return;
  }
  if ($('menu').classList.contains('hidden')) {
    then();
    return;
  }
  phoneLeaving = true;
  const rig = $('phoneRig');
  $('menu').classList.add('leaving');
  rig.classList.remove('enter');
  rig.classList.add('leave');
  setTimeout(() => {
    if (!phoneLeaving) {
      return;
    } // voltou para o menu no meio da animação
    phoneLeaving = false;
    then();
    if (!game.running && !isHome()) {
      phoneIn();
    } // a partida não começou: o celular volta
  }, 420);
}

// ---------------------------------------------------------------- tela inicial

/** Mostra a tela inicial, com a pista tocando sozinha. */
function goHome(): void {
  show('home');
  stage.build(DEMO_LANES);
  demo.start(idleT);
  $('homePlay').focus({ preventScroll: true });
}

/** Sai da tela inicial: o celular sobe já na página pedida. */
function leaveHome(to: Page): void {
  settingsFromHome = to === 'settings';
  show('menu');
  stage.build(currentLanes());
  goTo(to);
}

/** Capas das músicas na tela inicial; clicar numa já abre a dificuldade dela. */
function renderHomeSongs(): void {
  const playable = library.filter(isPlayable);
  $('homeSongs').hidden = !playable.length;
  $('homeSongCount').textContent = playable.length === 1 ? '1 música para tocar' : `${playable.length} músicas para tocar`;
  $('homeCovers').innerHTML = playable.map((e) => {
    const c = coverOf(e);
    const label = esc(`${e.name} · ${e.artist}`);
    return `<button class="cover" style="--h:${c.hue}" data-id="${esc(e.id)}" title="${label}" aria-label="${label}">${esc(c.initials)}${coverImg(e)}</button>`;
  }).join('');
  for (const img of $('homeCovers').querySelectorAll('img.cover-img')) {
    img.addEventListener('error', () => img.remove(), { once: true });
  }
}

/** Multiplicador e energia da demonstração, nos itens que explicam cada um. */
let homeHudKey = '';
function renderHomeHud(): void {
  const { mult, energy, energyActive } = demo.state;
  const key = `${mult}|${energyActive}|${Math.round(energy * 100)}`;
  if (key === homeHudKey) {
    return;
  }
  homeHudKey = key;
  $('homeMult').textContent = `x${mult * (energyActive ? 2 : 1)}`;
  $('homeMult').dataset.level = String(mult);
  $('homeMult').classList.toggle('energy', energyActive);
  $('homeEnergy').style.width = `${energy * 100}%`;
  $('homeEnergy').parentElement?.classList.toggle('active', energyActive);
}

$('homePlay').addEventListener('click', () => leaveHome('songs'));
$('homeSettings').addEventListener('click', () => leaveHome('settings'));
$('homeCovers').addEventListener('click', (ev) => {
  const b = (ev.target as Element).closest<HTMLElement>('[data-id]');
  if (b) {
    void selectSong(b.dataset.id ?? '');
    leaveHome('diff');
  }
});

let toastTimer: number | undefined;
function toast(msg: string, ms = 2500): void {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.add('hidden'), ms);
}

// --------------------------------------------------- menu: páginas do "celular"

type Page = 'songs' | 'diff' | 'settings' | 'results';
const PAGES: Readonly<Record<Page, string>> = { songs: 'pageSongs', diff: 'pageDiff', settings: 'pageSettings', results: 'pageResults' };
const PAGE_DEPTH: Readonly<Record<Page, number>> = { songs: 0, diff: 1, settings: 1, results: 2 };
let page: Page = 'songs';
let settingsFromHome = false; // configurações abertas pela tela inicial: voltar leva para ela

/** Mostra uma página do menu; as mais "rasas" ficam à esquerda, as outras à direita. */
function goTo(name: Page): void {
  page = name;
  for (const [key, id] of Object.entries(PAGES) as [Page, string][]) {
    const el = $(id);
    el.classList.toggle('active', key === name);
    el.classList.toggle('behind', key !== name && PAGE_DEPTH[key] < PAGE_DEPTH[name]);
    el.inert = key !== name;
  }
  if (name !== 'settings' && (capturing >= 0 || padCapturing)) {
    capturing = -1; padCapturing = null;
    renderKeys(); renderPad();
  }
  // foco no primeiro controle da página, para dar para navegar pelo teclado
  const focus = pageFocusTarget(name);
  setTimeout(() => {
    // sem rolar: o navegador rolaria também o #menu, com o celular ainda subindo
    focus?.focus({ preventScroll: true });
    const list = focus?.closest<HTMLElement>('.page-body');
    if (name === 'songs' && focus && list) {
      // só a lista rola, para a música marcada aparecer no meio
      list.scrollTop = focus.offsetTop - list.offsetTop - (list.clientHeight - focus.offsetHeight) / 2;
    }
  }, 40);
}

/** Controle principal de uma página: onde o foco começa. */
function pageFocusTarget(name: Page): HTMLElement | null {
  switch (name) {
    case 'diff':
      return $('difficulty').querySelector<HTMLElement>('.selected') || $('playBtn');
    case 'results':
      return $('againBtn');
    case 'songs':
      return $('songList').querySelector<HTMLElement>('.song.selected') || $('songList').querySelector<HTMLElement>('.song');
    case 'settings':
      return $('keys').querySelector('button');
  }
}

function menuBack(): void {
  if (page === 'results') {
    goTo('diff');
  } else if (page === 'songs' || (page === 'settings' && settingsFromHome)) {
    phoneOut(goHome);
  } else {
    goTo('songs');
  }
}

document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', menuBack));
$('openSettings').addEventListener('click', () => {
  settingsFromHome = false;
  goTo('settings');
});

// relógio da barra de status
function tickPhoneClock(): void {
  $('phoneClock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
tickPhoneClock();
setInterval(tickPhoneClock, 15000);

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Escapa texto para pôr dentro de HTML. */
const esc = (t: unknown): string => String(t).replace(/[&<>"]/g, (c) => HTML_ESCAPES[c]);
/** Segundos → "m:ss". */
const fmtTime = (d: number): string => `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}`;

/** Capa gerada: iniciais da música sobre um gradiente com a cor tirada do nome. */
function coverOf(e: { name: string; artist: string }): { hue: number; initials: string } {
  let h = 0;
  for (const ch of e.name + e.artist) {
    h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  }
  const initials = e.name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean)
    .slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '♪';
  return { hue: h % 360, initials };
}

/** <img> da capa do álbum, se a música tiver uma no songs.json. */
function coverImg(e: LibraryEntry): string {
  return isPlayable(e) && e.coverUrl
    ? `<img class="cover-img" src="${esc(e.coverUrl)}" alt="" loading="lazy" decoding="async">`
    : '';
}

/** Preenche um elemento .cover: iniciais e, se a música tiver, a capa do álbum por cima. */
function fillCover(el: HTMLElement, e: LibraryEntry | null): void {
  const c = e ? coverOf(e) : { hue: 300, initials: '♪' };
  el.style.setProperty('--h', String(c.hue));
  el.textContent = c.initials;
  if (e && isPlayable(e) && e.coverUrl) {
    const img = document.createElement('img');
    img.className = 'cover-img';
    img.alt = '';
    img.decoding = 'async';
    // capa que não carregou: tira a imagem e ficam as iniciais por baixo
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = e.coverUrl;
    el.append(img);
  }
}

function refreshMenu(): void {
  renderSongList();
  renderDiffPage();
  renderKeys();
  if (!isHome()) {
    stage.build(currentLanes()); // na tela inicial a pista é a da demonstração
  }
  renderPad();
}

function renderSongList(): void {
  $('songCount').textContent = library.length ? `${library.length} ${library.length === 1 ? 'música' : 'músicas'}` : '';
  if (!library.length) {
    return;
  } // mensagem de lista vazia/erro já está na tela
  $('songList').innerHTML = library.map((e) => {
    const s = songCache.get(e.id);
    const c = coverOf(e);
    const sub = s instanceof Error ? s.message : [e.artist, isPlayable(e) && e.year].filter(Boolean).join(' · ');
    const cls = ['song', entry?.id === e.id && 'selected', s instanceof Error && 'broken'].filter(Boolean).join(' ');
    return `<button class="${cls}" data-id="${esc(e.id)}">
      <span class="cover" style="--h:${c.hue}">${esc(c.initials)}${coverImg(e)}</span>
      <span class="song-text"><strong>${esc(e.name)}</strong><span>${esc(sub)}</span></span>
      <span class="song-chev" aria-hidden="true">›</span></button>`;
  }).join('');
  // capa que não carregou: tira a imagem e ficam as iniciais por baixo
  for (const img of $('songList').querySelectorAll('img.cover-img')) {
    img.addEventListener('error', () => img.remove(), { once: true });
  }
}

/** Linha de dados da música: instrumento, duração e BPM, ou por que não há. */
function songMeta(loaded: ChartSong | null, err: Error | null): string {
  if (err) {
    return err.message;
  }
  return loaded
    ? `${loaded.instrument.label} · ${fmtTime(loaded.length)} · ${Math.round(loaded.bpm)} BPM`
    : 'Carregando chart…';
}

/** Recorde da dificuldade, ou por que ela não pode ser jogada (com a explicação em `title`). */
function diffNote(loaded: ChartSong | null, d: DifficultyKey): { note: string; title: string } {
  if (!loaded) {
    return { note: '', title: '' };
  }
  if (loaded.incomplete.includes(d)) {
    return { note: 'inacabada', title: 'Dificuldade inacabada neste chart (quase sem notas)' };
  }
  if (!loaded.hasDifficulty(d)) {
    return { note: 'não tem', title: 'Este chart não tem essa dificuldade' };
  }
  const best = getBest(loaded.id, d);
  return { note: best ? `★ ${best.toLocaleString('pt-BR')}` : '', title: '' };
}

/** Por que ainda não dá para jogar a música; vazio se dá. */
function playHint(e: LibraryEntry, loaded: ChartSong | null, err: Error | null): string {
  if (e.error) {
    return 'Corrija essa música no songs.json';
  }
  if (err) {
    return 'O chart dessa música não pôde ser lido';
  }
  return loaded ? '' : 'Carregando chart…';
}

function renderDiffPage(): void {
  if (!entry) {
    return;
  }
  const loaded = song;
  fillCover($('heroCover'), entry);
  $('heroTitle').textContent = entry.name;
  $('heroArtist').textContent = [entry.artist, isPlayable(entry) && entry.year].filter(Boolean).join(' · ');
  const cached = songCache.get(entry.id);
  const err = cached instanceof Error ? cached : null;
  // criador das notas: do songs.json ou, com o chart carregado, do próprio chart
  const charter = (loaded?.charter || (isPlayable(entry) && entry.charter) || '').trim();
  $('heroCharter').textContent = charter ? `Notas por ${charter}` : '';
  $('heroCharter').hidden = !charter || !!err;
  $('heroMeta').textContent = songMeta(loaded, err);
  $('heroMeta').classList.toggle('bad', !!err);

  const diff = playDiff();
  document.querySelectorAll<HTMLButtonElement>('#difficulty button').forEach((b) => {
    const d = b.dataset.diff as DifficultyKey;
    const has = !!loaded && loaded.hasDifficulty(d);
    b.disabled = !has;
    b.classList.toggle('selected', has && d === diff);
    find(b, '.diff-lanes').textContent = `${has ? loaded.buildChart(d).lanes : DIFFICULTIES[d].lanes} pistas`;
    const { note, title } = diffNote(loaded, d);
    find(b, '.diff-best').textContent = note;
    b.title = title;
  });

  const hint = playHint(entry, loaded, err);
  $<HTMLButtonElement>('playBtn').disabled = !!hint;
  $('playHint').textContent = hint;
  // enquanto o chart carregava os botões estavam desabilitados e o foco se perdeu
  if (page === 'diff' && (document.activeElement === document.body || document.activeElement === null)) {
    pageFocusTarget('diff')?.focus({ preventScroll: true });
  }
}

async function selectSong(id: string): Promise<void> {
  entry = library.find((e) => e.id === id) || null;
  song = null;
  if (!entry) {
    refreshMenu();
    return;
  }
  settings.song = entry.id;
  saveSettings();
  const cached = songCache.get(entry.id);
  // (entradas com erro no songs.json já estão no cache, como Error)
  if (cached || !isPlayable(entry)) {
    if (cached && !(cached instanceof Error)) {
      song = cached;
    }
    refreshMenu();
    return;
  }
  refreshMenu();
  const e = entry;
  let loaded: ChartSong | Error;
  try {
    loaded = await loadLibrarySong(e);
  } catch (err) {
    console.error(err);
    loaded = err instanceof Error ? err : new Error(String(err));
  }
  songCache.set(e.id, loaded);
  if (entry !== e) {
    return;
  } // o jogador já escolheu outra música
  if (!(loaded instanceof Error)) {
    song = loaded;
  }
  refreshMenu();
}

$('songList').addEventListener('click', (ev) => {
  const b = (ev.target as Element).closest<HTMLElement>('.song[data-id]');
  if (!b || game.running) {
    return;
  }
  void selectSong(b.dataset.id ?? '');
  goTo('diff');
});

async function initLibrary(): Promise<void> {
  try {
    library = await fetchLibrary();
    for (const e of library) {
      if (e.error) {
        console.warn(`${e.name}: ${e.error}`);
        songCache.set(e.id, new Error(e.error));
      }
    }
  } catch (err) {
    console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    $('songList').innerHTML = `<div class="song-empty">Não foi possível carregar a lista de músicas: ${esc(message)}</div>`;
    return;
  }
  if (!library.length) {
    $('songList').innerHTML = `<div class="song-empty">Nenhuma música na lista. Coloque o chart em
      <code>public/charts/</code> e cadastre a música em <code>public/songs.json</code>.</div>`;
    return;
  }
  // a última música jogada fica marcada na lista
  entry = library.find((e) => e.id === settings.song) || null;
  refreshMenu();
  renderHomeSongs();
  if (page === 'songs' && !isHome()) {
    pageFocusTarget('songs')?.focus({ preventScroll: true });
  }
}

// ------------------------------------------------------------- partida

const isTouch = window.matchMedia('(pointer: coarse)').matches;

function startGame(): void {
  const vid = currentVideo();
  if (!song || !vid?.id) {
    return;
  }
  stopCelebration();
  engine.ensure();
  hud.reset();
  game.setup(song, playDiff());
  if (isTouch) {
    buildTouch($('touch'), game.lanes, settings.keys, {
      onPress: (l) => game.press(l),
      onRelease: (l) => game.release(l),
      onEnergy: () => game.activateEnergy(),
    });
  }
  show(null);
  hud.judge('', '');
  stage.setVideoMode(true);

  const onError = (err: unknown): void => {
    if (game.clock !== clock) {
      return;
    } // partida já foi trocada
    toast((err instanceof Error && err.message) || 'Não foi possível carregar o vídeo.', 6000);
    toMenu();
  };
  const clock = new VideoClock(video, { startInVideo: vid.offset || 0, leadIn: LEAD_IN, onError });
  game.start(clock);
  clock.load(vid.id, VOLUME).catch(onError);
}

function togglePause(): void {
  if (!game.running) {
    return;
  }
  if (game.paused) {
    show(null);
    game.resume();
  } else {
    game.pause();
    show('pause');
    $('resumeBtn').focus({ preventScroll: true });
  }
}

function leaveGame(): void {
  game.stop();
  stage.setVideoMode(false);
}

function toMenu(): void {
  leaveGame();
  show('menu');
  refreshMenu();
}

function showResults(r: GameResult): void {
  leaveGame();
  const prev = getBest(r.songId, r.diffKey);
  const record = r.score > prev;
  if (record) {
    localStorage.setItem(bestKey(r.songId, r.diffKey), String(r.score));
  }
  fillCover($('resCover'), entry);
  $('resTitle').textContent = song?.title ?? '';
  $('resMeta').textContent = [entry?.artist, DIFFICULTIES[r.diffKey].label].filter(Boolean).join(' · ');
  $('resAcc').textContent = (r.accuracy * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
  $('resStars').innerHTML = '★'.repeat(r.stars) + '<span>' + '★'.repeat(5 - r.stars) + '</span>';
  $('resScore').textContent = r.score.toLocaleString('pt-BR');
  const prevText = prev ? `Recorde: ${prev.toLocaleString('pt-BR')}` : '';
  $('resRecord').textContent = record ? 'NOVO RECORDE!' : prevText;
  const comments = audienceComments(r, record);
  $('resCount').textContent = `· ${comments.length}`;
  $('resFeed').innerHTML = comments.map((cm, i) => {
    const hue = [...cm.who].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
    const initials = cm.who.split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase();
    return `<li class="comment" style="--i:${i}">
      <span class="avatar" style="--h:${hue}">${esc(initials)}</span>
      <div class="comment-body">
        <div class="comment-head"><strong>${esc(cm.who)}</strong><small>${i ? `${i} min` : 'agora'}</small></div>
        <p>${esc(cm.text)}</p>
        <div class="comment-foot"><span class="tag">${esc(cm.tag)}</span><span class="likes">♥ ${cm.likes.toLocaleString('pt-BR')}</span></div>
      </div></li>`;
  }).join('');
  find($('pageResults'), '.page-body').scrollTop = 0;
  show('menu');
  refreshMenu();
  goTo('results');
  celebrate(r.stars);
}

// ------------------------------------- fim da música: aplausos, tremor e raios

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
let celebration: { stop(): void } | null = null; // comemoração em andamento

/**
 * Comemoração quando o celular abre no fim da música: aplausos, tela
 * chacoalhando e raios. Mais estrelas = mais forte.
 */
function celebrate(stars: number): void {
  stopCelebration();
  const power = 0.6 + stars * 0.1; // 0,7 … 1,1
  void engine.playApplause(4);
  if (REDUCED_MOTION.matches) {
    return;
  }

  const timers: number[] = [];
  let raf = 0;
  const els = [$('scene'), $('menu')];
  const t0 = performance.now() / 1000;
  const DELAY = 0.35, DUR = 2.2; // começa quando o celular chega

  const shakeFrame = (): void => {
    const e = performance.now() / 1000 - t0 - DELAY;
    if (e >= DUR) {
      clear();
      return;
    }
    if (e >= 0) {
      // golpe forte no começo, que vai morrendo; frequências altas = chacoalhar
      const env = Math.min(1, e / 0.08) * (1 - e / DUR) ** 2;
      const a = 14 * power * env;
      const w = 2 * Math.PI;
      const x = a * (Math.sin(w * 7.3 * e) + 0.5 * Math.sin(w * 13.1 * e + 1.7));
      const y = a * 0.7 * Math.sin(w * 9.7 * e + 0.6);
      const r = 1.2 * power * env * Math.sin(w * 5.9 * e + 2.1);
      for (const el of els) {
        el.style.translate = `${x.toFixed(2)}px ${y.toFixed(2)}px`;
        el.style.rotate = `${r.toFixed(3)}deg`;
      }
    }
    raf = requestAnimationFrame(shakeFrame);
  };
  const clear = (): void => {
    cancelAnimationFrame(raf);
    for (const el of els) {
      el.style.translate = el.style.rotate = '';
    }
  };
  raf = requestAnimationFrame(shakeFrame);

  // raios: o primeiro junto com a chegada do celular, depois alguns soltos
  const strikes = 3 + Math.round(stars * 0.8);
  for (let i = 0; i < strikes; i++) {
    const at = i === 0 ? DELAY : DELAY + 0.15 + Math.random() * (DUR + 0.3);
    // 1 raio, às vezes 2 juntos
    timers.push(window.setTimeout(() => lightning(i === 0 ? 2 : 1 + Number(Math.random() < 0.35)), at * 1000));
  }

  celebration = {
    stop() {
      timers.forEach(clearTimeout);
      clear();
      $('storm').replaceChildren();
    },
  };
}

function stopCelebration(): void {
  celebration?.stop();
  celebration = null;
  engine.stopApplause();
}

/** Caminho em zigue-zague de um raio (coordenadas de 0 a 100 na tela). */
function boltPath(x: number, y: number, len: number, spread: number): Point[] {
  const pts: Point[] = [{ x, y }];
  const steps = 9 + Math.floor(Math.random() * 5);
  for (let i = 1; i <= steps; i++) {
    x += (Math.random() - 0.5) * spread;
    y += len / steps;
    pts.push({ x, y });
  }
  return pts;
}
const ptsAttr = (pts: Point[]): string => pts.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** Um raio (ou mais, ao mesmo tempo) com clarão na tela. */
function lightning(count = 1): void {
  const storm = $('storm');
  const wide = innerWidth > 700;
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.classList.add('bolt');
  svg.style.setProperty('--c', Math.random() < 0.5 ? 'var(--cyan)' : 'var(--pink)');
  for (let k = 0; k < count; k++) {
    // em tela larga, nas laterais (fora do celular); em tela estreita, em qualquer lugar
    const right = k % 2 === 1 || Math.random() >= 0.5;
    const sideX = (right ? 70 : 5) + Math.random() * 25;
    const x = wide ? sideX : 10 + Math.random() * 80;
    const main = boltPath(x, -2, 55 + Math.random() * 35, 9);
    const lines = [main];
    // galhos saindo do raio principal
    for (let b = 0; b < 2; b++) {
      const { x: bx, y: by } = main[2 + Math.floor(Math.random() * (main.length - 4))];
      lines.push(boltPath(bx, by, 12 + Math.random() * 18, 7));
    }
    lines.forEach((pts, i) => {
      for (const cls of ['glow', 'core']) {
        const pl = document.createElementNS(svgNS, 'polyline');
        pl.setAttribute('points', ptsAttr(pts));
        pl.setAttribute('class', cls + (i ? ' branch' : ''));
        svg.append(pl);
      }
    });
  }
  const flash = document.createElement('div');
  flash.className = 'flash';
  storm.append(flash, svg);
  setTimeout(() => { svg.remove(); flash.remove(); }, 700);
}

// ------------------------------------------------- comentários da plateia

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const pl = (n: number, one: string, many: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const AUDIENCE = [
  'Rafa Distorção', 'Bia do Gargarejo', 'Tio do Air Guitar', 'Jéssica Headbanger', 'Marcão da Grade',
  'Lu Palhetada', 'Dudu Moshpit', 'Carol Riff', 'Seu Valdir', 'Nina Amplificada', 'Téo Backstage', 'Paty Pogo',
];

/** Transforma as estatísticas da partida em comentários de quem assistiu. */
interface AudienceComment {
  text: string;
  /** etiqueta com o número que inspirou o comentário */
  tag: string;
  /** quem comentou */
  who: string;
  likes: number;
}

/** Comentário sobre a maior sequência sem errar. */
function comboComment(n: number, r: GameResult): string {
  if (r.miss === 0 && n === r.total) {
    return `FULL COMBO! ${pl(n, 'nota', 'notas')} seguidas sem errar NENHUMA. Como??`;
  }
  if (n >= 100) {
    return pick([`Aquela sequência de ${n} notas sem errar me deu arrepio 🤯`,
      `Contei ${n} notas seguidas sem vacilar. Contei mesmo, sou chato.`]);
  }
  return n >= 30
    ? `Teve um trecho com ${n} notas certinhas em sequência, a galera foi à loucura!`
    : `A maior sequência foi de ${pl(n, 'nota', 'notas')}… faltou embalar 😅`;
}

/** Comentário sobre as notas no tempo exato. */
function perfectComment(p: number, total: number): string {
  if (p / total >= 0.6) {
    return pick([`${p} notas cravadas no tempo exato. É um metrônomo humano?`,
      `Fiquei de olho: ${p} notas PERFEITAS. Respeito.`]);
  }
  return p / total >= 0.3
    ? `${pl(p, 'nota perfeita', 'notas perfeitas')}, o resto foi quase lá. Bonito de ver.`
    : `Só ${pl(p, 'nota', 'notas')} no tempo certinho… o baterista ficou perdido.`;
}

/** Comentário sobre as notas um pouco fora do tempo. */
function goodComment(g: number, total: number): string {
  if (g === 0) {
    return 'Nenhuma nota "mais ou menos". Ou cravava, ou cravava.';
  }
  if (g / total >= 0.4) {
    return `${pl(g, 'nota', 'notas')} um tiquinho fora do tempo, mas o feeling tava lá 🎸`;
  }
  return `${g === 1 ? 'Uma nota meio atrasada' : `Umas ${g} notas meio atrasadas`}, ninguém percebeu. Só eu.`;
}

/** Comentário sobre as notas erradas. */
function missComment(m: number, total: number): string {
  if (m === 0) {
    return 'Zero erros. ZERO. Isso foi playback, só pode.';
  }
  if (m / total <= 0.05) {
    return `Errou só ${pl(m, 'nota', 'notas')}, nem deu pra notar.`;
  }
  return m / total <= 0.2
    ? `${pl(m, 'nota ficou', 'notas ficaram')} pelo caminho, mas o show seguiu 💪`
    : `${pl(m, 'nota errada', 'notas erradas')}… o baixista olhou feio a noite toda.`;
}

function audienceComments(r: GameResult, record: boolean): AudienceComment[] {
  const total = r.total || 1;
  const list: { text: string; tag: string }[] = [];
  const add = (text: string, tag: string): void => {
    list.push({ text, tag });
  };

  if (record) {
    add(pick([
      'NOVO RECORDE! Eu estava lá, vou contar pros meus netos 🙌',
      'Melhor apresentação dessa música até hoje. Tá registrado!',
    ]), `Recorde · ${r.score.toLocaleString('pt-BR')}`);
  }

  const byStars: Record<number, string[]> = {
    5: ['Melhor show da minha vida. Sem exagero.', 'Eu chorei. Meu amigo chorou. O segurança chorou.',
      'Isso não foi um show, foi uma experiência religiosa 🤘'],
    4: ['Showzaço! Valeu cada centavo do ingresso.', 'Mandou muito bem, quero ver de novo!',
      'Saí rouco de tanto cantar junto 🔥'],
    3: ['Show bom, teve seus momentos.', 'Curti, mas sei que dá pra ir além 👀', 'Foi legal! Ensaia mais um pouquinho e volta.'],
    2: ['Teve hora que eu não reconheci a música…', 'Pelo menos a bebida tava gelada.', 'Fui ao banheiro e não perdi nada 😬'],
    1: ['Pedi reembolso.', 'Acho que a banda esqueceu de ensaiar…', 'Meu ouvido ainda tá se recuperando.'],
  };
  add(pick(byStars[r.stars]), `Satisfação · ${(r.accuracy * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);

  add(comboComment(r.maxCombo, r), `Maior combo · ${r.maxCombo}`);
  add(perfectComment(r.perfect, total), `Perfeitos · ${r.perfect}`);
  add(goodComment(r.good, total), `Bons · ${r.good}`);
  add(missComment(r.miss, total), `Erros · ${r.miss}`);

  const names = [...AUDIENCE].sort(() => Math.random() - 0.5);
  return list.map((c, i) => ({
    ...c,
    who: names[i % names.length],
    likes: Math.round((20 + r.stars * r.stars * 30) * (0.4 + Math.random()) * (i === 0 ? 2 : 1)),
  }));
}

// ------------------------------------------------------------- menu

document.querySelectorAll<HTMLButtonElement>('#difficulty button').forEach((b) =>
  b.addEventListener('click', () => {
    settings.difficulty = b.dataset.diff as DifficultyKey;
    saveSettings();
    refreshMenu();
  }),
);
// clique duplo numa dificuldade já começa a partida
$('difficulty').addEventListener('dblclick', (e) => {
  if ((e.target as Element).closest('button:not(:disabled)') && !$<HTMLButtonElement>('playBtn').disabled) {
    phoneOut(startGame);
  }
});

$('playBtn').addEventListener('click', () => {
  capturing = -1;
  phoneOut(startGame);
});
$('againBtn').addEventListener('click', () => phoneOut(startGame));
$('menuBtn').addEventListener('click', () => goTo('songs'));
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', startGame);
$('quitBtn').addEventListener('click', toMenu);
$('pauseBtn').addEventListener('click', togglePause);

// ------------------------------------------------------- remapear teclas

let capturing = -1; // pista aguardando nova tecla, ou -1

function renderKeys(): void {
  $('keys').innerHTML = settings.keys
    .map((k, i) =>
      `<button class="keybind${capturing === i ? ' capturing' : ''}" data-lane="${i}" style="--c:${LANE_COLORS[i]}"
        title="Clique para trocar a tecla da pista ${i + 1}">${capturing === i ? '…' : k.label}</button>`)
    .join('');
  $('homeKeys').innerHTML = settings.keys
    .map((k, i) => `<span style="--c:${LANE_COLORS[i]}">${esc(k.label)}</span>`)
    .join('');
  const custom = settings.keys.some((k, i) => k.code !== DEFAULT_KEYS[i].code);
  $('resetKeys').classList.toggle('hidden', !custom);
  $('keysHint').textContent = capturing >= 0
    ? `Aperte a nova tecla para a pista ${capturing + 1} (Esc cancela)`
    : 'Clique numa pista para trocar a tecla. Com 3 ou 4 pistas valem as primeiras.';
}

$('keys').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('.keybind');
  if (!b) {
    return;
  }
  const lane = Number(b.dataset.lane);
  capturing = capturing === lane ? -1 : lane;
  padCapturing = null;
  renderKeys();
  renderPad();
});

$('resetKeys').addEventListener('click', () => {
  settings.keys = DEFAULT_KEYS.map((k) => ({ ...k }));
  capturing = -1;
  saveSettings();
  renderKeys();
});

function captureKey(e: KeyboardEvent): boolean {
  // esperando um botão do controle: Esc cancela
  if (padCapturing && e.code === 'Escape') {
    padCapturing = null;
    renderPad();
    return true;
  }
  if (capturing < 0) {
    return false;
  }
  if (e.code === 'Escape') {
    capturing = -1;
    renderKeys();
    return true;
  }
  if (RESERVED_CODES.includes(e.code)) {
    toast('Essa tecla é reservada (Espaço/Enter/Shift direito = Energia, Esc = pausa).');
    return true;
  }
  const next = { code: e.code, label: keyLabel(e) };
  // se a tecla já estava em outra pista, as duas trocam de lugar
  const other = settings.keys.findIndex((k) => k.code === e.code);
  if (other >= 0 && other !== capturing) {
    settings.keys[other] = settings.keys[capturing];
  }
  settings.keys[capturing] = next;
  capturing = -1;
  saveSettings();
  renderKeys();
  return true;
}

bindKeyboard({
  getKeys: () => settings.keys,
  onCapture: captureKey,
  onPress: (l) => game.press(l),
  onRelease: (l) => game.release(l),
  onEnergy: () => game.activateEnergy(),
  // Esc: pausa durante a partida; no menu, volta uma página
  onPause: () => {
    if (game.running) {
      togglePause();
    } else if (!$('menu').classList.contains('hidden')) {
      menuBack();
    }
  },
  isPlaying: () => game.running && !game.paused,
});

// ------------------------------------- navegar pelo menu com teclado/controle
// ↑/↓ (ou ←/→) andam pelos botões da tela, Enter/A aperta, Backspace/B volta.
// Vale no celular do menu (inclusive no relatório do fim da música) e na pausa.

type NavScreen = Screen;

/** Tela que dá para navegar agora, se houver. */
function navScreen(): NavScreen | null {
  if (capturing >= 0 || padCapturing) {
    return null; // a próxima tecla/botão vai para uma pista
  }
  if (game.running) {
    return game.paused && !$('pause').classList.contains('hidden') ? 'pause' : null;
  }
  if (isHome()) {
    return 'home';
  }
  return phoneLeaving || $('menu').classList.contains('hidden') ? null : 'menu';
}

/** Botões da tela, na ordem em que aparecem. */
function screenControls(where: NavScreen): HTMLElement[] {
  const root = where === 'menu' ? $(PAGES[page]) : $(where);
  return [...root.querySelectorAll<HTMLElement>('button:not(:disabled)')]
    .filter((b) => b.getClientRects().length > 0);
}

/** Botão da tela que está com o foco, ou o principal dela. */
function focusedControl(where: NavScreen): HTMLElement | null {
  const el = document.activeElement;
  if (el instanceof HTMLElement && screenControls(where).includes(el)) {
    return el;
  }
  switch (where) {
    case 'pause':
      return $('resumeBtn');
    case 'home':
      return $('homePlay');
    case 'menu':
      return pageFocusTarget(page);
  }
}

/** Usuário navegando por teclado/controle: mostra o anel de foco. Um clique esconde. */
function markNavInput(): void {
  document.body.classList.add('nav-input');
}
window.addEventListener('pointerdown', () => document.body.classList.remove('nav-input'));

function moveFocus(where: NavScreen, step: 1 | -1): void {
  markNavInput();
  const items = screenControls(where);
  const current = focusedControl(where);
  const i = current ? items.indexOf(current) : -1;
  const next = items[Math.min(items.length - 1, Math.max(0, i + step))];
  if (!next) {
    return;
  }
  next.focus();
  // na tela de dificuldade, passar por uma dificuldade já seleciona
  if (next.closest('#difficulty')) {
    next.click();
  }
}

function activateFocused(where: NavScreen): void {
  markNavInput();
  const target = focusedControl(where);
  // Enter/A numa dificuldade já começa a partida
  (target?.closest('#difficulty') ? $('playBtn') : target)?.click();
}

function navBack(where: NavScreen): void {
  if (where === 'pause') {
    togglePause();
  } else if (where === 'menu') {
    menuBack();
  }
}

window.addEventListener('keydown', (e) => {
  const where = navScreen();
  // tecla já usada (troca de tecla da pista) ou nada para navegar
  if (e.defaultPrevented || !where || e.altKey || e.ctrlKey || e.metaKey) {
    return;
  }
  if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
    moveFocus(where, e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : -1);
  } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    e.preventDefault();
    if (!e.repeat) {
      activateFocused(where);
    }
  } else if (e.code === 'Backspace') {
    e.preventDefault();
    navBack(where);
  }
});

// ------------------------------------------------------------- controle

/** ação esperando o novo botão do controle, ou null */
let padCapturing: PadSlot | null = null;

const PAD_ACTIONS: readonly { slot: PadSlot; name: string }[] = [
  { slot: 'energy', name: 'Energia' },
  { slot: 'pause', name: 'Pausar' },
  { slot: 'confirm', name: 'Escolher (menu)' },
  { slot: 'back', name: 'Voltar (menu)' },
];

/** Nome de uma ação, para as mensagens. */
function padSlotName(slot: PadSlot): string {
  return slot.startsWith('lane:') ? `pista ${Number(slot.slice(5)) + 1}`
    : (PAD_ACTIONS.find((a) => a.slot === slot)?.name ?? slot).toLowerCase();
}

function renderPad(): void {
  const pad = gamepad.pad;
  const style = padStyle(pad);
  const label = (slot: PadSlot): string => padCapturing === slot ? '…' : esc(padButtonLabel(getPadSlot(settings.pad, slot), style));
  const cls = (slot: PadSlot): string => `keybind padbind${padCapturing === slot ? ' capturing' : ''}`;
  $('padStatus').textContent = pad ? `${padName(pad)} conectado` : 'Nenhum controle. Conecte um e aperte qualquer botão dele.';
  $('padStatus').classList.toggle('on', !!pad);
  $('padKeys').innerHTML = settings.pad.lanes
    .map((_, i) => {
      const slot: PadSlot = `lane:${i}`;
      return `<button class="${cls(slot)}" data-slot="${slot}" style="--c:${LANE_COLORS[i]}"
        title="Clique para trocar o botão da pista ${i + 1}">${label(slot)}</button>`;
    })
    .join('');
  $('padActions').innerHTML = PAD_ACTIONS
    .map(({ slot, name }) => `<div class="pad-row"><span>${esc(name)}</span>
      <button class="${cls(slot)}" data-slot="${slot}" title="Clique para trocar o botão">${label(slot)}</button></div>`)
    .join('');
  const custom = JSON.stringify(settings.pad) !== JSON.stringify(DEFAULT_PAD);
  $('resetPad').textContent = 'Restaurar padrão';
  $('resetPad').classList.toggle('hidden', !custom);
  $('padHint').textContent = padCapturing
    ? `Aperte no controle o novo botão para ${padSlotName(padCapturing)} (Esc cancela)`
    : 'Clique numa ação para trocar o botão. O direcional e o analógico esquerdo andam pelos menus.';
}

$('padSettings').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('.padbind');
  if (!b) {
    return;
  }
  const slot = b.dataset.slot as PadSlot;
  capturing = -1;
  padCapturing = padCapturing === slot ? null : slot;
  renderKeys();
  renderPad();
});

$('resetPad').addEventListener('click', () => {
  settings.pad = { ...DEFAULT_PAD, lanes: [...DEFAULT_PAD.lanes] };
  padCapturing = null;
  saveSettings();
  renderPad();
});

/** Botão apertado enquanto uma ação espera o novo botão. */
function capturePadButton(button: number): boolean {
  const slot = padCapturing;
  if (!slot) {
    return false;
  }
  const r = assignPadButton(settings.pad, slot, button);
  if (!r.ok) {
    // ações que já usam o botão (trocar com elas deixaria outro botão repetido)
    const slots: PadSlot[] = [...settings.pad.lanes.map((_, i): PadSlot => `lane:${i}`), ...PAD_ACTIONS.map((x) => x.slot)];
    const users = slots.filter((x) => x !== slot && getPadSlot(settings.pad, x) === button).map(padSlotName);
    toast(r.conflict
      ? `Esse botão já é usado em ${users.join(' e ')}. Troque ${users.length > 1 ? 'uma delas' : 'essa ação'} antes.`
      : 'O botão central do controle não pode ser usado.', 4000);
    return true;
  }
  settings.pad = r.bindings;
  padCapturing = null;
  saveSettings();
  renderPad();
  // devolve o foco para a ação, para seguir navegando pelo controle
  $('padSettings').querySelector<HTMLElement>(`[data-slot="${slot}"]`)?.focus();
  return true;
}

const gamepad = new GamepadInput({
  getBindings: () => settings.pad,
  isPlaying: () => game.running && !game.paused,
  onPress: (l) => game.press(l),
  onRelease: (l) => game.release(l),
  onEnergy: () => game.activateEnergy(),
  // pausa/continua a partida; na tela inicial, entra no menu; no menu, volta uma página
  onPause: () => {
    const where = navScreen();
    if (game.running) {
      togglePause();
    } else if (where === 'home') {
      leaveHome('songs');
    } else if (where === 'menu') {
      menuBack();
    }
  },
  onButton: (button, repeat) => {
    if (!repeat && capturePadButton(button)) {
      return true;
    }
    const where = navScreen();
    if (!where) {
      return false;
    }
    if (button === PadButton.Up || button === PadButton.Left) {
      moveFocus(where, -1);
    } else if (button === PadButton.Down || button === PadButton.Right) {
      moveFocus(where, 1);
    } else if (button === settings.pad.confirm) {
      activateFocused(where);
    } else if (button === settings.pad.back) {
      navBack(where);
    } else {
      return false;
    }
    return true;
  },
  onChange: (pad) => {
    renderPad();
    toast(pad ? `${padName(pad)} conectado` : 'Controle desconectado');
  },
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.running && !game.paused) {
    togglePause();
  }
});

// ------------------------------------------------------------------ loop

// Pista rolando no menu (modo "vitrine")
const idleBeats: Beat[] = Array.from({ length: 4000 }, (_, i) => ({ time: i * 0.5, strong: i % 4 === 0 }));
let idleT = 0;
let last = performance.now();

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  gamepad.poll();
  if (game.running) {
    if (!game.paused) {
      game.update(dt);
    }
    stage.render(dt, game.view());
  } else {
    idleT += dt;
    const home = isHome();
    if (home) {
      demo.update(idleT, dt);
      renderHomeHud();
    }
    stage.render(dt, home ? { t: idleT, speed: 8, beats: idleBeats, ...demo.state } : { t: idleT, speed: 8, notes: [], beats: idleBeats, mult: 1, energyActive: false });
  }
  requestAnimationFrame(frame);
}

goHome();
stage.resize(); // a pista já nasce no lugar da tela inicial
refreshMenu();
void initLibrary();
requestAnimationFrame(frame);
