import './style.css';
import { Stage } from './stage.ts';
import { Game, type GameResult } from './game.ts';
import { DIFFICULTIES, LEAD_IN, type DifficultyKey } from './config.ts';
import { AudioEngine } from './audio/engine.ts';
import { fetchLibrary, isPermanentLoadError, isPlayable, loadLibrarySong, type LibraryEntry } from './chart/library.ts';
import type { ChartSong } from './chart/chartSong.ts';
import { bindKeyboard, buildTouch } from './input.ts';
import { GamepadInput, PadButton, padName } from './gamepad.ts';
import { VideoPlayer } from './video.ts';
import { VideoClock } from './clock.ts';
import { Demo, DEMO_LANES } from './demo.ts';
import {
  LANGUAGES, UserError, detectLanguage, errorText, formatNumber, formatTime, getLanguage, isLanguageCode, messages, setLanguage,
} from './i18n/index.ts';
import { $, find } from './dom.ts';
import { Hud } from './hud/hud.ts';
import { LoadingScreen } from './loading/loadingScreen.ts';
import { ConcertScene } from './scenes/concertScene.ts';
import { CrowdScene } from './scenes/crowdScene.ts';
import { IntroScene } from './scenes/introScene.ts';
import { SceneDirector } from './scenes/sceneDirector.ts';
import { SkylineScene } from './scenes/skylineScene.ts';
import { ControlsSettings } from './menu/controlsSettings.ts';
import { coverImage, coverOf, fillCover } from './menu/covers.ts';
import { MenuNavigation, type NavigableScreen } from './menu/navigation.ts';
import { Phone } from './menu/phone.ts';
import { Celebration } from './results/celebration.ts';
import { renderResults } from './results/resultsPage.ts';
import { getBest, loadSettings, saveBest, saveSettings as storeSettings } from './settings.ts';
import { toast } from './toast.ts';
import { menuBeatsAround } from './track/menuBeats.ts';
import { escapeHtml } from './utils/html.ts';

declare global {
  interface Window {
    /** objetos do jogo para depuração no console (só no `npm run dev`) */
    __riff?: unknown;
  }
}

// ------------------------------------------------------------ configurações

const settings = loadSettings();
setLanguage(settings.lang ?? detectLanguage()); // antes de tudo: preenche os textos do index.html
const saveSettings = (): void => storeSettings(settings);
const VOLUME = 100; // volume do vídeo do YouTube

// ----------------------------------------------------------------- objetos

const engine = new AudioEngine();
// cenas do fundo, em ordem; o jogo passa de uma para a outra a cada `interval` segundos
const scenes = new SceneDirector($('backdrop'), [new ConcertScene(), new CrowdScene(), new SkylineScene()], {
  interval: 20,
  // abertura de cada música, fora do rodízio
  intro: new IntroScene(),
});
const stage = new Stage($<HTMLCanvasElement>('scene'), scenes);
// a tela de carregamento cobre o jogo até a lista de músicas chegar
const loadingScreen = new LoadingScreen($('loading'));
loadingScreen.show(messages().loading.title);
const hud = new Hud(loadingScreen);
const video = new VideoPlayer($('videoWrap'));
const game = new Game({ stage, engine, hud, onFinish: showResults, onCountdown: () => scenes.playIntro() });
const demo = new Demo(stage); // pista tocando sozinha na tela inicial
const celebration = new Celebration(engine);
const phone = new Phone(() => !game.running && !isHome());
const controls = new ControlsSettings({ settings, save: saveSettings, getPad: () => gamepad.pad });
let library: LibraryEntry[] = []; // músicas de songs.json
let libraryLoaded = false;
let libraryError: unknown = null; // por que o songs.json não carregou
let entry: LibraryEntry | null = null; // música selecionada na lista
let song: ChartSong | null = null; // música selecionada, já carregada (null enquanto carrega)
// id → música ou o erro ao carregar. Um erro que não é do conteúdo (queda da rede)
// fica só até a próxima seleção da música, que tenta carregar de novo.
const songCache = new Map<string, ChartSong | Error>();

