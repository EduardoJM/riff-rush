# Riff Rush

Jogo de ritmo no estilo "guitarra de botões" para o navegador, em **Canvas 2D**, sem bibliotecas.
As notas vêm de um arquivo **`.chart`** ou **`notes.mid`** (formatos do Clone Hero) e a música vem de um
**vídeo do YouTube**, exibido acima da pista. O vídeo é o relógio do jogo: as notas seguem o tempo
dele.

## Como rodar

```bash
npm install
npm run dev       # abre em http://localhost:5173
npm run build     # gera a versão estática em dist/
npm run typecheck # checa os tipos (TypeScript)
npm run lint      # ESLint (npm run lint:fix corrige o que der automaticamente)
npm test          # testes (Vitest)
```

Os testes ficam ao lado do código, em arquivos `*.test.ts`. O `src/chart/songs.test.ts` carrega
todas as músicas do `songs.json`: rode `npm test` depois de adicionar uma.

Precisa de internet (para o YouTube).

## Deploy

Cada push na branch `main` publica o jogo no GitHub Pages pelo workflow
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), mas só se lint, typecheck e testes
passarem. Essa verificação fica em [`.github/workflows/check.yml`](.github/workflows/check.yml) e
também roda nos pull requests. Dá para publicar à mão em
*Actions → Deploy no GitHub Pages → Run workflow*. O site fica em
`https://<usuário>.github.io/<repositório>/`.

Na primeira vez, ative o Pages no repositório: *Settings → Pages → Build and deployment →
Source: GitHub Actions*.

O workflow passa o caminho do site (`/<repositório>/`) para o Vite em `BASE_PATH`
(ver [`vite.config.ts`](vite.config.ts)); localmente o jogo continua na raiz.

Ele também passa o endereço completo em `SITE_URL`, usado nas meta tags de compartilhamento do
`index.html`. A imagem que aparece nas redes sociais é a `public/preview.jpg` (1200×630).

## Músicas

As músicas ficam numa pasta pública, servida junto com o jogo:

```
public/
  songs.json                      lista de músicas
  charts/<banda-musica>/
    notes.chart ou notes.mid      notas (formatos do Clone Hero)
    song.ini                      opcional
```

O jogo abre na **tela inicial**, que apresenta as funcionalidades enquanto a pista toca sozinha ao
lado (`src/demo.ts`). **Escolher música** abre o menu, **Controles** vai direto para as configurações
e clicar numa capa já abre as dificuldades daquela música. `Esc` ou ‹ na lista de músicas volta para ela.

O menu tem o visual de um celular, segurado por uma mão em estilo cartoon (desenhada em SVG no
`index.html`). O celular sobe do pé da tela quando o menu aparece e desce quando a partida começa.
O menu funciona em etapas:

1. **Músicas**: a lista do `songs.json`, com uma capa gerada a partir do nome. A última música
   jogada fica marcada.
2. **Dificuldade**: dados da música (instrumento, duração, BPM), as quatro dificuldades com o
   recorde de cada uma, e o botão **JOGAR** (clique duplo numa dificuldade também começa).
   Dificuldades que o chart não tem, ou que estão inacabadas, aparecem desabilitadas.

O ⚙ no topo da lista abre as **Configurações** (teclas). `Esc`, `Backspace` ou ‹ volta para a lista. Ao sair
de uma partida, o menu volta na tela de dificuldade da mesma música. Em telas pequenas o celular
ocupa a tela toda.

O celular também funciona pelo teclado: `↑`/`↓` andam pelos itens da tela (na de dificuldade, já
trocam a dificuldade), `Enter` escolhe (numa dificuldade, já começa a partida) e `Backspace` volta.

### `songs.json`

```json
{
  "songs": [
    {
      "nome": "Nome da Música",
      "banda": "Banda",
      "ano": 1970,
      "youtube": "https://www.youtube.com/watch?v=XXXXXXXXXXX",
      "pularInicio": 2,
      "chart": "charts/banda-nome-da-musica/notes.chart",
      "ini": "charts/banda-nome-da-musica/song.ini",
      "cover": "charts/banda-nome-da-musica/album.jpg",
      "charter": "Nome de quem fez as notas"
    }
  ]
}
```

