# AI Harness: reformulação da UI (visual moderno + uso no celular)

O cockpit de AI ganha um visual mais moderno e um layout que se adapta de verdade a telas pequenas.
No celular, o terminal deixa de ser um console livre e vira um painel para duas tarefas: conectar ao GitHub e instalar dependências.

## Para quem é
- O usuário único do Harness, que usa o computador para o trabalho pesado e o celular para acompanhar, conversar com a AI, aprovar ações, sincronizar com o GitHub e instalar dependências.

## Funcionalidades e experiência

### No computador (visual novo)
- Mesmo formato de IDE, mais limpo. A barra lateral pode encolher para uma coluna só de ícones. Os painéis têm cantos e espaçamentos mais generosos, as transições são suaves e há uma barra de status embaixo (projeto, perfil do sandbox, modelo, app rodando, aprovações pendentes).
- Paleta de comandos (Ctrl/Cmd+K) para trocar de projeto, modo, sessão ou skill e rodar ações rápidas.
- Os modos Chat, Plan, Build e Workspace mantêm cada um sua cor e ficam mais distintos. O modo ativo tinge levemente a interface.
- As mensagens do chat ficam mais legíveis: blocos de código com botão de copiar, fontes citadas como "chips" clicáveis e cartões de ação mais claros (proposto → aguardando aprovação → executado).

### No celular (layout adaptado)
- **Barra de abas embaixo** com cinco destinos: Chat, Projetos, Workspace, Terminal e Aprovações. A aba Aprovações mostra um contador de pendências.
- **Chat em tela cheia**, com o seletor de modo no topo, um campo de mensagem que não fica escondido atrás do teclado e as skills num painel que sobe de baixo.
- **Projetos:** lista de projetos e, dentro de cada um, sessões, memória e skills em seções empilhadas.
- **Workspace:** árvore de arquivos → visualização do arquivo → pequenas edições em editor simplificado. O diff aparece empilhado (antes/depois), não lado a lado. O preview ocupa a tela inteira.
- **Contexto RAG** (fontes citadas) abre como um painel de baixo ao tocar numa citação, em vez de ocupar uma coluna.
- **Aprovações:** cartões grandes com botões Aprovar e Rejeitar fáceis de tocar e acesso ao diff.
- **Terminal móvel "Git & Dependências":**
  - **GitHub:** conectar a conta com um token, listar repositórios, clonar um repositório como novo projeto, fazer pull e fazer commit + push com mensagem. Todo push passa pela aprovação.
  - **Dependências:** botões gerados a partir do projeto (npm/yarn install, criar `.venv`, pip install -r requirements.txt), com o log ao vivo.
  - **Linha de comando opcional**, com barra de atalhos acima do teclado (↑ histórico, Tab, limpar, comandos frequentes) e as mesmas regras de segurança do computador.

### Conexão com o GitHub (nova capacidade)
- Tela em Config para salvar um token de acesso do GitHub (fine-grained). O token fica guardado criptografado no servidor e nunca aparece na tela, nos logs nem na configuração do repositório clonado.
- Operações: listar repositórios, clonar para a pasta raiz, pull, commit + push.
- Clonar e fazer pull rodam direto. Commit + push viram ações na fila de aprovação, mostrando os arquivos alterados. Scripts e hooks do repositório clonado não são executados.

## Fluxo do usuário
1. Faz login no celular ou no computador.
2. No celular, cai direto no Chat. Pela barra de baixo, alterna entre Projetos, Workspace, Terminal e Aprovações.
3. Em Config → GitHub, cola o token uma vez.
4. No Terminal móvel, escolhe "Clonar repositório". O repositório vira um projeto novo e é indexado.
5. Toca em "Instalar dependências" e acompanha o log.
6. Conversa com a AI no modo Build. As propostas aparecem na aba Aprovações, onde aprova ou rejeita.
7. Abre o Preview em tela cheia para conferir o app.
8. No Terminal móvel, faz "Commit & push". A ação vai para a fila, é aprovada e enviada ao GitHub.

## Visual e sensação
- Mantém a identidade escura de ferramenta técnica, mais refinada: superfícies com leve profundidade e translucidez, cantos mais arredondados, tipografia com hierarquia mais clara e micro-animações discretas.
- No celular, tudo tem área de toque confortável (mínimo ~44px), com painéis que sobem de baixo e gestos simples (arrastar para fechar).
- Os estados de segurança continuam explícitos e bem visíveis nas duas versões.

## Fases de implementação

### Fase 1 (MVP, construída agora): UI responsiva + visual novo + Git & Dependências
- Visual moderno no computador: barra lateral que encolhe para ícones, barra de status, paleta de comandos e refinamento de chat, cartões e painéis.
- Layout de celular completo, com barra de abas, chat em tela cheia, projetos, Workspace simplificado (árvore, visualização, edição leve, diff empilhado, preview em tela cheia), contexto em painel de baixo e aprovações em cartões.
- Terminal móvel "Git & Dependências", com ações guiadas e linha de comando opcional com barra de atalhos.
- Conexão com o GitHub por token: listar, clonar como projeto, pull e commit + push com aprovação.
- App "instalável" na tela inicial do celular (ícone e tela cheia, sem funcionar offline).

### Fase 2: PWA completo + notificações
- Notificações push quando houver ação aguardando aprovação, build/app com erro ou resposta longa da AI concluída.
- Carregamento mais rápido e tela básica mesmo com conexão instável.
- Tema claro opcional, com alternância.

### Fase 3: caminhos para app nativo (opcional, conforme necessidade)
- **Opção A: casca nativa (Capacitor)** do mesmo app web, para publicar na App Store e Play Store, com notificações nativas e login biométrico. Reaproveita quase todo o código.
- **Opção B: app nativo dedicado (React Native/Expo)** focado em "controle remoto": chat, aprovações, Git e logs. É outro código e mais caro, e só vale se a experiência web não for suficiente.
- O terminal completo continua sendo do computador. No celular, ele segue orientado a tarefas.

## Premissas
- A reformulação vale para a mesma aplicação web (um código só). Nada de app nativo na Fase 1.
- Direção visual: manter o tema escuro atual, mais refinado. O tema claro fica para a Fase 2. (Pergunta não respondida.)
- Notificações ficam para a Fase 2. (Pergunta não respondida.)
- O papel do terminal no celular é GitHub + dependências. A linha de comando livre existe como opção, mas não é o foco.
- A conexão com o GitHub usa um token fine-grained criado pelo usuário no GitHub, com permissão de **Contents: leitura e escrita** e **Metadata: leitura**, limitado aos repositórios desejados. Login com o GitHub (OAuth) não entra agora.
- Clonar e fazer pull não pedem aprovação. Commit + push sempre pedem.
- Repositórios clonados entram como projetos novos na pasta raiz única e são indexados automaticamente.
- Instalar dependências exige o perfil Build, que já está ativo. As regras de segurança atuais continuam valendo, inclusive a proibição de executar scripts de instalação.
- Editar código no celular fica em "edição leve". O editor completo com diff lado a lado continua sendo do computador.
- Os 4 próximos passos anteriores (Google com seu email, troca de senha, fechar a auditoria, reload do preview) estão guardados e não entram nesta reformulação.
- Todas as funcionalidades existentes continuam iguais. A mudança é de interface, mais a nova conexão com o GitHub.
