// Textos em inglês.
import type { Messages } from './pt.ts';

const formatCount = (count: number): string => count.toLocaleString('en-US');
const plural = (count: number, one: string, many: string): string => `${formatCount(count)} ${count === 1 ? one : many}`;

export const en: Messages = {
  html: {
    energyHint: 'SPACE to activate',
    combo: 'combo',
    pauseButton: 'Pause',

    homeLead: 'Play guitar along with the music video. Notes fall in time with the clip, and you hit each one as it crosses the line.',
    homePlay: 'CHOOSE A SONG',
    homeSettings: 'Controls',
    comboTitle: 'Combos up to x4',
    comboText: 'Every 10 notes in a row raises the multiplier. One mistake resets it.',
    energyTitle: 'Double energy',
    energyText: 'Complete the <span class="cyan">glowing</span> phrases and, at half a bar, activate to double your points: up to x8.',
    diffsTitle: 'Four difficulties',
    diffsText: 'From Easy, with 3 lanes, to Expert, with 5. Your best score on each one is saved.',
    crowdTitle: 'The crowd reacts',
    crowdText: 'When the song ends, see your stars and what the audience thought of the show.',
    inputTitle: 'Keyboard, controller or touch',
    inputText: 'Remap any lane key or controller button. On your phone, just tap the screen.',

    backHome: 'Home screen (Esc)',
    back: 'Back (Esc)',
    settings: 'Settings',
    songs: 'Songs',
    difficulty: 'Difficulty',
    easy: 'Easy',
    medium: 'Medium',
    hard: 'Hard',
    expert: 'Expert',
    play: 'PLAY',

    report: 'Audience report',
    satisfaction: 'satisfaction',
    score: 'Score',
    comments: 'Crowd comments',
    menu: 'Menu',
    playAgain: 'Play again',

    language: 'Language',
    keys: 'Keys',
    resetKeys: 'Restore defaults (A S J K L)',
    gamepad: 'Controller',
    resetPad: 'Restore defaults',
    howTo: 'How to play',
    howToText: `Press the key as the note crosses the line, and hold it for long notes.
      Complete the <span class="cyan">glowing</span> phrases and press <kbd>Space</kbd> for double points.
      <kbd>Esc</kbd> pauses. Controller buttons are listed above, under <b>Controller</b>.`,

    paused: 'Paused',
    resume: 'Resume',
    restart: 'Restart',
  },

  menu: {
    songsToPlay: (count) => plural(count, 'song to play', 'songs to play'),
    songCount: (count) => plural(count, 'song', 'songs'),
    loadingSongs: 'Loading songs…',
    noSongs: 'No songs in the list. Put the chart in <code>public/charts/</code> and add the song to <code>public/songs.json</code>.',
    songsFailed: (reason) => `Could not load the song list: ${reason}`,
    loadingChart: 'Loading chart…',
    chartUnreadable: 'This song\'s chart could not be read',
    fixSong: 'Fix this song in songs.json',
    charter: (name) => `Charted by ${name}`,
    lanes: (count) => plural(count, 'lane', 'lanes'),
    unfinished: 'unfinished',
    unfinishedTitle: 'Unfinished difficulty in this chart (almost no notes)',
    missing: 'not available',
    missingTitle: 'This chart does not have this difficulty',
  },

  instrument: {
    Single: 'Guitar',
    DoubleGuitar: 'Co-op guitar',
    DoubleRhythm: 'Rhythm guitar',
    DoubleBass: 'Bass',
    Keyboard: 'Keys',
  },

  loading: {
    title: 'LOADING',
  },

  game: {
    perfect: 'PERFECT',
    good: 'GOOD',
    miss: 'MISS',
    energy: 'ENERGY!',
    energyGain: '+ ENERGY',
    clickVideo: 'Your browser blocked the sound: click the video to start ▶',
    buffering: 'Loading…',
    nextNote: (seconds) => `Next note in ${seconds} s`,
  },

  controls: {
    changeKey: (lane) => `Click to change the key for lane ${lane}`,
    pressKey: (lane) => `Press the new key for lane ${lane} (Esc cancels)`,
    keysHint: 'Click a lane to change its key. With 3 or 4 lanes, the first ones are used.',
    reservedKey: 'That key is reserved (Space/Enter/Right Shift = Energy, Esc = pause).',

    padGeneric: 'Controller',
    padXbox: 'Xbox controller',
    padPlayStation: 'PlayStation controller',
    padConnected: (name) => `${name} connected`,
    padDisconnected: 'Controller disconnected',
    padNone: 'No controller. Connect one and press any button on it.',
    padChangeLane: (lane) => `Click to change the button for lane ${lane}`,
    padChange: 'Click to change the button',
    padPress: (action) => `Press the new controller button for ${action} (Esc cancels)`,
    padHint: 'Click an action to change its button. The D-pad and left stick move through the menus.',
    padConflict: (actions) =>
      `That button is already used for ${actions.join(' and ')}. Change ${actions.length > 1 ? 'one of them' : 'that action'} first.`,
    padReserved: 'The controller\'s center button can\'t be used.',
    lane: (laneNumber) => `lane ${laneNumber}`,
    energy: 'Energy',
    pause: 'Pause',
    confirm: 'Select (menu)',
    back: 'Back (menu)',
  },

  results: {
    newRecord: 'NEW RECORD!',
    record: (score) => `Best: ${formatCount(score)}`,
    now: 'now',
    minutes: (count) => `${count} min`,
  },

  audience: {
    names: [
      'Randy Distortion', 'Frontrow Fiona', 'Air Guitar Uncle', 'Jess Headbanger', 'Big Mark at the Rail',
      'Lou Pickslide', 'Danny Moshpit', 'Carol Riff', 'Old Mr. Walter', 'Amped-Up Nina', 'Backstage Theo', 'Pogo Patty',
    ],
    tagRecord: (score) => `Record · ${formatCount(score)}`,
    tagSatisfaction: (percent) => `Satisfaction · ${percent}`,
    tagCombo: (count) => `Best combo · ${formatCount(count)}`,
    tagPerfect: (count) => `Perfect · ${formatCount(count)}`,
    tagGood: (count) => `Good · ${formatCount(count)}`,
    tagMiss: (count) => `Misses · ${formatCount(count)}`,

    record: [
      'NEW RECORD! I was there, and my grandkids will hear about it 🙌',
      'Best performance of this song to date. It\'s on the books!',
    ],
    stars5: ['Best show of my life. No exaggeration.', 'I cried. My friend cried. The security guard cried.',
      'That wasn\'t a show, it was a religious experience 🤘'],
    stars4: ['What a show! Worth every penny of the ticket.', 'You nailed it, I want to see it again!',
      'I lost my voice singing along 🔥'],
    stars3: ['Good show, it had its moments.', 'I liked it, but I know you can go further 👀',
      'That was fun! Rehearse a bit more and come back.'],
    stars2: ['At times I didn\'t recognize the song…', 'At least the drinks were cold.',
      'Went to the restroom and didn\'t miss a thing 😬'],
    stars1: ['I asked for a refund.', 'I think the band forgot to rehearse…', 'My ears are still recovering.'],

    fullCombo: (count) => `FULL COMBO! ${plural(count, 'note', 'notes')} in a row without missing ONE. How??`,
    comboHigh: (count) => [
      `That streak of ${count} notes without a miss gave me chills 🤯`,
      `I counted ${count} notes in a row without a slip. Yes, I counted. I'm that person.`,
    ],
    comboMid: (count) => `There was a stretch of ${count} clean notes in a row and the crowd went wild!`,
    comboLow: (count) => `The longest streak was ${plural(count, 'note', 'notes')}… never quite got going 😅`,

    perfectHigh: (count) => [
      `${count} notes dead on time. Are you a human metronome?`,
      `I was watching closely: ${count} PERFECT notes. Respect.`,
    ],
    perfectMid: (count) => `${plural(count, 'perfect note', 'perfect notes')}, and the rest were almost there. Lovely to watch.`,
    perfectLow: (count) => `Only ${plural(count, 'note', 'notes')} right on time… the drummer got lost.`,

    goodNone: 'Not a single "close enough" note. Nailed it or nothing.',
    goodMany: (count) => `${plural(count, 'note', 'notes')} a tiny bit off the beat, but the feeling was there 🎸`,
    goodFew: (count) => `${count === 1 ? 'One note was' : `Some ${count} notes were`} slightly off, and nobody noticed. Except me.`,

    missNone: 'Zero misses. ZERO. That had to be lip-synced.',
    missFew: (count) => `Only missed ${plural(count, 'note', 'notes')}, you could hardly tell.`,
    missSome: (count) => `${plural(count, 'note', 'notes')} got lost along the way, but the show went on 💪`,
    missMany: (count) => `${plural(count, 'missed note', 'missed notes')}… the bassist was glaring all night.`,
  },

  songsJson: {
    invalidEntry: 'invalid entry',
    nome: '"nome" is missing',
    banda: '"banda" is missing',
    chart: '"chart" must point to a .chart or .mid file',
    youtube: '"youtube" is not a valid YouTube link',
    pularInicio: '"pularInicio" must be a number (seconds)',
    ini: '"ini" must be a path',
    cover: '"cover" must be a path',
    charter: '"charter" must be text',
  },

  errors: {
    fileNotFound: (path) => `File not found: ${path}`,
    songsNotJson: (reason) => `songs.json is not valid JSON: ${reason}`,
    songsNoList: 'songs.json must have a "songs" list.',
    noTrack: 'The chart has no 5-fret guitar, bass or keys track (drums are not supported).',
    noNotes: 'The chart has no notes.',
    noDifficulty: (name) => `This chart does not have the ${name} difficulty.`,
    unnamedSong: 'Untitled',
    notChart: 'This does not look like a .chart file ([Song] and [SyncTrack] are missing).',
    notMid: 'This does not look like a .mid file (the MThd header is missing).',
    midSmpte: '.mid files with SMPTE timing are not supported.',
    midType2: 'Type 2 .mid files are not supported.',
    midNoTracks: 'The .mid has no tracks.',
    midEnd: 'unexpected end of file',
    midVarLength: 'invalid variable-length number',
    midNoStatus: 'MIDI event without a status',
    youtubeApi: 'Could not load YouTube (no internet?)',
    youtubeSilent: 'The YouTube player did not respond.',
    videoNotLoaded: 'YouTube did not load the video. Check your connection (or ad blocker) and try again.',
    videoNotEmbeddable: 'This video\'s owner does not allow it to be shown on other sites.',
    videoFailed: 'Could not play this YouTube video.',
  },
};