| Campo | |
|---|---|
| `nome`, `banda` | obrigatórios; têm prioridade sobre o que estiver no chart |
| `ano` | opcional |
| `youtube` | link do vídeo (watch, youtu.be, shorts, music.youtube.com ou só o ID). Precisa ser a mesma versão da música do chart |
| `pularInicio` | opcional: ajuste das notas ao vídeo, em segundos (padrão 0). O vídeo sempre começa do 0, quando a contagem termina. Positivo adianta as notas: com `32`, uma nota que estava em 35 s do chart passa a cair em 3 s do vídeo, e as que ficariam antes do 0 são descartadas. Negativo atrasa: com `-12.5`, as notas esperam 12,5 s de introdução do clipe |
| `chart` | caminho do `.chart` ou `.mid`, relativo a `public/` |
| `ini` | opcional: caminho do `song.ini` (lê `delay`, `song_length`, `charter`) |
| `charter` | opcional: quem fez as notas do chart. Aparece na tela de dificuldade; se faltar, usa o `charter` do `song.ini` ou do `.chart` |
| `cover` | opcional: caminho da capa do álbum, relativo a `public/`. Aparece na lista de músicas no lugar das iniciais |

Uma entrada com problema (campo faltando, link inválido, chart que não existe ou não abre) aparece
na lista em vermelho, com o motivo, e não impede as outras de funcionar. O `songs.json` é lido a cada
vez que a página abre, então basta recarregar depois de editar.

Durante a partida: o vídeo carrega, começa 3 s antes da música (para a contagem) e o jogo segue
o tempo dele. No carregamento o vídeo é **pré-carregado**: toca mudo e invisível até ter ~8 s no
buffer, mede quanto o player demora para reagir ao play e volta ao início. Com isso o play da
partida é pedido com essa antecedência e o vídeo já está rodando quando a contagem termina, sem o
jogo parar esperando. Pequenas diferenças entre as notas e o vídeo são corrigidas aos poucos
(as notas andam um pouco mais rápido ou devagar), sem saltos. Se o vídeo parar para carregar, as notas param junto. Pausar o jogo pausa o vídeo.
Se o navegador bloquear o vídeo de começar com som, aparece "Clique no vídeo para começar".

## Controles

| Ação | Teclas | Controle (Xbox / PlayStation) |
|---|---|---|
| Pistas 1–5 | `A` `S` `J` `K` `L` (padrão) | `LB` `LT` `RT` `RB` `A` / `L1` `L2` `R2` `R1` `✕` (padrão) |
| Ativar Energia (x2) | `Espaço` / `Enter` / `Shift` direito | `Y` / `△` |
| Pausar | `Esc` | `Menu` / `Options` |
| Menu, pausa e fim da música | setas, `Enter` escolhe, `Backspace` volta (na pausa, continua) | direcional ou analógico, `A`/`✕` escolhe, `B`/`○` volta (na pausa, continua) |

As teclas das pistas podem ser trocadas em **Configurações**: clique na tecla e aperte a nova
(se ela já estiver em outra pista, as duas trocam de lugar). A escolha fica salva no
`localStorage` junto com as outras configurações (`riffrush.settings`).
Com 3 ou 4 pistas valem as primeiras teclas.

Todos os botões do controle (pistas, energia, pausa, e escolher/voltar no menu) podem ser trocados
em **Configurações**, do mesmo jeito (dá para fazer pelo próprio controle). Se o botão já estava em
outra ação, as duas trocam; um botão só não pode fazer duas coisas na partida, nem duas no menu.
O direcional e o analógico esquerdo sempre andam pelos menus, e o botão central não é usado. Funciona com controles de Xbox, PlayStation e genéricos, por USB ou
Bluetooth: o navegador só mostra o controle depois que um botão dele é apertado com a página aberta.
Os nomes dos botões aparecem no estilo do controle conectado.

Em celular/tablet aparecem botões na tela.

## Regras

- **Acerto**: aperte quando a nota estiver na linha. *Perfeito* ou *Bom* dependem da precisão.
- **Notas longas**: mantenha a tecla pressionada até o fim do rastro para pontos extras.
- **Combo / multiplicador**: a cada 10 acertos seguidos o multiplicador sobe (até x4).
  Errar uma nota, ou apertar a pista errada quando havia nota para tocar, zera o combo.
- **Energia**: as notas ciano brilhantes (as frases de star power do chart) formam frases.
  Complete a frase inteira para encher a barra; com metade dela, aperte `Espaço` para dobrar o
  multiplicador.

## Formato `.chart`

