# Como o LUMNA é feito de verdade

Mapa das peças reais do projeto: o que roda onde, com que tecnologia e com que nome. Serve para
planejar em cima do que existe. **Regra:** quando uma mudança fugir do que está aqui (trocar uma
tecnologia, usar outra no lugar da que foi combinada), este arquivo é atualizado no mesmo commit.

## Visão geral

```
 ┌──────────────────────── Celular (app LUMNA, Android 8+, ARM64) ─────────────────────────┐
 │                                                                                         │
 │  App nativo em Kotlin (sem Capacitor, sem React Native, sem Flutter)                    │
 │   ├── WebView ──────────── mostra a interface React (a mesma do PC)                     │
 │   │      ▲  ponte: WebMessagePort  ("tool:{...}", "tts:{...}", "stt-start"…)            │
 │   │      ▼                                                                              │
 │   ├── Peças nativas ────── apps, lanterna, alarmes, voz, digital, assistente (AIO)      │
 │   └── HarnessService ───── serviço em primeiro plano que liga o Ubuntu                  │
 │                                   │                                                     │
 │            Ubuntu 24.04 dentro do PRoot (sem root)                                      │
 │             └── backend Python (FastAPI) em http://127.0.0.1:8001                       │
 │                   ├── banco SQLite                                                      │
 │                   └── serve a interface React já compilada                              │
 └─────────────────────────────────────────────────────────────────────────────────────────┘
          │ internet
          ├── Modelo de IA (provider compatível com OpenAI; hoje gemma4:31b-cloud)
          ├── Fish Audio (voz da Emma e transcrição)
          └── DuckDuckGo / sites (ferramentas de web do Modo Full)
```

No **PC** é a mesma coisa sem o app Android: o backend Python roda direto (`./start.sh`) e a
interface abre no navegador, ou instalada como app (PWA).

## As camadas

### 1. Interface: React (pasta `frontend/`)
- **React + TypeScript**, estilos com **Tailwind**, componentes **Radix/shadcn**.
- Editor de código: **Monaco** (o do VS Code). Caixa de mensagem com markdown ao vivo: **CodeMirror 6**.
- É **uma interface só** para PC, navegador do celular, app Android e AIO (rota `/assistant`).
- **No celular** (`components/mobile/`): quatro áreas, Chat, Projetos, Lembretes e Mais. As cores e medidas do desenho
  ficam em `lm.css` (variáveis `--lm-*`, tiradas do tema em `lib/theme.ts`). A foto da Emma abre o painel dela
  (`EmmaPanel.tsx`): atividade, aprovações, arquivos, artefatos e personalidade.
  Um envio ao GitHub pedido por você na tela do Git não pertence a uma conversa: ele espera no painel, em Aprovações.
  Toda edição à espera tem **Ver a mudança**. Skills se criam e editam em Mais → Skills.
- O botão voltar do Android fecha a folha ou tela aberta: tudo que abre por cima usa `lib/backCloses.ts`.
- No PC pode ser instalada como app: **PWA** (`public/sw.js`, `manifest.json`).

