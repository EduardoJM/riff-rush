// Textos em português. Este arquivo define quais textos existem: os outros
// idiomas têm o tipo Messages e o build falha se faltar algum.

const num = (n: number): string => n.toLocaleString('pt-BR');
const pl = (n: number, one: string, many: string): string => `${num(n)} ${n === 1 ? one : many}`;

export const pt = {
  /** textos fixos do index.html: data-i18n (conteúdo, aceita HTML) e data-i18n-label (title e aria-label) */
  html: {
    energyHint: 'ESPAÇO para ativar',
    combo: 'combo',
    pauseButton: 'Pausar',

    homeLead: 'Toque guitarra por cima do clipe. As notas descem no tempo do vídeo e você acerta cada uma quando ela cruza a linha.',
    homePlay: 'ESCOLHER MÚSICA',
    homeSettings: 'Controles',
    comboTitle: 'Combo até x4',
    comboText: 'A cada 10 notas seguidas o multiplicador sobe. Um erro zera tudo.',
    energyTitle: 'Energia em dobro',
    energyText: 'Complete as frases <span class="cyan">brilhantes</span> e, com meia barra, ative para dobrar os pontos: até x8.',
    diffsTitle: 'Quatro dificuldades',
    diffsText: 'Do Fácil, com 3 pistas, ao Expert, com 5. O recorde de cada uma fica salvo.',
    crowdTitle: 'A plateia comenta',
    crowdText: 'No fim da música, veja suas estrelas e o que o público achou do show.',
    inputTitle: 'Teclado, controle ou toque',
    inputText: 'Troque qualquer tecla das pistas ou botão do controle. No celular, toque na tela.',

    backHome: 'Tela inicial (Esc)',
    back: 'Voltar (Esc)',
    settings: 'Configurações',
    songs: 'Músicas',
    difficulty: 'Dificuldade',
    easy: 'Fácil',
    medium: 'Médio',
    hard: 'Difícil',
    expert: 'Expert',
    play: 'JOGAR',

    report: 'Relatório do público',
    satisfaction: 'de satisfação',
    score: 'Pontuação',
    comments: 'Comentários da plateia',
    menu: 'Menu',
    playAgain: 'Jogar de novo',

    language: 'Idioma',
    keys: 'Teclas',
    resetKeys: 'Restaurar padrão (A S J K L)',
    gamepad: 'Controle',
    resetPad: 'Restaurar padrão',
    howTo: 'Como jogar',
    howToText: `Aperte a tecla quando a nota cruzar a linha e segure nas notas longas.
      Complete as frases <span class="cyan">brilhantes</span> e aperte <kbd>Espaço</kbd> para pontos em dobro.
      <kbd>Esc</kbd> pausa. Os botões do controle estão logo acima, em <b>Controle</b>.`,

    paused: 'Pausado',
    resume: 'Continuar',
    restart: 'Reiniciar',
  },

  menu: {
    songsToPlay: (n: number) => pl(n, 'música para tocar', 'músicas para tocar'),
    songCount: (n: number) => pl(n, 'música', 'músicas'),
    loadingSongs: 'Carregando músicas…',
    noSongs: 'Nenhuma música na lista. Coloque o chart em <code>public/charts/</code> e cadastre a música em <code>public/songs.json</code>.',
    songsFailed: (why: string) => `Não foi possível carregar a lista de músicas: ${why}`,
    loadingChart: 'Carregando chart…',
    chartUnreadable: 'O chart dessa música não pôde ser lido',
    fixSong: 'Corrija essa música no songs.json',
    charter: (name: string) => `Notas por ${name}`,
    lanes: (n: number) => pl(n, 'pista', 'pistas'),
    unfinished: 'inacabada',
    unfinishedTitle: 'Dificuldade inacabada neste chart (quase sem notas)',
    missing: 'não tem',
    missingTitle: 'Este chart não tem essa dificuldade',
  },

  instrument: {
    Single: 'Guitarra',
    DoubleGuitar: 'Guitarra co-op',
    DoubleRhythm: 'Guitarra base',
    DoubleBass: 'Baixo',
    Keyboard: 'Teclado',
  },

  game: {
    perfect: 'PERFEITO',
    good: 'BOM',
    miss: 'ERROU',
    energy: 'ENERGIA!',
    energyGain: '+ ENERGIA',
    loadingVideo: 'Carregando vídeo…',
    clickVideo: 'O navegador bloqueou o som: clique no vídeo para começar ▶',
    buffering: 'Carregando…',
    nextNote: (s: number) => `Próxima nota em ${s} s`,
  },

  controls: {
    changeKey: (lane: number) => `Clique para trocar a tecla da pista ${lane}`,
    pressKey: (lane: number) => `Aperte a nova tecla para a pista ${lane} (Esc cancela)`,
    keysHint: 'Clique numa pista para trocar a tecla. Com 3 ou 4 pistas valem as primeiras.',
    reservedKey: 'Essa tecla é reservada (Espaço/Enter/Shift direito = Energia, Esc = pausa).',

    padGeneric: 'Controle',
    padXbox: 'Controle Xbox',
    padPlayStation: 'Controle PlayStation',
    padConnected: (name: string) => `${name} conectado`,
    padDisconnected: 'Controle desconectado',
    padNone: 'Nenhum controle. Conecte um e aperte qualquer botão dele.',
    padChangeLane: (lane: number) => `Clique para trocar o botão da pista ${lane}`,
    padChange: 'Clique para trocar o botão',
    padPress: (action: string) => `Aperte no controle o novo botão para ${action} (Esc cancela)`,
    padHint: 'Clique numa ação para trocar o botão. O direcional e o analógico esquerdo andam pelos menus.',
    padConflict: (actions: string[]) =>
      `Esse botão já é usado em ${actions.join(' e ')}. Troque ${actions.length > 1 ? 'uma delas' : 'essa ação'} antes.`,
    padReserved: 'O botão central do controle não pode ser usado.',
    lane: (n: number) => `pista ${n}`,
    energy: 'Energia',
    pause: 'Pausar',
    confirm: 'Escolher (menu)',
    back: 'Voltar (menu)',
  },

  results: {
    newRecord: 'NOVO RECORDE!',
    record: (score: number) => `Recorde: ${num(score)}`,
    now: 'agora',
    minutes: (n: number) => `${n} min`,
  },

  /** comentários de quem assistiu; nas listas, um é sorteado */
  audience: {
    names: [
      'Rafa Distorção', 'Bia do Gargarejo', 'Tio do Air Guitar', 'Jéssica Headbanger', 'Marcão da Grade',
      'Lu Palhetada', 'Dudu Moshpit', 'Carol Riff', 'Seu Valdir', 'Nina Amplificada', 'Téo Backstage', 'Paty Pogo',
    ],
    tagRecord: (score: number) => `Recorde · ${num(score)}`,
    tagSatisfaction: (percent: string) => `Satisfação · ${percent}`,
    tagCombo: (n: number) => `Maior combo · ${num(n)}`,
    tagPerfect: (n: number) => `Perfeitos · ${num(n)}`,
    tagGood: (n: number) => `Bons · ${num(n)}`,
    tagMiss: (n: number) => `Erros · ${num(n)}`,

    record: [
      'NOVO RECORDE! Eu estava lá, vou contar pros meus netos 🙌',
      'Melhor apresentação dessa música até hoje. Tá registrado!',
    ],
    stars5: ['Melhor show da minha vida. Sem exagero.', 'Eu chorei. Meu amigo chorou. O segurança chorou.',
      'Isso não foi um show, foi uma experiência religiosa 🤘'],
    stars4: ['Showzaço! Valeu cada centavo do ingresso.', 'Mandou muito bem, quero ver de novo!',
      'Saí rouco de tanto cantar junto 🔥'],
    stars3: ['Show bom, teve seus momentos.', 'Curti, mas sei que dá pra ir além 👀',
      'Foi legal! Ensaia mais um pouquinho e volta.'],
    stars2: ['Teve hora que eu não reconheci a música…', 'Pelo menos a bebida tava gelada.',
      'Fui ao banheiro e não perdi nada 😬'],
    stars1: ['Pedi reembolso.', 'Acho que a banda esqueceu de ensaiar…', 'Meu ouvido ainda tá se recuperando.'],

    fullCombo: (n: number) => `FULL COMBO! ${pl(n, 'nota', 'notas')} seguidas sem errar NENHUMA. Como??`,
    comboHigh: (n: number) => [
      `Aquela sequência de ${n} notas sem errar me deu arrepio 🤯`,
      `Contei ${n} notas seguidas sem vacilar. Contei mesmo, sou chato.`,
    ],
    comboMid: (n: number) => `Teve um trecho com ${n} notas certinhas em sequência, a galera foi à loucura!`,
    comboLow: (n: number) => `A maior sequência foi de ${pl(n, 'nota', 'notas')}… faltou embalar 😅`,

    perfectHigh: (n: number) => [
      `${n} notas cravadas no tempo exato. É um metrônomo humano?`,
      `Fiquei de olho: ${n} notas PERFEITAS. Respeito.`,
    ],
    perfectMid: (n: number) => `${pl(n, 'nota perfeita', 'notas perfeitas')}, o resto foi quase lá. Bonito de ver.`,
    perfectLow: (n: number) => `Só ${pl(n, 'nota', 'notas')} no tempo certinho… o baterista ficou perdido.`,

    goodNone: 'Nenhuma nota "mais ou menos". Ou cravava, ou cravava.',
    goodMany: (n: number) => `${pl(n, 'nota', 'notas')} um tiquinho fora do tempo, mas o feeling tava lá 🎸`,
    goodFew: (n: number) =>
      `${n === 1 ? 'Uma nota meio atrasada' : `Umas ${n} notas meio atrasadas`}, ninguém percebeu. Só eu.`,

    missNone: 'Zero erros. ZERO. Isso foi playback, só pode.',
    missFew: (n: number) => `Errou só ${pl(n, 'nota', 'notas')}, nem deu pra notar.`,
    missSome: (n: number) => `${pl(n, 'nota ficou', 'notas ficaram')} pelo caminho, mas o show seguiu 💪`,
    missMany: (n: number) => `${pl(n, 'nota errada', 'notas erradas')}… o baixista olhou feio a noite toda.`,
  },

  /** problemas no songs.json */
  songsJson: {
    invalidEntry: 'entrada inválida',
    nome: 'falta "nome"',
    banda: 'falta "banda"',
    chart: '"chart" deve apontar para um arquivo .chart ou .mid',
    youtube: '"youtube" não é um link do YouTube válido',
    inicioNoVideo: '"inicioNoVideo" deve ser um número (segundos)',
    pularInicio: '"pularInicio" deve ser um número de segundos (0 ou mais)',
    ini: '"ini" deve ser um caminho',
    cover: '"cover" deve ser um caminho',
    charter: '"charter" deve ser um texto',
  },

  errors: {
    fileNotFound: (path: string) => `Arquivo não encontrado: ${path}`,
    songsNotJson: (why: string) => `songs.json não é um JSON válido: ${why}`,
    songsNoList: 'songs.json precisa ter uma lista "songs".',
    noTrack: 'O chart não tem trilha de guitarra, baixo ou teclado de 5 trastes (bateria não é suportada).',
    noNotes: 'O chart não tem notas.',
    noDifficulty: (name: string) => `Este chart não tem a dificuldade ${name}.`,
    unnamedSong: 'Sem nome',
    notChart: 'Isso não parece um arquivo .chart (faltam [Song] e [SyncTrack]).',
    notMid: 'Isso não parece um arquivo .mid (falta o cabeçalho MThd).',
    midSmpte: '.mid com tempo em SMPTE não é suportado.',
    midType2: '.mid do tipo 2 não é suportado.',
    midNoTracks: 'O .mid não tem trilhas.',
    midEnd: 'fim inesperado do arquivo',
    midVarLength: 'número de tamanho variável inválido',
    midNoStatus: 'evento MIDI sem status',
    youtubeApi: 'Não foi possível carregar o YouTube (sem internet?)',
    youtubeSilent: 'O player do YouTube não respondeu.',
    videoNotLoaded: 'O YouTube não carregou o vídeo. Confira a internet (ou o bloqueador de anúncios) e tente de novo.',
    videoNotEmbeddable: 'O dono desse vídeo não permite que ele seja exibido em outros sites.',
    videoFailed: 'Não foi possível tocar esse vídeo do YouTube.',
  },
};

/** Formato dos textos que todo idioma precisa ter. */
export type Messages = typeof pt;