| Parte | Uso |
|---|---|
| `[Song]` | `Name`, `Artist`, `Charter`, `Resolution` (ticks por tempo) e `Offset` (s) |
| `[SyncTrack]` | mudanças de andamento (`B`) e de compasso (`TS`), convertendo ticks em segundos |
| `[Events]` | seções da música (`section …`) |
| `[<Dificuldade><Instrumento>]` | notas `N 0–4` com sustain, frases de star power `S 2` |
| `song.ini` | `name`, `artist`, `charter` e `delay` (ms) têm prioridade sobre o `.chart` |

## Formato `notes.mid`

| Parte | Uso |
|---|---|
| trilha 0 | mudanças de andamento e de compasso; resolução vem do cabeçalho do MIDI |
| `EVENTS` | seções da música (`[section …]` ou `[prc_…]`) |
| `PART GUITAR`, `PART GUITAR COOP`, `PART RHYTHM`, `PART BASS`, `PART KEYS` | notas: Fácil 60–64, Médio 72–76, Difícil 84–88, Expert 96–100; star power 116 |
| `song.ini` | nome, artista, `charter` e `delay` (o `.mid` não tem esses dados) |

Notas abertas (nota base − 1 com `[ENHANCED_OPENS]`, ou SysEx do Phase Shift) são reconhecidas,
como no `.chart`. As regras abaixo valem para os dois formatos.

## Regras dos charts

- **Instrumento**: usa a guitarra (`Single`); se não houver, guitarra co-op, guitarra base, baixo ou
  teclado, nessa ordem. Bateria não é suportada.
- **Dificuldades**: Fácil, Médio, Difícil e Expert correspondem às do chart. As que o arquivo não
  tem ficam desabilitadas no menu. O número de pistas segue os trastes usados pelo chart.
- **Dificuldades inacabadas**: muitos charters só terminam o Expert e deixam poucas notas soltas nas
  outras dificuldades. Se as notas de uma dificuldade cobrem menos de 40% da música, ela aparece como
  "inacabada" e fica desabilitada (o jogo usa a mais próxima completa).
- **Duração**: usa o `song_length` do `song.ini` quando existe; a partida termina logo depois da
  última nota da dificuldade jogada. Em trechos longos sem notas aparece "Próxima nota em X s".
- **Notas abertas**: aparecem como uma barra violeta que atravessa todas as pistas e são acertadas
  com qualquer tecla. Numa nota aberta longa, vale segurar qualquer pista.
- **Limitações**: o jogo é só de apertar (sem palhetada), então HOPO, notas forçadas e tap são
  tratados como notas normais. Os arquivos de áudio da pasta são ignorados: o som vem só do YouTube.

## Sincronia

A velocidade das notas é a de cada dificuldade e o vídeo toca no volume máximo (use o volume do
sistema). Para acertar notas adiantadas ou atrasadas, ajuste o `pularInicio` da música no
`songs.json`: aumente se as notas chegam atrasadas em relação ao som, diminua se chegam adiantadas.

## Idiomas

O jogo tem português e inglês. Sem escolha salva, usa o primeiro idioma da preferência do navegador
que ele tiver (ou inglês, se não tiver nenhum). Dá para trocar em **Configurações → Idioma**.

Os textos ficam em `src/i18n/` (`pt.ts` e `en.ts`). No código, use `msg().menu.songs…` na hora de
mostrar; no `index.html`, `data-i18n="chave"` (conteúdo) ou `data-i18n-label="chave"` (title e
aria-label), com as chaves da seção `html`. O `pt.ts` define quais textos existem, e o build falha se
faltar algum no `en.ts`.

## Cenas do fundo

O fundo atrás da pista é uma lista de cenas, informada ao `SceneDirector` em `src/main.ts`. O jogo
passa de uma para a outra a cada `interval` segundos (45 por padrão), com um esmaecer cruzado que
espera uma batida da música. Uma cena pode ter um tempo próprio na tela com `readonly duration = 20`
(em segundos); sem ele, vale o `interval`. Fora do rodízio há a abertura (`intro`, a `IntroScene`):
quando a contagem de uma música começa, `scenes.playIntro()` põe a abertura na tela, ela fica o tempo
do vídeo e devolve a tela à próxima cena do rodízio. A próxima cena é preparada alguns segundos antes, quando o navegador
está ocioso, para a troca não travar a tela. Ao começar uma partida, enquanto a música carrega,
`scenes.load()` já monta todas as cenas (baixa os vídeos), para nenhuma esperar download na hora de
entrar.