### 2. Backend: Python (pasta `backend/`)
- **FastAPI** (servidor `uvicorn`) na porta **8001**.
- Banco: **SQLite** num arquivo só (`docstore.py` imita a API do MongoDB, mas **não há MongoDB**).
- Peças principais:
  | Arquivo | O que faz |
  |---|---|
  | `routes_chat.py` | conversa com a IA, laço de ferramentas (até 6 rodadas), streaming (SSE) |
  | `prompts.py` | personalidade, modos (Chat/Plan/Build/Workspace), regras |
  | `panel.py` | o painel da Emma (`/api/panel/*`): atividade, aprovações, artefatos e memórias, lidos dos recibos gravados |
  | `artifacts.py` | o que uma resposta entrega para abrir e baixar: telas (`show_screen`), páginas e documentos gravados |
  | `tools.py` | ferramentas do Modo Full: web (`web_search`, `web_fetch`) e a lista das do celular |
  | `commands.py` | registro de comandos do AIO (`/comandos`): o que foi pedido, a resposta e o que ela executou |
  | `app_update.py` | "Atualizar o app" (celular): acha o build mais novo no GitHub, lista o que mudou e baixa o APK |
  | `isolated_shell.py` | terminal do perfil Full no PC (G9b): qualquer comando, isolado em Docker ou bubblewrap |
  | `terminal_log.py` | guarda as últimas saídas do terminal de cada projeto e a ferramenta `read_terminal` (G9a) |
  | `yeelight.py` | lâmpadas Yeelight (G8): busca na rede, acender/apagar, agendamentos e a tela Dispositivos |
  | `pc_actions.py` | ações no computador (G7): desligar/reiniciar, bloquear, volume, abrir programas/links, notificar |
  | `local_voice.py` | voz no PC sem custo: Whisper (ouvir) e Pocket TTS (falar), instalados sob demanda em `data/pydeps`; clona a voz da Emma (token do Hugging Face usado só na hora) |
  | `wake.py` | "Oi Emma" no PC: o microfone ouve só o nome dela (Vosk, offline) e abre a conversa por voz na página aberta |
  | `reminders.py` | lembretes: ferramentas da Emma (criar, listar, cancelar) e a lista para a tela/aparelhos |
  | `quick.py` | comandos diretos ("abre o Spotify", "liga a lanterna") que executam sem esperar a IA |
  | `llm.py` | fala com o provider de IA (formato OpenAI) |
  | `voice.py` | Fish Audio: voz (TTS) e transcrição (ASR) |
  | `rag.py`, `search.py` | contexto dos projetos e busca nas conversas |
  | `workspace_runtime.py` | terminal dos projetos e perfis da sandbox (Leitura, Build, Full) |
  | `diagnose.py` | diagnóstico das ferramentas (Configurações → Sandbox) |

### 3. App Android: Kotlin nativo (pasta `android/`)
**Não usa Capacitor.** A ideia é a mesma (página web + ponte para o Android), mas a ponte foi
feita à mão: a página manda mensagens por um `WebMessagePort` e o Kotlin responde por ele.

| Arquivo | O que faz | Equivalente no Capacitor |
|---|---|---|
| `MainActivity.kt` | tela principal com a WebView; recebe as mensagens da página | a "Bridge" |
| `HarnessService.kt` | serviço em primeiro plano: instala e liga o Ubuntu (PRoot), vigia o backend | — |
| `RootfsExtractor.kt` | extrai o Ubuntu do APK com segurança | — |
| `Reminders.kt` | agenda a notificação de cada lembrete (`AlarmManager`), funciona com o app fechado e volta depois de reiniciar | um plugin |
| `AppUpdater.kt` | "Atualizar o app": instala o APK novo pelo `PackageInstaller` e mostra o motivo real se o Android recusar | — |
| `KeepAlive.kt` | "Manter a LUMNA ativa": libera da economia de bateria, liga o backend com o celular (`BootReceiver`) e o religa se cair | — |
| `DeviceTools.kt` | abrir apps e links, alarme, timer, agenda, lanterna, brilho, volume, configurações | um plugin |
| `AppMatcher.kt` | acha o app pelo nome falado ("spotfy" → Spotify) | — |
| `VoiceBridge.kt` | reconhecimento de fala do sistema + motores de voz do Android (o do sistema ou um escolhido, ex.: PocketTTS) | um plugin |
| `BargeIn.kt` | interromper a Emma falando por cima dela (só mede o volume, com o cancelamento de eco) | — |
| `WakeWord.kt` | "Oi Emma": serviço que ouve só o nome dela (Vosk, offline) e abre o painel do assistente; um usuário do microfone por vez (`Mic`) | um plugin |
| `WakeTile.kt` | Botão "Oi Emma" nas configurações rápidas (barra de notificação): liga e desliga o microfone dela; para ligar passa por uma tela invisível (Android 14+ só deixa o microfone começar com o app em primeiro plano); na primeira vez abre o app para pedir o microfone e baixar a voz | um plugin |
| `BiometricLogin.kt` | entrar com digital (Keystore + BiometricPrompt) | um plugin |
| `LumnaAssistant.kt` | registra o LUMNA como **assistente digital** do Android (gesto da borda) | — |
| `AssistPanel.kt` | o **AIO**: WebView transparente com `/assistant`, por cima de qualquer app | — |
| `AssistActivity.kt` | entrada "Falar com Lumna" que abre o mesmo AIO | — |
| `LumnaRecognitionService.kt`, `SystemRecognizer.kt` | repassam o reconhecimento de fala ao do sistema | — |

