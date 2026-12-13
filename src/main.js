import './style.css';
import { Stage } from './stage.js';
import { Game } from './game.js';
import { DIFFICULTIES, LANE_CSS, DEFAULT_KEYS, RESERVED_CODES, LEAD_IN } from './config.js';
import { AudioEngine } from './audio/engine.js';
import { fetchLibrary, loadLibrarySong } from './chart/library.js';
import { bindKeyboard, buildTouch, keyLabel } from './input.js';
import { VideoPlayer } from './video.js';
import { VideoClock } from './clock.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------ configurações

const SETTINGS_KEY = 'riffrush.settings';
const settings = Object.assign({ difficulty: 'expert' }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
const validKeys = (k) =>
  Array.isArray(k) && k.length === DEFAULT_KEYS.length &&
  k.every((x) => x && typeof x.code === 'string' && typeof x.label === 'string') &&
  new Set(k.map((x) => x.code)).size === k.length;
if (!validKeys(settings.keys)) settings.keys = DEFAULT_KEYS.map((k) => ({ ...k }));
// opções de versões antigas que não existem mais
for (const k of ['videos', 'speedMul', 'offset', 'volume']) delete settings[k];
localStorage.removeItem('riffrush.lastChart');
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const bestKey = (songId, diff) => `riffrush.best.${songId}.${diff}`;
const getBest = (songId, diff) => Number(localStorage.getItem(bestKey(songId, diff)) || 0);
const VOLUME = 100; // volume do vídeo do YouTube

// ---------------------------------------------------------------------- HUD

class Hud {
  constructor() {
    this.c = {};
    this.el = {
      score: $('score'), combo: $('combo'), mult: $('mult'), energy: $('energy'),
      energyHint: $('energyHint'), progress: $('progress'), judgement: $('judgement'),
      countdown: $('countdown'), status: $('videoStatus'),
    };
    // o que balança junto com os aplausos
    this.shakeEls = [$('scene'), $('videoWrap'), $('hud')];
  }
  _set(k, v, fn) {
    if (this.c[k] === v) return;
    this.c[k] = v;
    fn(v);
  }
  reset() { this.c = {}; }
  score(v) { this._set('score', v, () => (this.el.score.textContent = v.toLocaleString('pt-BR'))); }
  combo(v) {
    this._set('combo', v, () => {
      this.el.combo.textContent = v;
      this.el.combo.parentElement.classList.toggle('hot', v >= 30);
    });
  }
  mult(v, energy) {
    this._set('mult', v + (energy ? 'e' : ''), () => {
      this.el.mult.textContent = 'x' + v;
      this.el.mult.dataset.level = String(Math.min(v, 4));
      this.el.mult.classList.toggle('energy', energy);
      this.el.mult.classList.remove('bump');
      void this.el.mult.offsetWidth;
      this.el.mult.classList.add('bump');
    });
  }
  energy(v, active, ready) {
    this._set('energy', Math.round(v * 200), () => (this.el.energy.style.width = v * 100 + '%'));
    this._set('energyState', `${active}${ready}`, () => {
      this.el.energy.parentElement.classList.toggle('active', active);
      this.el.energy.parentElement.classList.toggle('ready', ready);
      this.el.energyHint.classList.toggle('show', ready);
    });
  }
  /** Flash elétrico na barra de energia quando ela sobe. */
  energyZap() {
    const bar = this.el.energy.parentElement;
    bar.classList.remove('zap');
    void bar.offsetWidth;
    bar.classList.add('zap');
    clearTimeout(this.zapTimer);
    this.zapTimer = setTimeout(() => bar.classList.remove('zap'), 460);
  }
  progress(p) { this._set('progress', Math.round(p * 500), () => (this.el.progress.style.width = Math.min(100, p * 100) + '%')); }
  countdown(v) {
    this._set('countdown', v, () => {
      this.el.countdown.textContent = v || '';
      this.el.countdown.classList.remove('pop');
      if (v) { void this.el.countdown.offsetWidth; this.el.countdown.classList.add('pop'); }
    });
  }
  /** Desloca a tela inteira (pista, vídeo e HUD); 0, 0, 0 volta ao normal. */
  shake(x, y, deg) {
    const still = !x && !y && !deg;
    const tr = still ? '' : `${x.toFixed(2)}px ${y.toFixed(2)}px`;
    const rot = still ? '' : `${deg.toFixed(3)}deg`;
    for (const el of this.shakeEls) {
      el.style.translate = tr; // propriedades separadas: não brigam com `transform` do CSS
      el.style.rotate = rot;
    }
  }
  status(text) { this._set('status', text, () => (this.el.status.textContent = text)); }
  judge(text, cls) {
    const el = this.el.judgement;
    el.textContent = text;
    el.className = 'judgement ' + cls;
    void el.offsetWidth;
    el.classList.add('show');
  }
}

// ----------------------------------------------------------------- objetos

const engine = new AudioEngine();
const stage = new Stage($('scene'));
const hud = new Hud();
const video = new VideoPlayer($('videoWrap'));
const game = new Game({ stage, engine, hud, onFinish: showResults });
let library = []; // músicas de songs.json
let entry = null; // música selecionada na lista
let song = null; // ChartSong da música selecionada (null enquanto carrega)
const songCache = new Map(); // id → ChartSong | Error

// acesso para depuração no console, só no `npm run dev`
if (import.meta.env.DEV) window.__riff = { game, video, stage, settings };

stage.onLayout = () => video.place(stage.videoRect());
video.place(stage.videoRect());

const DIFF_ORDER = Object.keys(DIFFICULTIES);
/** Dificuldade que será jogada: a escolhida, ou a mais próxima que o chart tenha. */
function playDiff() {
  if (!song || song.hasDifficulty(settings.difficulty)) return settings.difficulty;
  const want = DIFF_ORDER.indexOf(settings.difficulty);
  return DIFF_ORDER.filter((d) => song.hasDifficulty(d))
    .sort((a, b) => Math.abs(DIFF_ORDER.indexOf(a) - want) - Math.abs(DIFF_ORDER.indexOf(b) - want))[0];
}
const currentLanes = () => (song ? song.buildChart(playDiff()).lanes : DIFFICULTIES[settings.difficulty].lanes);
const currentVideo = () => (entry ? { id: entry.videoId, offset: entry.videoStart } : null);

// ----------------------------------------------------------------- telas

const screens = ['menu', 'pause'];
function show(name) {
  const menuWasHidden = $('menu').classList.contains('hidden');
  for (const s of screens) $(s).classList.toggle('hidden', s !== name);
  $('hud').classList.toggle('hidden', !(name === null || name === 'pause'));
  if (name === 'menu' && menuWasHidden) phoneIn();
}

// ------------------------------------------- celular entrando e saindo da tela

let phoneLeaving = false;

/** O celular (com a mão) sobe do pé da tela. */
function phoneIn() {
  const rig = $('phoneRig');
  phoneLeaving = false;
  $('menu').classList.remove('leaving');
  rig.classList.remove('enter', 'leave');
  void rig.offsetWidth; // reinicia a animação
  rig.classList.add('enter');
}

/** O celular desce e sai da tela; depois chama `then`. */
function phoneOut(then) {
  if (phoneLeaving) return;
  if ($('menu').classList.contains('hidden')) return then();
  phoneLeaving = true;
  const rig = $('phoneRig');
  $('menu').classList.add('leaving');
  rig.classList.remove('enter');
  rig.classList.add('leave');
  setTimeout(() => {
    if (!phoneLeaving) return; // voltou para o menu no meio da animação
    phoneLeaving = false;
    then();
    if (!game.running) phoneIn(); // a partida não começou: o celular volta
  }, 420);
}

function toast(msg, ms = 2500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

// --------------------------------------------------- menu: páginas do "celular"

const PAGES = { songs: 'pageSongs', diff: 'pageDiff', settings: 'pageSettings', results: 'pageResults' };
const PAGE_DEPTH = { songs: 0, diff: 1, settings: 1, results: 2 };
let page = 'songs';

/** Mostra uma página do menu; as mais "rasas" ficam à esquerda, as outras à direita. */
function goTo(name) {
  page = name;
  for (const [key, id] of Object.entries(PAGES)) {
    const el = $(id);
    el.classList.toggle('active', key === name);
    el.classList.toggle('behind', key !== name && PAGE_DEPTH[key] < PAGE_DEPTH[name]);
    el.inert = key !== name;
  }
  if (name !== 'settings' && capturing >= 0) { capturing = -1; renderKeys(); }
  // foco no primeiro controle da página, para dar para navegar pelo teclado
  const focus = name === 'diff' ? $('difficulty').querySelector('.selected') || $('playBtn')
    : name === 'results' ? $('againBtn')
    : name === 'songs' ? $('songList').querySelector('.song.selected, .song') : $('keys').querySelector('button');
  setTimeout(() => focus?.focus({ preventScroll: name !== 'songs' }), 40);
}

function menuBack() {
  if (page === 'results') goTo('diff');
  else if (page !== 'songs') goTo('songs');
}

document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', menuBack));
$('openSettings').addEventListener('click', () => goTo('settings'));

// relógio da barra de status
function tickPhoneClock() {
  $('phoneClock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
tickPhoneClock();
setInterval(tickPhoneClock, 15000);

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtTime = (d) => `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}`;

/** Capa gerada: iniciais da música sobre um gradiente com a cor tirada do nome. */
function coverOf(e) {
  let h = 0;
  for (const ch of e.name + e.artist) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const initials = e.name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean)
    .slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '♪';
  return { hue: h % 360, initials };
}

function refreshMenu() {
  renderSongList();
  renderDiffPage();
  renderKeys();
  stage.build(currentLanes());
}

function renderSongList() {
  $('songCount').textContent = library.length ? `${library.length} ${library.length === 1 ? 'música' : 'músicas'}` : '';
  if (!library.length) return; // mensagem de lista vazia/erro já está na tela
  $('songList').innerHTML = library.map((e) => {
    const s = songCache.get(e.id);
    const c = coverOf(e);
    const sub = s instanceof Error ? s.message : [e.artist, e.year].filter(Boolean).join(' · ');
    const cls = ['song', entry?.id === e.id && 'selected', s instanceof Error && 'broken'].filter(Boolean).join(' ');
    return `<button class="${cls}" data-id="${esc(e.id)}">
      <span class="cover" style="--h:${c.hue}">${esc(c.initials)}</span>
      <span class="song-text"><strong>${esc(e.name)}</strong><span>${esc(sub)}</span></span>
      <span class="song-chev" aria-hidden="true">›</span></button>`;
  }).join('');
}

function renderDiffPage() {
  if (!entry) return;
  const c = coverOf(entry);
  $('heroCover').style.setProperty('--h', c.hue);
  $('heroCover').textContent = c.initials;
  $('heroTitle').textContent = entry.name;
  $('heroArtist').textContent = [entry.artist, entry.year].filter(Boolean).join(' · ');
  const cached = songCache.get(entry.id);
  const err = cached instanceof Error ? cached : null;
  $('heroMeta').textContent = err ? err.message
    : song ? `${song.instrument.label} · ${fmtTime(song.length)} · ${Math.round(song.bpm)} BPM`
    : 'Carregando chart…';
  $('heroMeta').classList.toggle('bad', !!err);

  const diff = playDiff();
  document.querySelectorAll('#difficulty button').forEach((b) => {
    const d = b.dataset.diff;
    const has = !!song && song.hasDifficulty(d);
    const incomplete = !!song && song.incomplete.includes(d);
    b.disabled = !has;
    b.classList.toggle('selected', has && d === diff);
    b.querySelector('.diff-lanes').textContent = `${has ? song.buildChart(d).lanes : DIFFICULTIES[d].lanes} pistas`;
    const best = has ? getBest(song.id, d) : 0;
    b.querySelector('.diff-best').textContent = !song ? ''
      : incomplete ? 'inacabada' : !has ? 'não tem'
      : best ? `★ ${best.toLocaleString('pt-BR')}` : '';
    b.title = incomplete ? 'Dificuldade inacabada neste chart (quase sem notas)'
      : song && !has ? 'Este chart não tem essa dificuldade' : '';
  });

  const hint = entry.error ? 'Corrija essa música no songs.json'
    : err ? 'O chart dessa música não pôde ser lido' : !song ? 'Carregando chart…' : '';
  $('playBtn').disabled = !!hint;
  $('playHint').textContent = hint;
}

async function selectSong(id) {
  entry = library.find((e) => e.id === id) || null;
  song = null;
  if (!entry) return refreshMenu();
  settings.song = entry.id;
  saveSettings();
  const cached = songCache.get(entry.id);
  if (cached) {
    if (!(cached instanceof Error)) useSong(cached);
    return refreshMenu();
  }
  refreshMenu();
  const e = entry;
  let loaded;
  try {
    loaded = await loadLibrarySong(e);
  } catch (err) {
    console.error(err);
    loaded = err instanceof Error ? err : new Error(String(err));
  }
  songCache.set(e.id, loaded);
  if (entry !== e) return; // o jogador já escolheu outra música
  if (!(loaded instanceof Error)) useSong(loaded);
  refreshMenu();
}

$('songList').addEventListener('click', (ev) => {
  const b = ev.target.closest('.song[data-id]');
  if (!b || game.running) return;
  selectSong(b.dataset.id);
  goTo('diff');
});

async function initLibrary() {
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
    $('songList').innerHTML = `<div class="song-empty">Não foi possível carregar a lista de músicas: ${esc(err.message)}</div>`;
    return;
  }
  if (!library.length) {
    $('songList').innerHTML = `<div class="song-empty">Nenhuma música na lista. Coloque o chart em
      <code>public/charts/</code> e cadastre a música em <code>public/songs.json</code>
      (ou use <code>npm run add-song</code>).</div>`;
    return;
  }
  // a última música jogada fica marcada na lista
  entry = library.find((e) => e.id === settings.song) || null;
  refreshMenu();
  if (page === 'songs') $('songList').querySelector('.song.selected, .song')?.focus({ preventScroll: true });
}

// ------------------------------------------------------------- partida

const isTouch = window.matchMedia('(pointer: coarse)').matches;

function startGame() {
  const vid = currentVideo();
  if (!song || !vid?.id) return;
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

  const clock = new VideoClock(video, { startInVideo: vid.offset || 0, leadIn: LEAD_IN });
  game.start(clock);
  clock.load(vid.id, VOLUME).catch((err) => {
    if (game.clock !== clock) return; // partida já foi trocada
    toast(err.message || 'Não foi possível carregar o vídeo.', 6000);
    toMenu();
  });
}

function togglePause() {
  if (!game.running) return;
  if (game.paused) {
    show(null);
    game.resume();
  } else {
    game.pause();
    show('pause');
  }
}

function leaveGame() {
  game.stop();
  stage.setVideoMode(false);
}

function toMenu() {
  leaveGame();
  show('menu');
  refreshMenu();
}

function showResults(r) {
  leaveGame();
  const prev = getBest(r.songId, r.diffKey);
  const record = r.score > prev;
  if (record) localStorage.setItem(bestKey(r.songId, r.diffKey), String(r.score));
  const c = entry ? coverOf(entry) : { hue: 300, initials: '♪' };
  $('resCover').style.setProperty('--h', c.hue);
  $('resCover').textContent = c.initials;
  $('resTitle').textContent = song.title;
  $('resMeta').textContent = [entry?.artist, DIFFICULTIES[r.diffKey].label].filter(Boolean).join(' · ');
  $('resAcc').textContent = (r.accuracy * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
  $('resStars').innerHTML = '★'.repeat(r.stars) + '<span>' + '★'.repeat(5 - r.stars) + '</span>';
  $('resScore').textContent = r.score.toLocaleString('pt-BR');
  $('resRecord').textContent = record ? 'NOVO RECORDE!' : prev ? `Recorde: ${prev.toLocaleString('pt-BR')}` : '';
  const comments = audienceComments(r, record);
  $('resCount').textContent = `· ${comments.length}`;
  $('resFeed').innerHTML = comments.map((cm, i) => {
    const hue = [...cm.who].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
    const initials = cm.who.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    return `<li class="comment" style="--i:${i}">
      <span class="avatar" style="--h:${hue}">${esc(initials)}</span>
      <div class="comment-body">
        <div class="comment-head"><strong>${esc(cm.who)}</strong><small>${i ? `${i} min` : 'agora'}</small></div>
        <p>${esc(cm.text)}</p>
        <div class="comment-foot"><span class="tag">${esc(cm.tag)}</span><span class="likes">♥ ${cm.likes.toLocaleString('pt-BR')}</span></div>
      </div></li>`;
  }).join('');
  $('pageResults').querySelector('.page-body').scrollTop = 0;
  show('menu');
  refreshMenu();
  goTo('results');
  celebrate(r.stars);
}

// ------------------------------------- fim da música: aplausos, tremor e raios

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
let celebration = null; // { stop() } da comemoração em andamento

/**
 * Comemoração quando o celular abre no fim da música: aplausos, tela
 * chacoalhando e raios. Mais estrelas = mais forte.
 */
function celebrate(stars) {
  stopCelebration();
  const power = 0.6 + stars * 0.1; // 0,7 … 1,1
  engine.playApplause(4);
  if (REDUCED_MOTION.matches) return;

  const timers = [];
  let raf = 0;
  const els = [$('scene'), $('menu')];
  const t0 = performance.now() / 1000;
  const DELAY = 0.35, DUR = 2.2; // começa quando o celular chega

  const shakeFrame = () => {
    const e = performance.now() / 1000 - t0 - DELAY;
    if (e >= DUR) return clear();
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
  const clear = () => {
    cancelAnimationFrame(raf);
    for (const el of els) el.style.translate = el.style.rotate = '';
  };
  raf = requestAnimationFrame(shakeFrame);

  // raios: o primeiro junto com a chegada do celular, depois alguns soltos
  const strikes = 3 + Math.round(stars * 0.8);
  for (let i = 0; i < strikes; i++) {
    const at = i === 0 ? DELAY : DELAY + 0.15 + Math.random() * (DUR + 0.3);
    timers.push(setTimeout(() => lightning(i === 0 ? 2 : 1 + (Math.random() < 0.35)), at * 1000));
  }

  celebration = {
    stop() {
      timers.forEach(clearTimeout);
      clear();
      $('storm').replaceChildren();
    },
  };
}

function stopCelebration() {
  celebration?.stop();
  celebration = null;
  engine.stopApplause();
}

/** Caminho em zigue-zague de um raio (coordenadas de 0 a 100 na tela). */
function boltPath(x, y, len, spread) {
  const pts = [[x, y]];
  const steps = 9 + Math.floor(Math.random() * 5);
  for (let i = 1; i <= steps; i++) {
    x += (Math.random() - 0.5) * spread;
    y += len / steps;
    pts.push([x, y]);
  }
  return pts;
}
const ptsAttr = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** Um raio (ou mais, ao mesmo tempo) com clarão na tela. */
function lightning(count = 1) {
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
    const side = k % 2 ? 1 : Math.random() < 0.5 ? 0 : 1;
    const x = wide ? (side ? 70 + Math.random() * 25 : 5 + Math.random() * 25) : 10 + Math.random() * 80;
    const main = boltPath(x, -2, 55 + Math.random() * 35, 9);
    const lines = [main];
    // galhos saindo do raio principal
    for (let b = 0; b < 2; b++) {
      const [bx, by] = main[2 + Math.floor(Math.random() * (main.length - 4))];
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

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const pl = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const AUDIENCE = [
  'Rafa Distorção', 'Bia do Gargarejo', 'Tio do Air Guitar', 'Jéssica Headbanger', 'Marcão da Grade',
  'Lu Palhetada', 'Dudu Moshpit', 'Carol Riff', 'Seu Valdir', 'Nina Amplificada', 'Téo Backstage', 'Paty Pogo',
];

/** Transforma as estatísticas da partida em comentários de quem assistiu. */
function audienceComments(r, record) {
  const total = r.total || 1;
  const list = [];
  const add = (text, tag) => list.push({ text, tag });

  if (record) {
    add(pick([
      'NOVO RECORDE! Eu estava lá, vou contar pros meus netos 🙌',
      'Melhor apresentação dessa música até hoje. Tá registrado!',
    ]), `Recorde · ${r.score.toLocaleString('pt-BR')}`);
  }

  add(pick({
    5: ['Melhor show da minha vida. Sem exagero.', 'Eu chorei. Meu amigo chorou. O segurança chorou.',
      'Isso não foi um show, foi uma experiência religiosa 🤘'],
    4: ['Showzaço! Valeu cada centavo do ingresso.', 'Mandou muito bem, quero ver de novo!',
      'Saí rouco de tanto cantar junto 🔥'],
    3: ['Show bom, teve seus momentos.', 'Curti, mas sei que dá pra ir além 👀', 'Foi legal! Ensaia mais um pouquinho e volta.'],
    2: ['Teve hora que eu não reconheci a música…', 'Pelo menos a bebida tava gelada.', 'Fui ao banheiro e não perdi nada 😬'],
    1: ['Pedi reembolso.', 'Acho que a banda esqueceu de ensaiar…', 'Meu ouvido ainda tá se recuperando.'],
  }[r.stars]), `Satisfação · ${(r.accuracy * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);

  const n = r.maxCombo;
  add(r.miss === 0 && n === r.total ? `FULL COMBO! ${pl(n, 'nota', 'notas')} seguidas sem errar NENHUMA. Como??`
    : n >= 100 ? pick([`Aquela sequência de ${n} notas sem errar me deu arrepio 🤯`,
      `Contei ${n} notas seguidas sem vacilar. Contei mesmo, sou chato.`])
    : n >= 30 ? `Teve um trecho com ${n} notas certinhas em sequência, a galera foi à loucura!`
    : `A maior sequência foi de ${pl(n, 'nota', 'notas')}… faltou embalar 😅`,
  `Maior combo · ${n}`);

  const p = r.perfect;
  add(p / total >= 0.6 ? pick([`${p} notas cravadas no tempo exato. É um metrônomo humano?`,
      `Fiquei de olho: ${p} notas PERFEITAS. Respeito.`])
    : p / total >= 0.3 ? `${pl(p, 'nota perfeita', 'notas perfeitas')}, o resto foi quase lá. Bonito de ver.`
    : `Só ${pl(p, 'nota', 'notas')} no tempo certinho… o baterista ficou perdido.`,
  `Perfeitos · ${p}`);

  const g = r.good;
  add(g === 0 ? 'Nenhuma nota "mais ou menos". Ou cravava, ou cravava.'
    : g / total >= 0.4 ? `${pl(g, 'nota', 'notas')} um tiquinho fora do tempo, mas o feeling tava lá 🎸`
    : `${g === 1 ? 'Uma nota meio atrasada' : `Umas ${g} notas meio atrasadas`}, ninguém percebeu. Só eu.`,
  `Bons · ${g}`);

  const m = r.miss;
  add(m === 0 ? 'Zero erros. ZERO. Isso foi playback, só pode.'
    : m / total <= 0.05 ? `Errou só ${pl(m, 'nota', 'notas')}, nem deu pra notar.`
    : m / total <= 0.2 ? `${pl(m, 'nota ficou', 'notas ficaram')} pelo caminho, mas o show seguiu 💪`
    : `${pl(m, 'nota errada', 'notas erradas')}… o baixista olhou feio a noite toda.`,
  `Erros · ${m}`);

  const names = [...AUDIENCE].sort(() => Math.random() - 0.5);
  return list.map((c, i) => ({
    ...c,
    who: names[i % names.length],
    likes: Math.round((20 + r.stars * r.stars * 30) * (0.4 + Math.random()) * (i === 0 ? 2 : 1)),
  }));
}

// ------------------------------------------------------------- chart

function useSong(s) {
  song = s;
  if (useSong.warned.has(s.id)) return; // avisa uma vez por música
  useSong.warned.add(s.id);
  const skipped = s.available.reduce((n, d) => Math.max(n, s.buildChart(d).skippedOpen), 0);
  if (skipped) toast(`${skipped} nota(s) aberta(s) ignorada(s) neste chart`, 5000);
}
useSong.warned = new Set();

// ------------------------------------------------------------- menu

document.querySelectorAll('#difficulty button').forEach((b) =>
  b.addEventListener('click', () => {
    settings.difficulty = b.dataset.diff;
    saveSettings();
    refreshMenu();
  }),
);
// clique duplo numa dificuldade já começa a partida
$('difficulty').addEventListener('dblclick', (e) => {
  if (e.target.closest('button:not(:disabled)') && !$('playBtn').disabled) phoneOut(startGame);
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

function renderKeys() {
  $('keys').innerHTML = settings.keys
    .map((k, i) =>
      `<button class="keybind${capturing === i ? ' capturing' : ''}" data-lane="${i}" style="--c:${LANE_CSS[i]}"
        title="Clique para trocar a tecla da pista ${i + 1}">${capturing === i ? '…' : k.label}</button>`)
    .join('');
  const custom = settings.keys.some((k, i) => k.code !== DEFAULT_KEYS[i].code);
  $('resetKeys').classList.toggle('hidden', !custom);
  $('keysHint').textContent = capturing >= 0
    ? `Aperte a nova tecla para a pista ${capturing + 1} (Esc cancela)`
    : 'Clique numa pista para trocar a tecla. Com 3 ou 4 pistas valem as primeiras.';
}

$('keys').addEventListener('click', (e) => {
  const b = e.target.closest('.keybind');
  if (!b) return;
  const lane = Number(b.dataset.lane);
  capturing = capturing === lane ? -1 : lane;
  renderKeys();
});

$('resetKeys').addEventListener('click', () => {
  settings.keys = DEFAULT_KEYS.map((k) => ({ ...k }));
  capturing = -1;
  saveSettings();
  renderKeys();
});

function captureKey(e) {
  if (capturing < 0) return false;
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
  if (other >= 0 && other !== capturing) settings.keys[other] = settings.keys[capturing];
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
  onPause: () => (game.running ? togglePause() : $('menu').classList.contains('hidden') ? null : menuBack()),
  isPlaying: () => game.running && !game.paused,
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.running && !game.paused) togglePause();
});

// ------------------------------------------------------------------ loop

// Pista rolando no menu (modo "vitrine")
const idleBeats = Array.from({ length: 4000 }, (_, i) => ({ time: i * 0.5, strong: i % 4 === 0 }));
let idleT = 0;
let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game.running) {
    if (!game.paused) game.update(dt);
    stage.render(dt, game.view());
  } else {
    idleT += dt;
    stage.render(dt, { t: idleT, speed: 8, notes: [], beats: idleBeats, mult: 1, energyActive: false });
  }
  requestAnimationFrame(frame);
}

goTo('songs');
phoneIn();
refreshMenu();
initLibrary();
requestAnimationFrame(frame);