// acesso para depuração no console, só no `npm run dev`
if (import.meta.env.DEV) {
  window.__riff = { game, video, stage, settings };
}

stage.onLayout = () => video.place(stage.videoRect());
stage.onAmplifierImpact = (strength) => engine.playThud(strength);
video.place(stage.videoRect());

const DIFFICULTY_ORDER = Object.keys(DIFFICULTIES) as DifficultyKey[];
/** Dificuldade que será jogada: a escolhida, ou a mais próxima que o chart tenha. */
function playDifficulty(): DifficultyKey {
  const loaded = song;
  if (!loaded || loaded.hasDifficulty(settings.difficulty)) {
    return settings.difficulty;
  }
  const wanted = DIFFICULTY_ORDER.indexOf(settings.difficulty);
  const distance = (difficulty: DifficultyKey): number => Math.abs(DIFFICULTY_ORDER.indexOf(difficulty) - wanted);
  const closest = DIFFICULTY_ORDER.filter((difficulty) => loaded.hasDifficulty(difficulty))
    .sort((first, second) => distance(first) - distance(second))[0];
  return closest ?? settings.difficulty;
}
const currentLanes = (): number => (song ? song.buildChart(playDifficulty()).lanes : DIFFICULTIES[settings.difficulty].lanes);
const currentVideoId = (): string | null => (entry && isPlayable(entry) ? entry.videoId : null);

// ----------------------------------------------------------------- telas

type Screen = 'home' | 'menu' | 'pause';
const screens: Screen[] = ['home', 'menu', 'pause'];
const isHome = (): boolean => !$('home').classList.contains('hidden');
/** Mostra uma tela por cima do jogo; null = só a partida. */
function show(name: Screen | null): void {
  const menuWasHidden = $('menu').classList.contains('hidden');
  for (const screen of screens) {
    $(screen).classList.toggle('hidden', screen !== name);
  }
  $('hud').classList.toggle('hidden', !(name === null || name === 'pause'));
  stage.setShowcase(name === 'home');
  if (name === 'menu' && menuWasHidden) {
    phone.phoneIn();
  }
}

// ---------------------------------------------------------------- tela inicial

/** Mostra a tela inicial, com a pista tocando sozinha. */
function goHome(): void {
  show('home');
  stage.build(DEMO_LANES);
  demo.start(idleTime);
  $('homePlay').focus({ preventScroll: true });
}

/** Sai da tela inicial: o celular sobe já na página pedida. */
function leaveHome(destination: Page): void {
  settingsFromHome = destination === 'settings';
  show('menu');
  stage.build(currentLanes());
  goTo(destination);
}

/** Capas das músicas na tela inicial; clicar numa já abre a dificuldade dela. */
function renderHomeSongs(): void {
  const playable = library.filter(isPlayable);
  $('homeSongs').hidden = !playable.length;
  $('homeSongCount').textContent = messages().menu.songsToPlay(playable.length);
  $('homeCovers').innerHTML = playable.map((libraryEntry) => {
    const cover = coverOf(libraryEntry);
    const label = escapeHtml(`${libraryEntry.name} · ${libraryEntry.artist}`);
    return `<button class="cover" style="--h:${cover.hue}" data-id="${escapeHtml(libraryEntry.id)}" title="${label}" aria-label="${label}">${escapeHtml(cover.initials)}${coverImage(libraryEntry)}</button>`;
  }).join('');
  for (const image of $('homeCovers').querySelectorAll('img.cover-img')) {
    image.addEventListener('error', () => image.remove(), { once: true });
  }
}

/** Multiplicador e energia da demonstração, nos itens que explicam cada um. */
let homeHudKey = '';
function renderHomeHud(): void {
  const { multiplier, energy, energyActive } = demo.state;
  const key = `${multiplier}|${energyActive}|${Math.round(energy * 100)}`;
  if (key === homeHudKey) {
    return;
  }
  homeHudKey = key;
  $('homeMult').textContent = `x${multiplier * (energyActive ? 2 : 1)}`;
  $('homeMult').dataset.level = String(multiplier);
  $('homeMult').classList.toggle('energy', energyActive);
  $('homeEnergy').style.width = `${energy * 100}%`;
  $('homeEnergy').parentElement?.classList.toggle('active', energyActive);
}