### 4. O Ubuntu dentro do celular (pasta `android/rootfs/`)
- **Ubuntu 24.04 ARM64** montado no CI (Dockerfile), com Python, Node.js 22, o backend e a
  interface compilada em `/opt/harness`.
- Roda com **PRoot** (binário do Termux, vai dentro do APK). **Não precisa de root.**
- Seus dados (banco, projetos) ficam **fora** do Ubuntu, então sobrevivem às atualizações do app.
- Backend e interface são atualizados **juntos**, a cada APK novo.

### 5. Build e entrega

**Atualizar pelo próprio app (Configurações → Conta → Atualizar o app):** o APK sabe de que repositório e
branch veio (`/opt/harness/SOURCE`) e qual é o seu número (`/opt/harness/BUILD`). Com o token salvo em
Configurações → GitHub (precisa ler as Actions do repositório), o backend acha o build mais novo daquele
branch, mostra o que mudou (os commits), confere o espaço livre e baixa o APK para o armazenamento da
própria LUMNA. O Android instala pelo `PackageInstaller`: na primeira vez pede "Instalar apps
desconhecidos" para a LUMNA, e se recusar diz o motivo real (sem espaço, assinatura diferente, arquivo
corrompido…). O arquivo é apagado depois da atualização. Só funciona a partir da primeira versão que
tem o botão (as anteriores não sabem de onde vieram).

- **GitHub Actions** (`.github/workflows/android.yml`) monta o Ubuntu e o APK a cada push.
- O APK sai em *Actions → Artifacts* como `harness-apk-N`.
- A assinatura vem do secret `HARNESS_SIGNING_SEED`: mesma chave sempre, então as atualizações
  instalam por cima.

## Como uma ação do celular acontece (ex.: "abre o Spotify")

1. A página (chat ou AIO) envia a mensagem ao backend, junto com **a lista de ações que o celular
   sabe fazer** (vinda do Kotlin).
2. O backend vê se é **comando direto** (`quick.py`). Se não for, a **Emma decide** se chama uma ferramenta.
3. Ferramenta do celular → o backend avisa a página (`tool_client`).
4. A página repassa ao Kotlin pela ponte (`tool:{...}`), e o `DeviceTools.kt` executa.
5. O resultado volta: Kotlin → página → backend → Emma, que escreve a resposta.

**Ações que abrem outra tela** (app, link, agenda, configurações) seguem um caminho a mais: durante a
resposta o celular só **confere** (o app existe?), sem abrir nada. A Emma responde sabendo que vai
acontecer, e a página executa **depois**:
- no AIO e no modo voz, quando a fala termina;
- no chat, quando o texto termina.

No AIO, o painel fecha depois de uma ação que deu certo; se algo falhou, ele continua aberto e ouve de novo.

## Registro de comandos (AIO)

Cada abertura do AIO é uma sessão nova, marcada como "do assistente":
- **Uma fala e uma resposta** ("abre o Spotify", "me lembra às 19h", uma pergunta rápida): fica **fora da
  barra lateral**, no **registro de comandos** (ícone ⚡ → `/comandos`), com o pedido, a resposta, o que
  ela executou (com o resultado real) e a data/hora. Tem busca e filtros (com ação, falharam, perguntas).
- **Você responde de volta no AIO:** vira conversa de verdade e vai para a barra lateral.
- **"Abrir como conversa"** (no registro) e **⤢ "Continuar no app"** (no AIO) fazem isso na hora; o ⤢
  ainda abre o app já nessa conversa.

## Ações do PC

Quando o backend roda **direto no computador** (Linux, Windows ou macOS), a Emma ganha 5 ferramentas
`pc_*`: desligar/reiniciar (agora ou com timer) e cancelar, bloquear a tela, volume/mudo, abrir um
programa instalado (aceita nome aproximado e apelidos como "vscode") ou um link, e mostrar uma
notificação. É uma **lista fechada** de comandos do sistema, nunca um shell livre, e **cada uma pede
confirmação** (Permitir/Negar), o que dá para afrouxar em Configurações → Sandbox.

Não aparecem no celular (lá o backend está no Android) nem num container Docker (agiriam no servidor).
`LUMNA_PC_ACTIONS=1` ou `0` força ligar/desligar.

## A Emma lê o terminal