Para criar uma cena, estenda `Scene` (desenho próprio, como o show em canvas), `SvgScene` (um SVG
com as animações dele) ou `VideoScene` (um vídeo em loop, sem som) e implemente `animate(frame)`, chamado a cada frame só enquanto a cena está
na tela. O `frame` traz o tamanho da tela, o horizonte da pista, a batida (`pulse`) e a energia. Num
SVG de cena, `data-horizon` no `<svg>` diz o y do horizonte do desenho (ele fica em cima do horizonte
da pista) e `data-ground` a cor do chão abaixo do desenho. Numa cena de vídeo, as opções `horizon`
(y do horizonte em pixels do vídeo) e `ground` fazem o mesmo papel; o vídeo só toca enquanto a cena
está na tela. `fit: 'cover'` faz o vídeo cobrir a tela toda, e `loop: false` toca o vídeo uma vez, do
começo, a cada entrada, com a cena durando o tempo do vídeo. Os vídeos de cena vão sem faixa de
áudio.

## Estrutura

```
src/
  main.ts            liga as partes: telas, páginas do menu, músicas, partida, loop principal
  game.ts            regras: julgamento, combo, notas longas, energia
  demo.ts            pista tocando sozinha na tela inicial
  clock.ts           relógio da partida guiado pelo vídeo (carregar, contagem, buffering, pausa)
  video.ts           player do YouTube e tempo suavizado do vídeo
  stage.ts           visual em Canvas 2D: pista em perspectiva, notas, efeitos, sol
  input.ts           teclado e botões de toque
  gamepad.ts         controles de videogame (Gamepad API)
  settings.ts        configurações do jogador e recordes (localStorage)
  dom.ts             acesso aos elementos do index.html
  toast.ts           aviso rápido no pé da tela
  scenes/
    scene.ts         classe de base das cenas do fundo
    sceneDirector.ts alterna as cenas com esmaecer cruzado
    placement.ts     posiciona SVG e vídeo com o horizonte em cima do da pista
    svgScene.ts      base para cenas feitas de um SVG
    videoScene.ts    base para cenas feitas de um vídeo em loop
    concertScene.ts  o show: céu, refletores, palco, caixas de som, plateia (canvas)
    concertBackdrop.ts  desenho do palco e da plateia
    skylineScene.ts  cidade à noite (skyline.svg)
    crowdScene.ts    plateia de costas diante do palco (publico_costas_loop.mp4)
    introScene.ts    abertura de cada música: zoom no amplificador (riff-rush-zoom.mp4)
  hud/
    hud.ts           HUD da partida: pontos, combo, multiplicador, energia, contagem
    shake.ts         balanço da tela nos aplausos e na comemoração
  track/
    shake.ts         tremor da pista
    menuBeats.ts     linhas de batida fora da partida
  menu/
    phone.ts         celular entrando e saindo da tela
    covers.ts        capas das músicas
    navigation.ts    navegar pelo menu com teclado e controle
    controlsSettings.ts  trocar teclas das pistas e botões do controle
  results/
    resultsPage.ts   página de resultados
    audience.ts      comentários da plateia
    celebration.ts   aplausos, tremor e raios do fim da música
  i18n/
    index.ts         idioma em uso, detecção pelo navegador, messages(), erros traduzíveis
    pt.ts, en.ts     textos de cada idioma
  config.ts          dificuldades, cores, teclas, pontuação
  utils/
    colors.ts        tipo Rgb, hexToRgb, rgba e mixRgb
    svg.ts           prefixar ids e classes de um SVG posto na página
    html.ts          escapar texto para HTML
    math/
      point.ts       tipo Point ({ x, y })
      rect.ts        tipo Rect (retângulo em coordenadas da tela)
  integrations/
    youtube.ts       API de iframe do YouTube: carregamento, links, estados do player
  audio/
    engine.ts        efeitos sonoros (Web Audio): baquetas, aplausos, raio, energia, erro
  chart/
    parseChart.ts    parser do .chart, mapa de andamentos, song.ini
    parseMid.ts      parser do notes.mid (mesmo formato de saída do parseChart)
    chartSong.ts     notas e batidas por dificuldade
    library.ts       lê o songs.json e baixa o chart de cada música
public/
  songs.json         lista de músicas
  charts/            charts das músicas
.github/workflows/
  check.yml          lint, typecheck e testes (pull requests e antes do deploy)
  deploy.yml         build e deploy no GitHub Pages
vite.config.ts       caminho base do site (BASE_PATH)
eslint.config.js     regras do ESLint
tsconfig.json        TypeScript do jogo (src/); tsconfig.node.json para o vite.config.ts
```