$('homePlay').addEventListener('click', () => leaveHome('songs'));
$('homeSettings').addEventListener('click', () => leaveHome('settings'));
$('homeCovers').addEventListener('click', (event) => {
  const cover = (event.target as Element).closest<HTMLElement>('[data-id]');
  if (cover) {
    void selectSong(cover.dataset.id ?? '');
    leaveHome('diff');
  }
});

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
    const element = $(id);
    element.classList.toggle('active', key === name);
    element.classList.toggle('behind', key !== name && PAGE_DEPTH[key] < PAGE_DEPTH[name]);
    element.inert = key !== name;
  }
  if (name !== 'settings' && controls.isCapturing) {
    controls.cancelCapture();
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
      return $('langs').querySelector('.selected');
  }
}

function menuBack(): void {
  if (page === 'results') {
    goTo('diff');
  } else if (page === 'songs' || (page === 'settings' && settingsFromHome)) {
    phone.phoneOut(goHome);
  } else {
    goTo('songs');
  }
}

document.querySelectorAll('[data-back]').forEach((button) => button.addEventListener('click', menuBack));
$('openSettings').addEventListener('click', () => {
  settingsFromHome = false;
  goTo('settings');
});

// relógio da barra de status
function tickPhoneClock(): void {
  $('phoneClock').textContent = formatTime(new Date());
}
tickPhoneClock();
setInterval(tickPhoneClock, 15000);

/** Segundos → "m:ss". */
const formatDuration = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function refreshMenu(): void {
  renderSongList();
  renderDiffPage();
  controls.renderKeys();
  if (!isHome()) {
    stage.build(currentLanes()); // na tela inicial a pista é a da demonstração
  }
  controls.renderPad();
}

/** Por que a lista de músicas está vazia (HTML). */
function emptyListText(): string {
  if (libraryError !== null) {
    return messages().menu.songsFailed(escapeHtml(errorText(libraryError)));
  }
  return libraryLoaded ? messages().menu.noSongs : messages().menu.loadingSongs;
}

function renderSongList(): void {
  $('songCount').textContent = library.length ? messages().menu.songCount(library.length) : '';
  if (!library.length) {
    $('songList').innerHTML = `<div class="song-empty">${emptyListText()}</div>`;
    return;
  }
  $('songList').innerHTML = library.map((libraryEntry) => {
    const cached = songCache.get(libraryEntry.id);
    const cover = coverOf(libraryEntry);
    const subtitle = cached instanceof Error
      ? errorText(cached)
      : [libraryEntry.artist, isPlayable(libraryEntry) && libraryEntry.year].filter(Boolean).join(' · ');
    const classes = ['song', entry?.id === libraryEntry.id && 'selected', cached instanceof Error && 'broken'].filter(Boolean).join(' ');
    return `<button class="${classes}" data-id="${escapeHtml(libraryEntry.id)}">
      <span class="cover" style="--h:${cover.hue}">${escapeHtml(cover.initials)}${coverImage(libraryEntry)}</span>
      <span class="song-text"><strong>${escapeHtml(libraryEntry.name)}</strong><span>${escapeHtml(subtitle)}</span></span>
      <span class="song-chev" aria-hidden="true">›</span></button>`;
  }).join('');
  // capa que não carregou: tira a imagem e ficam as iniciais por baixo
  for (const image of $('songList').querySelectorAll('img.cover-img')) {
    image.addEventListener('error', () => image.remove(), { once: true });
  }
}

/** Linha de dados da música: instrumento, duração e BPM, ou por que não há. */
function songMeta(loaded: ChartSong | null, error: Error | null): string {
  if (error) {
    return errorText(error);
  }
  return loaded
    ? `${messages().instrument[loaded.instrument.key]} · ${formatDuration(loaded.length)} · ${Math.round(loaded.bpm)} BPM`
    : messages().menu.loadingChart;
}