Nas conversas de um **projeto**, a Emma pode chamar `read_terminal`: ela lê as últimas saídas do
terminal (os comandos que você digitou, os aprovados na fila e o log do app rodando) para explicar um
erro e sugerir o próximo passo. **Ela só lê**: rodar algo continua sendo uma proposta que você aprova.
A saída entra como conteúdo não confiável (um pacote pode imprimir qualquer coisa ali). O backend guarda
os últimos 30 comandos de cada projeto (o final de cada saída, onde ficam os erros).

## Terminal isolado no Full (só no PC)

No perfil **Full**, num computador com **Docker** ou **bubblewrap**, o terminal dos projetos aceita
**qualquer comando** (com pipes, `&&`, internet), sem a lista de comandos do Build, mas trancado:
- **Docker:** um container descartável por comando (imagem `LUMNA_SHELL_IMAGE`, padrão `node:22-bookworm`),
  com limite de CPU/memória/processos, sistema somente leitura e sem privilégios. A primeira vez baixa
  a imagem (o terminal avisa e é só tentar de novo).
- **bubblewrap:** namespaces novos, só a rede compartilhada, os programas do sistema somente leitura.
- Nos dois, **só a pasta do projeto** aparece (em `/workspace`): os dados do LUMNA (banco, chaves, outros
  projetos) não existem lá dentro. Os comandos propostos pela Emma continuam esperando sua aprovação.
- Sem Docker nem bubblewrap, ou no celular, o Full usa a lista de comandos do Build.
  `LUMNA_ISOLATED_SHELL=off|docker|bwrap` força uma escolha.
- Os apps (dev servers, RUN) continuam com a lista do Build.

## Lâmpadas Yeelight

O backend fala direto com as lâmpadas na rede Wi-Fi, pelo "Controle LAN" da Yeelight (precisa ser
ligado no app Yeelight, em cada lâmpada). Funciona no celular e no PC.
- **Achar:** Configurações → Dispositivos → "Procurar lâmpadas" (ou cadastrar pelo IP). Dê nomes
  ("luz do quarto") para chamar cada uma.
