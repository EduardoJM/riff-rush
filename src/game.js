// Regras do jogo: tempo, julgamento de acertos, combo, multiplicador,
// notas longas e "Energia" (bônus x2 ativado com Espaço).
import {
  DIFFICULTIES, LEAD_IN, NOTE_POINTS, SUSTAIN_PPS, ENERGY_PER_PHRASE, ENERGY_DRAIN,
} from './config.js';

const PENDING = 0, HIT = 1, MISSED = 2;
const SHAKE_PX = 5;      // amplitude do balanço da tela nos aplausos (px)
const SHAKE_DEG = 0.35;  // rotação máxima (graus)
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

export class Game {
  constructor({ stage, engine, hud, onFinish }) {
    this.stage = stage;
    this.engine = engine;
    this.hud = hud;
    this.onFinish = onFinish;
    this.running = false;
    this.paused = false;
    this.notes = [];
    this.beats = [];
    this.t = 0;
    this.speed = 10;
  }

  setup(song, diffKey) {
    this.stop();
    this.song = song;
    this.diffKey = diffKey;
    this.diff = DIFFICULTIES[diffKey];
    const chart = song.buildChart(diffKey);
    this.lanes = chart.lanes;
    this.notes = chart.notes.map((n) => ({
      ...n,
      end: n.time + n.dur,
      state: PENDING,
      holding: false,
      releaseTime: 0,
      lastT: 0,
      energy: n.phrase != null,
    }));
    this.beats = song.beats;
    // a partida acaba 1 s depois do fim da última nota desta dificuldade (inclui notas longas)
    this.duration = chart.end + 1;
    this.speed = this.diff.speed;

    this.phrases = new Map();
    for (const n of this.notes) {
      if (n.phrase == null) continue;
      const p = this.phrases.get(n.phrase) || { total: 0, hit: 0, failed: false, notes: [] };
      p.total++;
      p.notes.push(n);
      this.phrases.set(n.phrase, p);
    }

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.stats = { perfect: 0, good: 0, miss: 0 };
    this.energy = 0;
    this.energyActive = false;
    this.ptr = 0;
    this.pressed = new Array(this.lanes).fill(false);
    this.holding = new Set();
    this.t = -LEAD_IN;
    this.lastCount = 0;

    this.stage.build(this.lanes);
  }

  /** @param {import('./clock.js').VideoClock} clock relógio guiado pelo vídeo */
  start(clock) {
    this.engine.ensure();
    this.clock = clock;
    this.running = true;
    this.paused = false;
  }

  stop() {
    this.clock?.stop();
    this.clock = null;
    this.running = false;
    this.paused = false;
    this.engine.setEnergyFx(false);
    this._stopShake();
  }

  _stopShake() {
    if (this.shake) this.hud.shake(0, 0, 0);
    this.shake = null;
  }

  pause() {
    if (!this.running || this.paused) return;
    this.paused = true;
    for (let i = 0; i < this.lanes; i++) this.release(i);
    this.clock.pause();
    this.engine.setEnergyFx(false);
    this._stopShake();
  }

  resume() {
    if (!this.paused) return;
    this.clock.resume();
    this.paused = false;
  }

  /** tempo da música agora (descontando o ajuste de latência) */
  get time() {
    return this.clock.peek();
  }

  get baseMult() {
    return Math.min(4, 1 + Math.floor(this.combo / 10));
  }

  get multiplier() {
    return this.baseMult * (this.energyActive ? 2 : 1);
  }

  // ------------------------------------------------------------ entrada

  press(lane) {
    if (!this.running || this.paused || lane >= this.lanes) return;
    this.pressed[lane] = true;
    this.stage.setPressed(lane, true);

    const t = this.time;
    const w = this.diff.window;
    let target = null;
    let otherPending = false;
    for (let i = this.ptr; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t + w) break;
      if (n.state !== PENDING || Math.abs(n.time - t) > w) continue;
      if (n.lane === lane) { target = n; break; }
      otherPending = true;
    }