/** Recorde da dificuldade, ou por que ela não pode ser jogada (com a explicação em `title`). */
function difficultyNote(loaded: ChartSong | null, difficulty: DifficultyKey): { note: string; title: string } {
  if (!loaded) {
    return { note: '', title: '' };
  }
  if (loaded.incomplete.includes(difficulty)) {
    return { note: messages().menu.unfinished, title: messages().menu.unfinishedTitle };
  }
  if (!loaded.hasDifficulty(difficulty)) {
    return { note: messages().menu.missing, title: messages().menu.missingTitle };
  }
  const best = getBest(loaded.id, difficulty);
  return { note: best ? `★ ${formatNumber(best)}` : '', title: '' };
}

/** Por que ainda não dá para jogar a música; vazio se dá. */
function playHint(libraryEntry: LibraryEntry, loaded: ChartSong | null, error: Error | null): string {
  if (libraryEntry.error) {
    return messages().menu.fixSong;
  }
  if (error) {
    return messages().menu.chartUnreadable;
  }
  return loaded ? '' : messages().menu.loadingChart;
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
  const error = cached instanceof Error ? cached : null;
  // criador das notas: do songs.json ou, com o chart carregado, do próprio chart
  const charter = (loaded?.charter || (isPlayable(entry) && entry.charter) || '').trim();
  $('heroCharter').textContent = charter ? messages().menu.charter(charter) : '';
  $('heroCharter').hidden = !charter || !!error;
  $('heroMeta').textContent = songMeta(loaded, error);
  $('heroMeta').classList.toggle('bad', !!error);

  const selectedDifficulty = playDifficulty();
  document.querySelectorAll<HTMLButtonElement>('#difficulty button').forEach((button) => {
    const difficulty = button.dataset.diff as DifficultyKey;
    const has = !!loaded && loaded.hasDifficulty(difficulty);
    button.disabled = !has;
    button.classList.toggle('selected', has && difficulty === selectedDifficulty);
    find(button, '.diff-lanes').textContent = messages().menu.lanes(has ? loaded.buildChart(difficulty).lanes : DIFFICULTIES[difficulty].lanes);
    const { note, title } = difficultyNote(loaded, difficulty);
    find(button, '.diff-best').textContent = note;
    button.title = title;
  });

  const hint = playHint(entry, loaded, error);
  $<HTMLButtonElement>('playBtn').disabled = !!hint;
  $('playHint').textContent = hint;
  // enquanto o chart carregava os botões estavam desabilitados e o foco se perdeu
  if (page === 'diff' && (document.activeElement === document.body || document.activeElement === null)) {
    pageFocusTarget('diff')?.focus({ preventScroll: true });
  }
}

async function selectSong(id: string): Promise<void> {
  entry = library.find((libraryEntry) => libraryEntry.id === id) || null;
  song = null;
  if (!entry) {
    refreshMenu();
    return;
  }
  settings.song = entry.id;
  saveSettings();
  let cached = songCache.get(entry.id);
  if (cached instanceof Error && !isPermanentLoadError(cached)) {
    songCache.delete(entry.id); // falhou por outro motivo (rede): tenta de novo
    cached = undefined;
  }
  // (entradas com erro no songs.json já estão no cache, como Error)
  if (cached || !isPlayable(entry)) {
    if (cached && !(cached instanceof Error)) {
      song = cached;
    }
    refreshMenu();
    return;
  }
  refreshMenu();
  const selected = entry;
  let loaded: ChartSong | Error;
  try {
    loaded = await loadLibrarySong(selected);
  } catch (error) {
    console.error(error);
    loaded = error instanceof Error ? error : new Error(String(error));
  }
  songCache.set(selected.id, loaded);
  if (entry !== selected) {
    return;
  } // o jogador já escolheu outra música
  if (!(loaded instanceof Error)) {
    song = loaded;
  }
  refreshMenu();
}

$('songList').addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('.song[data-id]');
  if (!button || game.running) {
    return;
  }
  void selectSong(button.dataset.id ?? '');
  goTo('diff');
});