- **Usar:** "acende a luz do quarto", "apaga as luzes", "apaga a luz daqui a 30 minutos", "acende a sala
  às 18h", "quais luzes estão acesas?", **"luz do quarto em 30%"**, **"deixa a luz azul"**, **"luz quente"**
  (cores pelo nome ou #RRGGBB; branco quente/neutro/frio). Lâmpada que só faz branco avisa em vez de fingir.
  Na tela Dispositivos, cada lâmpada acesa tem brilho, cores e tons de branco.
- **Agendamentos** ficam no backend (a lâmpada só sabe apagar sozinha, não acender num horário): o
  LUMNA precisa estar rodando na hora. No celular, ligue "Manter a LUMNA ativa".
- Só endereços da rede local são contatados.

## Lembretes

"Me lembra de ligar pro dentista amanhã às 10" → a Emma chama `create_reminder` → o backend guarda.
Quem **avisa** é o aparelho:
- **Celular:** a página entrega a lista ao Kotlin (`Reminders.kt`), que agenda uma notificação no horário.
  Funciona com o app fechado e depois de reiniciar o celular.
- **PC:** a página mostra o aviso (notificação do navegador + aviso na tela) enquanto o LUMNA estiver aberto.

A lista fica em Configurações → Lembretes.

## Conversa por voz

- **Live Speech** (botão de onda na caixa de mensagem → `/conversa`; `LiveSpeechPage` + `LiveSpeechView`):
  tela cheia com a foto da Emma entre dois anéis de órbita (dois pontos brilhantes girando), o status
  com os três pontinhos e uma onda de áudio embaixo com o botão do microfone no centro. Tudo reage à fase:
  ouvindo (anéis e onda seguem o microfone), pensando (os pontos aceleram), falando (pulsa num ritmo de fala,
  com tom rosa/violeta) e parada (órbita lenta). Você fala, ela responde (já na primeira frase) e volta a ouvir
  sozinha. Tocar na foto ou no microfone **interrompe** (ela para de falar e de escrever e volta a ouvir).
  Dois silêncios seguidos pausam. É uma conversa normal da barra lateral.
- **O AIO** usa a foto da Emma com a moldura dela (`EmmaAvatar`).
- **Foto da Emma**: `frontend/public/emma.webp`, ou a escolhida em foto da Emma → Personalidade (`emma_photo`, guardada nas
  configurações). A foto fica parada; a moldura (`EmmaAvatar.tsx`, `index.css`) mostra pronta, pensando, trabalhando,
  escrevendo, ouvindo, falando, esperando permissão, concluiu (só com todas as provas) e erro, a partir do que o servidor
  informou, nunca do texto dela. Com a tela apagada ou o app em segundo plano, a animação para.
- **Leitura automática no chat escrito** (foto da Emma → Voz → "Ler as respostas automaticamente"): também
  começa na primeira frase, enquanto a resposta ainda está sendo escrita. Cada frase vai para a voz assim
  que termina; se a resposta pausa, o que já está completo é lido (sem buracos na fala). "Parar" silencia.
- **Tamanho da fala:** nesse modo (e no AIO) a mensagem vai com `voice: true` e o backend acrescenta regras
  de conversa falada (`prompts.VOICE_RULES`: 1 a 3 frases curtas, sem listas/markdown/emoji, aprofundar só
  quando pedirem, coisas longas = resumo + oferecer passo a passo, não terminar toda fala com pergunta) e
  um teto de tamanho. Quando o pedido tem "explica", "detalha", "por quê", "como funciona"… ela pode falar
  mais naquele turno (`VOICE_DEEP`).

## Ver a tela (👁 no AIO)

No painel do assistente o botão **👁** deixa a Emma ver o que está aberto embaixo dele ("Emma, me explica
isso"). Funciona com o LUMNA como assistente digital e com **"Usar texto da tela"** e **"Usar captura de
tela"** ligados nas configurações do assistente (Apps padrão → Assistente digital → LUMNA → engrenagem);
sem isso o Android não entrega nada e o painel avisa.
- O Android entrega o **texto** da tela (sem campos de senha nem janelas que o app marcou como privadas) e uma
  **captura** (`ScreenCapture.kt`). Ficam **só na memória, só enquanto o painel está aberto**.
- Ligado, cada mensagem daquela abertura leva o texto (`screen`, mais o endereço da página quando há) e a
  imagem (anexo, vai para o modelo de visão). Começa **desligado** a cada abertura.
- **Comandos simples** ("abre o Spotify") não levam a tela.
- O texto da tela é **conteúdo de terceiros**: entra no prompt entre `<tela>` como dado, e as ações com
  efeito que a Emma tentar depois **pedem a sua confirmação**.

## A voz da Emma

- **Fish Audio (nuvem):** a voz configurada em foto da Emma → Voz. Precisa de internet.
- **Motor de voz do celular:** qualquer motor instalado no Android, por exemplo o
  [PocketTTS](https://github.com/The-unknown-Shadowman/PocketTTS-Android-Engine), que clona uma voz e
  gera o áudio no próprio aparelho, sem internet. É escolhido em foto da Emma → Voz → "Voz da Lumna
  neste aparelho"; cada aparelho guarda a sua escolha. O botão "Testar e medir" mostra quanto tempo a
  voz leva até começar a soar.
- No AIO a fala começa **na primeira frase**, enquanto o resto da resposta ainda está chegando.

O contador **🔧 N** em cada resposta mostra quantas ferramentas foram oferecidas:
- **no celular:** 2 da web + 3 de lembretes + 9 do celular = **14**, + 5 das lâmpadas quando houver
  lâmpada cadastrada (**19**). Se aparecer bem menos, a lista do celular não chegou;
- **no PC:** 2 da web + 3 de lembretes + 5 do PC = **10**, + 5 das lâmpadas quando houver (**15**);
- **+1 (`read_terminal`)** nas conversas de um projeto.

(Ferramentas desligadas em Configurações → Sandbox saem da conta.)

Em **Configurações → Sandbox → Ferramentas da Lumna** elas aparecem em blocos por onde funcionam:
**Em qualquer aparelho**, **Neste celular** (só no app Android) e **Neste computador** (só quando o
backend roda direto no PC). O que não funciona no aparelho atual fica oculto, com um aviso de onde
aparece. Cada bloco tem um controle que muda todas as ferramentas dele de uma vez.

## Modos e ações (página Modos, `backend/modes.py`)

Duas peças, as duas guardadas no banco:

- **Ação** (`actions_defs`, rotas `/api/action-defs`): uma coisa que a Emma faz.
  - Tem uma base (Chat, Planner ou Build), instruções e o que pode mexer: arquivos, terminal, contexto do projeto e perguntas.
  - Chat, Planner e Build são as de base: dá para editar, mas não apagar. Cada uma tem a sua cor, e o Build é turquesa `#22d3ee`.
  - Outras ações derivam delas, como o modelo pronto Revisão.
- **Modo** (`mode_sets`, rotas `/api/modes`): um conjunto de ações, na ordem do fluxo.
  - Tem um **foco**, que vale para todas as ações. Ela recusa com carinho o que foge dele ("Amor, foco! Estamos desenvolvendo uma história aqui!").
  - Tem as **ferramentas** liberadas e um ícone e uma cor.
  - O Build exige o Planner no mesmo modo.
  - De fábrica: Chat (só a ação Chat) e Projeto (Chat → Planner → Build).
  - Modelos prontos: História, Aprendizado, Ideias, Código e Hacking.
- **Cada projeto usa um modo** (`projects.mode`), escolhido no popup de novo projeto ou pelo menu do cartão na página Modos. O chat livre usa o modo Chat.
- **O seletor** mostra as ações do modo (`/api/modes/current`). No celular é uma linha acima da conversa, só com a Conversa fluida desligada. A barra de baixo só some dentro de uma conversa: com o teclado aberto ou pelo puxador em cima da caixa de mensagem, um ou outro, como ele escolher em Aparência (`lib/navBar.ts`).
- **O Workspace é um módulo, não uma ação.** Aparece só quando alguma ação do modo cria arquivos ou usa o terminal.
  - **No PC:** é a aba de sempre. O chat dele reproduz o modo inteiro numa janela menor (`wsAction`), com o arquivo aberto indo junto.
  - **No celular:** é a aba da navbar para navegar e editar. Com Build escolhido no Chat, o arquivo aberto vira um chip `📄 arquivo ✕` no composer e vai como contexto.
- **Migração automática** (`modes.migrate`, uma vez): os modos personalizados antigos viram modos, e cada projeto fica com o modo do personalizado que tinha, ou Projeto.
- **Na conversa:** a página manda `mode_id` (a ação). Sem ele, tudo funciona como antes, e o app do Android e o assistente não mandam.
- **O loop de ferramentas não muda.** A ação e o modo só fazem três coisas:
  - filtram as ferramentas oferecidas;
  - acrescentam texto ao prompt;
  - escolhem quais blocos viram ações. Um modo sem terminal, por exemplo, nunca propõe comandos.

  Tudo o que vem abaixo acontece depois do loop.

### Planner → aprovação única → Build

0. **Chat → Planner sozinha:** num modo com Planner, o Chat conversa e faz o brainstorm, mas não escreve o plano.
   - Quando o usuário pede o plano ou concorda que está pronto, ela responde numa frase e termina com `<<<HARNESS:PLANNER>>>`.
   - O backend tira o bloco do texto e marca `message.handoff`. A página troca para o Planner e manda "Manda o plano do que conversamos."
   - Cada modo tem o toggle **"Trocar de ação sozinha"** (`mode.auto_switch`, ligado por padrão). Desligado, ela não recebe a regra, e um bloco que venha mesmo assim só sai do texto.
1. **Planner:** termina com um bloco `<<<HARNESS:PLAN>>>`. O backend tira esse bloco do texto e guarda em `message.plan_doc` (passos e arquivos, sem conteúdo), que aparece como cartão.
   - Perguntas vêm só antes do plano, nunca junto.
   - O cartão tem **Rejeitar** e **Aprovar e construir**. Rejeitar (`POST /plans/{id}/decline`) marca `rejected` e volta ao Chat, com o composer pronto ("Rejeitei o plano porque…").
   - Uma mensagem no próprio Planner pedindo mudança faz ela mandar o plano de novo. O novo substitui o anterior (`superseded`).
2. **"Aprovar e construir":** chama `POST /plans/{id}/accept`, e a página manda o turno de Build com `approved_plan`.
   - O prompt leva o plano.
   - Os arquivos do plano são gravados sem pedir, com `auto: "plan"` e o mesmo `execute_action` do botão Aprovar.
   - Um arquivo fora do plano espera uma aprovação.
   - `message.build` guarda aplicados, fora do plano e faltando.
   - O cartão de construção tem checklist, "Ouvir" por arquivo, Desfazer (`/plans/{id}/undo`) e "Continuar construção" quando falta algo.
   - Quando a construção termina (nenhum arquivo do plano faltando e nada esperando aprovação), o seletor volta sozinho ao Chat, a não ser que o toggle "Trocar de ação sozinha" do modo esteja desligado. Não manda nenhuma mensagem.
3. **Build sem plano aprovado:** as mudanças de arquivo da resposta são aprovadas juntas (`/plans/{id}/approve`).
4. **Comandos:** o cartão tem Negar, Permitir e Permitir sempre.
   - Permitir sempre guarda o comando exato em `projects.allowed_commands`; dali em diante ele roda sozinho, com `auto: "always"`, sempre pela sandbox.
   - Para listar ou tirar: `/projects/{id}/allowed-commands`.
5. **Voz:** a leitura nunca inclui conteúdo de arquivo nem os blocos especiais (`speakable`). Cada arquivo tem o seu botão "Ouvir".

### Perguntas com opções (cartão de slides)

Os modos com a capacidade **Perguntas** ligada podem terminar a resposta com um bloco `<<<HARNESS:ASK>>>` em JSON. Saem ligados de fábrica: Planejar, Construir, História, Aprendizado, Ideias e Código.

- **No backend:** `modes.extract_questions` tira o bloco do texto e guarda em `message.questions`, com no máximo 3 perguntas e de 2 a 4 opções cada.
- **No app:** a página mostra o cartão em slides (`QuestionCard.tsx`), com uma pergunta por tela e o campo "Outra resposta".
- **Ao enviar:** as respostas são marcadas na mensagem (`POST /api/messages/{id}/answers`) e seguem como a próxima mensagem, no mesmo modo.
- **Fora do loop:** não é uma ferramenta e não passa pelo loop. Funciona com qualquer modelo, sem o Modo Full, e o cartão fica no histórico para responder depois.
- **Na voz:** ela nunca lê os blocos especiais (`lib/speakable.ts`).

## O que o projeto NÃO usa (e já pareceu que usava)

| Não usa | Usa no lugar |
|---|---|
| Capacitor | App Kotlin nativo + WebView + `WebMessagePort` |
| MongoDB | SQLite (`docstore.py` imita a API do Mongo) |
| Docker no celular | Ubuntu no PRoot (Docker só no CI, para montar o Ubuntu) |
| Root no celular | PRoot (funciona sem root) |
| Servidor na nuvem para o app | Tudo roda no próprio celular; a internet só é usada para IA, voz e web |
| Overlay `SYSTEM_ALERT_WINDOW` | Sessão oficial de assistente do Android (`VoiceInteractionSession`) |

## App de PC (desktop/, Electron)

A LUMNA no PC como programa: janela própria, ícone na bandeja (fechar a janela deixa ela rodando, e o
"Oi Emma" continua ouvindo) e atualização pelo botão "Atualizar", como no celular.

| Arquivo | O que faz |
|---|---|
| `desktop/main.js` | abre a janela, liga o backend Python embutido (porta livre a partir de 8001), cria os segredos e o login no primeiro uso, bandeja, instala atualizações |
| `desktop/preload.js` | a ponte da página com o app: `window.lumnaDesktop` (atualização, assistente flutuante, preferências) |
| `desktop/scripts/prepare.sh` | monta `desktop/res/`: CPython standalone + pacotes do backend (com Vosk), backend, frontend e a identidade do build |
| `.github/workflows/desktop.yml` | gera o `.AppImage` (Linux) e o instalador `.exe` (Windows); roda só quando pedido |

- **Dados** ficam fora do app: `~/.config/LUMNA` (Linux) ou `%APPDATA%\LUMNA` (Windows): banco, workspace,
  modelos de voz, `secrets.json` (login inicial) e `backend.log`. Atualizar nunca apaga nada.
- **Atualização:** `app_update.py` com `LUMNA_DESKTOP` procura o artefato `lumna-desktop-linux-*` ou
  `lumna-desktop-win-*`; no Linux o AppImage novo toma o lugar do atual e o app reabre; no Windows o
  instalador roda em silêncio e reabre.
- **Assistente flutuante:** a página `/assistant` (o painel do celular) numa janela transparente sempre por cima,
  no canto/borda escolhido em foto da Emma → Voz (`desktop.json`); abre pelo atalho global (padrão
  Ctrl+Alt+Space), pela bandeja ou com "Oi Emma".
- **Windows:** o terminal da sandbox roda sem os limites POSIX (CPU/memória) e sem troca de usuário.
- **Rodar sem empacotar:** `cd frontend && yarn build`, `desktop/scripts/prepare.sh linux`,
  `cd desktop && npm i && npm start`.


## Rotas e caneta na conversa fluida

Com a conversa fluida ligada, `turn_route` (`backend/routes_chat.py`) lê a mensagem e escolhe a rota: trabalho (criar, mudar, consertar, testar, ou um "pode" a algo combinado) usa a **Coder**; um plano, dentro de um projeto, usa a **Planner**; conversa fica na **RAG** (projeto) ou na **Chat** (fora dele). Rota sem modelo escolhido não muda nada. Foto continua na Visão.

A **caneta** (Aparência) fica ao lado do microfone. Armada, a próxima mensagem vai com `marker: "pen"`: usa a Coder, e a trava da verdade cobra que algo tenha sido feito, mesmo que a frase soe como conversa.

## Conversa e trabalho em modelos separados (`backend/duo.py`)

Teste, desligado de início: Configurações → Roteamento. Um modelo conversa (rota `talker`) e, quando há trabalho, termina com um bloco de tarefa. Só a tarefa vai para o modelo das rotas de sempre, que usa as mesmas ferramentas, aprovações e conferências. Depois quem conversou conta o resultado a partir dos registros, e a mesma trava da verdade lê o que foi dito.

- Conteúdo adulto nunca vai para um Claude, nem por um revendedor: vai para a rota `hot` ("Trabalho adulto"), e sem ela o app diz que falta escolher. Se ele só aparece no meio do trabalho, o modelo é trocado ali.
- Conteúdo adulto com menor de idade não vai para modelo nenhum.
- Se quem conversa não responde (um PC desligado, por exemplo), a resposta é feita por um modelo só, e isso aparece embaixo dela.
- Um provedor pode estar na rede da casa (`netguard.assert_provider_url`), como um modelo no PC.
- "Quem recusou" (`backend/refusals.py`): a Emma, o filtro do provedor, a ferramenta de imagem ou o próprio app.

Os testes (`duo_test.py`) mudam as rotas do servidor inteiro: rode o arquivo sozinho, não junto com a suíte.

## Perfil comum e perfil privado (SFW / NSFW, `backend/nsfw_profile.py`)

- **A tag:** cada conversa e cada memória de projeto tem `nsfw` (o perfil em que nasceu). Um check único filtra tudo pelo perfil atual: `scope(query)` nas listas e `visible(doc)` ao abrir por id. O que é do outro perfil responde 404, como se não existisse.
- **O que é filtrado:** a lista de conversas, as mensagens, o chat, a geração de imagem, as memórias, a busca e o registro de comandos.
- **Migração:** uma vez só, tudo o que existia antes vira privado (NSFW).
- **Persona:** `personality` e `system_prompt` valem pro privado; `personality_sfw` e `system_prompt_sfw` pro comum. Com o comum vazio, entra uma Emma apropriada (`SFW_PERSONALITY`). O `GET /settings` nunca manda os textos do outro perfil (`mask`).
- **Troca:** `POST /api/profile`. Ir pro privado pede a senha; no Android, a digital libera a senha salva pelo "Entrar com digital". Depois de 5 erros, trava por 5 minutos. Voltar pro comum é livre.
- **Ao abrir o app:** `POST /api/profile/boot` volta pro comum, a não ser que "Abrir sempre no perfil privado" (`nsfw_on_start`) esteja ligado. Isso roda uma vez por carregamento da página.
- **Configurações:** o `GET /settings` diz em que perfil foi lido (`profile_nsfw`), e a página busca de novo a cada troca. A tela de Persona só preenche e só salva quando essa marca bate com o perfil atual.
- **Tela:** o cadeado (`ProfileButton`) fica no topo; a interface fala "perfil comum" e "perfil privado". Cada perfil tem a sua própria **lista de temas** e o seu tema escolhido (`lib/theme`): wallpapers e edições de um nunca aparecem no outro. O comum começa nos temas de fábrica, sem wallpaper, e é esse visual que aparece enquanto o perfil ainda não carregou.