    if (target) {
      this._hit(target, Math.abs(target.time - t));
    } else if (otherPending) {
      // apertou a pista errada enquanto havia nota para tocar
      this.engine.playMiss();
      this._breakCombo();
      this.hud.judge('ERROU', 'miss');
    }
  }

  release(lane) {
    if (!this.pressed || lane >= this.lanes) return;
    this.pressed[lane] = false;
    this.stage.setPressed(lane, false);
  }

  activateEnergy() {
    if (!this.running || this.paused || this.energyActive || this.energy < 0.5) return;
    this.energyActive = true;
    this.stage.energyBurst();
    this.hud.judge('ENERGIA!', 'energy');
    this._applause(1); // plateia vibra junto
  }

  // -------------------------------------------------------- julgamento

  /** Aplausos + tela balançando enquanto eles tocam. */
  _applause(level) {
    this.engine.playApplause(level).then((len) => {
      if (!len || !this.running) return;
      this.shake = { start: performance.now() / 1000, len, amp: 1 + Math.min(level, 4) * 0.25 };
    });
  }

  /** Balanço lento da tela: sobe rápido, acompanha o fade-out dos aplausos. */
  _updateShake() {
    const s = this.shake;
    if (!s) return;
    const e = performance.now() / 1000 - s.start;
    if (e >= s.len || REDUCED_MOTION.matches) return this._stopShake();
    const fade = Math.min(1.2, s.len * 0.4);
    const env = Math.min(1, e / 0.25) * Math.min(1, (s.len - e) / fade);
    const a = SHAKE_PX * s.amp * env;
    const w = 2 * Math.PI;
    this.hud.shake(
      a * Math.sin(w * 1.7 * e) + a * 0.35 * Math.sin(w * 3.1 * e + 0.7),
      a * 0.6 * Math.sin(w * 2.3 * e + 1.3),
      SHAKE_DEG * s.amp * env * Math.sin(w * 1.1 * e + 0.4),
    );
  }

  _hit(n, err) {
    n.state = HIT;
    const perfect = err <= this.diff.perfect;
    this.stats[perfect ? 'perfect' : 'good']++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    // aplausos nos combos de 30, 60, 120, 240… (30 × potência de 2)
    const q = this.combo / 30;
    if (Number.isInteger(q) && (q & (q - 1)) === 0) this._applause(Math.log2(q));
    this.score += NOTE_POINTS * this.multiplier;
    if (n.dur > 0) {
      n.holding = true;
      n.lastT = n.time;
      this.holding.add(n);
    }
    this.stage.hitEffect(n.lane, perfect, n.energy);
    this.hud.judge(perfect ? 'PERFEITO' : 'BOM', perfect ? 'perfect' : 'good');

    if (n.phrase != null) {
      const p = this.phrases.get(n.phrase);
      p.hit++;
      if (p.hit === p.total && !p.failed) {
        this.energy = Math.min(1, this.energy + ENERGY_PER_PHRASE);
        this.hud.judge('+ ENERGIA', 'energy');
        this.stage.lightning();
        this.engine.playThunder();
        this.hud.energyZap();
      }
    }
  }

  _miss(n) {
    n.state = MISSED;
    this.stats.miss++;
    this._breakCombo();
    this.stage.missEffect();
    if (n.phrase != null) {
      const p = this.phrases.get(n.phrase);
      if (!p.failed) {
        p.failed = true;
        for (const pn of p.notes) pn.energy = false;
      }
    }
  }

  _breakCombo() {
    this.combo = 0;
  }

  // -------------------------------------------------------------- frame

  update(dt) {
    const t = (this.t = this.clock.tick());
    const w = this.diff.window;

    // notas que passaram sem serem tocadas
    for (let i = this.ptr; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t - w) break;
      if (n.state === PENDING) this._miss(n);
    }
    while (this.ptr < this.notes.length && this.notes[this.ptr].state !== PENDING) this.ptr++;

    // notas longas
    for (const n of this.holding) {
      const now = Math.min(t, n.end);
      const held = this.pressed[n.lane];
      if (held) {
        this.score += (now - n.lastT) * SUSTAIN_PPS * this.multiplier;
        n.lastT = now;
        this.stage.sustainSpark(n.lane, dt);
      }
      // soltar nos últimos 120 ms conta como nota completa
      if (t >= n.end || (!held && t >= n.end - 0.12)) {
        n.holding = false;
        n.releaseTime = n.end;
        this.holding.delete(n);
      } else if (!held) {
        n.holding = false;
        n.releaseTime = t;
        this.holding.delete(n);
      }
    }

    // energia
    if (this.energyActive && !this.clock.waiting) {
      this.energy -= ENERGY_DRAIN * dt;
      if (this.energy <= 0) {
        this.energy = 0;
        this.energyActive = false;
      }
    }

    // distorção leve enquanto a energia está ligada (some se o vídeo travar)
    this.engine.setEnergyFx(this.energyActive && !this.clock.waiting);

    this._updateShake();

    // HUD
    const h = this.hud;
    h.score(Math.floor(this.score));
    h.combo(this.combo);
    h.mult(this.multiplier, this.energyActive);
    h.energy(this.energy, this.energyActive, this.energy >= 0.5 && !this.energyActive);
    h.progress(Math.max(0, t) / this.duration);
    const c = this.clock;
    const count = t < 0 && !c.waiting ? Math.ceil(-t) : 0;
    // baquetas a cada número novo da contagem (não repete ao pausar/carregar)
    if (count && count !== this.lastCount) this.engine.playSticks();
    if (count) this.lastCount = count;
    h.countdown(count);
    // trechos longos sem notas: avisa, para não parecer que o jogo travou
    const next = this.notes[this.ptr];
    const gap = next ? next.time - t : 0;
    // antes da contagem começar, qualquer espera ainda é "carregando o vídeo"
    const beforeCountdown = t <= -LEAD_IN + 0.01;
    h.status(c.phase === 'loading' || (c.waiting && beforeCountdown && !c.blocked)
      ? `Carregando vídeo…${c.loadProgress > 0 ? ' ' + Math.round(c.loadProgress * 100) + '%' : ''}`
      : c.blocked ? 'Clique no vídeo para começar ▶'
      : c.waiting ? 'Carregando…'
      : gap > 8 && !this.holding.size ? `Próxima nota em ${Math.ceil(gap)} s` : '');

    if (t > this.duration || c.ended) this._finish();
  }

  _finish() {
    this.running = false;
    this.engine.setEnergyFx(false);
    this._stopShake();
    this.clock.stop();
    const total = this.notes.length;
    const hits = this.stats.perfect + this.stats.good;
    const acc = total ? hits / total : 0;
    const stars = acc >= 0.97 ? 5 : acc >= 0.9 ? 4 : acc >= 0.75 ? 3 : acc >= 0.55 ? 2 : 1;
    this.onFinish({
      score: Math.floor(this.score),
      accuracy: acc,
      stars,
      maxCombo: this.maxCombo,
      total,
      ...this.stats,
      songId: this.song.id,
      diffKey: this.diffKey,
    });
  }

  /** dados que o Stage precisa para desenhar o frame */
  view() {
    return {
      t: this.t,
      speed: this.speed,
      notes: this.notes,
      beats: this.beats,
      mult: this.baseMult,
      energyActive: this.energyActive,
    };
  }
}