async function initLibrary(): Promise<void> {
  try {
    library = await fetchLibrary();
    for (const libraryEntry of library) {
      if (libraryEntry.error) {
        console.warn(`${libraryEntry.name}: ${errorText(libraryEntry.error)}`);
        songCache.set(libraryEntry.id, libraryEntry.error);
      }
    }
  } catch (error) {
    console.error(error);
    libraryError = error;
  }
  libraryLoaded = true;
  loadingScreen.hide();
  // a última música jogada fica marcada na lista
  entry = library.find((libraryEntry) => libraryEntry.id === settings.song) || null;
  refreshMenu();
  renderHomeSongs();
  if (page === 'songs' && !isHome()) {
    pageFocusTarget('songs')?.focus({ preventScroll: true });
  }
}

// ------------------------------------------------------------- partida

const isTouch = window.matchMedia('(pointer: coarse)').matches;

function startGame(): void {
  const videoId = currentVideoId();
  if (!song || !videoId) {
    return;
  }
  celebration.stop();
  engine.ensure();
  hud.reset();
  game.setup(song, playDifficulty());
  if (isTouch) {
    buildTouch($('touch'), game.lanes, settings.keys, {
      onPress: (lane) => game.press(lane),
      onRelease: (lane) => game.release(lane),
      onEnergy: () => game.activateEnergy(),
    });
  }
  show(null);
  hud.judge('', '');
  stage.setVideoMode(true);

  const onError = (error: unknown): void => {
    if (game.clock !== clock) {
      return;
    } // partida já foi trocada
    toast(error instanceof UserError ? errorText(error) : messages().errors.videoFailed, 6000);
    toMenu();
  };
  const clock = new VideoClock(video, { leadIn: LEAD_IN, onError });
  game.start(clock);
  clock.load(videoId, VOLUME).catch(onError);
  // enquanto a música carrega, as cenas do fundo também carregam (vídeos inclusive)
  void scenes.load();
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

function showResults(result: GameResult): void {
  leaveGame();
  const previousBest = getBest(result.songId, result.difficulty);
  const record = result.score > previousBest;
  if (record) {
    saveBest(result.songId, result.difficulty, result.score);
  }
  renderResults(result, { entry, title: song?.title ?? '', previousBest, record });
  show('menu');
  refreshMenu();
  goTo('results');
  celebration.start(result.stars);
}

// ------------------------------------------------------------- menu

document.querySelectorAll<HTMLButtonElement>('#difficulty button').forEach((button) =>
  button.addEventListener('click', () => {
    settings.difficulty = button.dataset.diff as DifficultyKey;
    saveSettings();
    refreshMenu();
  }),
);
// clique duplo numa dificuldade já começa a partida
$('difficulty').addEventListener('dblclick', (event) => {
  if ((event.target as Element).closest('button:not(:disabled)') && !$<HTMLButtonElement>('playBtn').disabled) {
    phone.phoneOut(startGame);
  }
});

$('playBtn').addEventListener('click', () => {
  controls.capturing = -1;
  phone.phoneOut(startGame);
});
$('againBtn').addEventListener('click', () => phone.phoneOut(startGame));
$('menuBtn').addEventListener('click', () => goTo('songs'));
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', startGame);
$('quitBtn').addEventListener('click', toMenu);
$('pauseBtn').addEventListener('click', togglePause);

// --------------------------------------------------------------- idioma

/** Opções de idioma; os botões são criados uma vez, para não perder o foco ao trocar. */
function renderLanguages(): void {
  const root = $('langs');
  if (!root.children.length) {
    root.innerHTML = Object.entries(LANGUAGES)
      .map(([language, { name, locale }]) => `<button type="button" data-lang="${language}" lang="${locale}">${escapeHtml(name)}</button>`)
      .join('');
  }
  for (const button of root.querySelectorAll('button')) {
    const selected = button.dataset.lang === getLanguage();
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

$('langs').addEventListener('click', (event) => {
  const language = (event.target as Element).closest('button')?.dataset.lang;
  if (!isLanguageCode(language)) {
    return;
  }
  settings.lang = language;
  saveSettings();
  setLanguage(language);
  // redesenha tudo o que é montado por código
  renderLanguages();
  refreshMenu();
  renderHomeSongs();
  tickPhoneClock();
  hud.reset();
});

// ------------------------------------------------------------ teclado

bindKeyboard({
  getKeys: () => settings.keys,
  onCapture: (event) => controls.captureKey(event),
  onPress: (lane) => game.press(lane),
  onRelease: (lane) => game.release(lane),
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

/** Tela que dá para navegar agora, se houver. */
function navigableScreen(): NavigableScreen | null {
  if (controls.isCapturing) {
    return null; // a próxima tecla/botão vai para uma pista
  }
  if (game.running) {
    return game.paused && !$('pause').classList.contains('hidden') ? 'pause' : null;
  }
  if (isHome()) {
    return 'home';
  }
  return phone.leaving || $('menu').classList.contains('hidden') ? null : 'menu';
}

// depois do bindKeyboard: a tecla capturada para uma pista chega aqui já usada
const navigation = new MenuNavigation({
  currentScreen: navigableScreen,
  screenRoot: (where) => (where === 'menu' ? $(PAGES[page]) : $(where)),
  defaultControl: (where) => {
    switch (where) {
      case 'pause':
        return $('resumeBtn');
      case 'home':
        return $('homePlay');
      case 'menu':
        return pageFocusTarget(page);
    }
  },
  back: (where) => {
    if (where === 'pause') {
      togglePause();
    } else if (where === 'menu') {
      menuBack();
    }
  },
});

// ------------------------------------------------------------- controle

const gamepad = new GamepadInput({
  getBindings: () => settings.pad,
  isPlaying: () => game.running && !game.paused,
  onPress: (lane) => game.press(lane),
  onRelease: (lane) => game.release(lane),
  onEnergy: () => game.activateEnergy(),
  // pausa/continua a partida; na tela inicial, entra no menu; no menu, volta uma página
  onPause: () => {
    const where = navigableScreen();
    if (game.running) {
      togglePause();
    } else if (where === 'home') {
      leaveHome('songs');
    } else if (where === 'menu') {
      menuBack();
    }
  },
  onButton: (button, repeat) => {
    if (!repeat && controls.capturePadButton(button)) {
      return true;
    }
    const where = navigableScreen();
    if (!where) {
      return false;
    }
    if (button === PadButton.Up || button === PadButton.Left) {
      navigation.moveFocus(where, -1);
    } else if (button === PadButton.Down || button === PadButton.Right) {
      navigation.moveFocus(where, 1);
    } else if (button === settings.pad.confirm) {
      navigation.activateFocused(where);
    } else if (button === settings.pad.back) {
      navigation.back(where);
    } else {
      return false;
    }
    return true;
  },
  onChange: (pad) => {
    controls.renderPad();
    toast(pad ? messages().controls.padConnected(padName(pad)) : messages().controls.padDisconnected);
  },
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.running && !game.paused) {
    togglePause();
  }
});

// ------------------------------------------------------------------ loop

let idleTime = 0;
let lastFrame = performance.now();

function frame(now: number): void {
  const deltaSeconds = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  gamepad.poll();
  if (game.running) {
    if (!game.paused) {
      game.update(deltaSeconds);
    }
    stage.render(deltaSeconds, game.view());
  } else {
    idleTime += deltaSeconds;
    const home = isHome();
    if (home) {
      demo.update(idleTime, deltaSeconds);
      renderHomeHud();
    }
    const beats = menuBeatsAround(idleTime);
    stage.render(deltaSeconds, home
      ? { time: idleTime, speed: 8, beats, ...demo.state }
      : { time: idleTime, speed: 8, notes: [], beats, multiplier: 1, energyActive: false });
  }
  requestAnimationFrame(frame);
}

goHome();
renderLanguages();
stage.resize(); // a pista já nasce no lugar da tela inicial
refreshMenu();
void initLibrary();
requestAnimationFrame(frame);
