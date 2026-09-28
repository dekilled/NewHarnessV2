# Personalização Visual do AI Harness

Um editor de aparência dentro do Harness que deixa você trocar background, cores, fontes e a transparência/blur das áreas da interface.
Tudo aplicado ao vivo, salvo no próprio navegador (funciona offline) e organizado em temas nomeados que você pode alternar.

## Para quem é
Para você, dono do Harness, que usa a ferramenta como cockpit pessoal e quer adaptar o visual ao seu gosto e ao ambiente (mais escuro, mais translúcido, com uma imagem de fundo, fontes maiores etc.), sem depender de internet nem de conta na nuvem.

## Funcionalidades principais e experiência
Uma nova seção **Aparência** dentro da tela de Configurações, com **pré-visualização ao vivo** (as mudanças aparecem na hora) e os seguintes controles:

- **Imagem de background**
  - Enviar suas próprias imagens (uma para **desktop** e outra para **mobile**).
  - Se a imagem de mobile não for enviada, a de desktop é usada nos dois.
  - **Overlay escuro** por cima da imagem com **opacidade configurável** (deslizador de 0–100%), para garantir legibilidade.
  - **Prévia lado a lado** de como o fundo fica em desktop e em mobile.

- **Superfícies translúcidas** (header, sidebars e terminal)
  - **Opacidade** e **blur (desfoque)** ajustáveis para: header, barra lateral esquerda, painel direito e painel inferior (terminal/aprovações).
  - **Opção extra no header**: transparência **sem** blur (deixar o header translúcido, mas com o desfoque desligado).

- **Cores** (6 papéis)
  - Primária, Secundária, Terciária, Highlight (destaque), cor de Título e cor de Subtítulo — cada uma com seletor de cor.

- **Fontes**
  - Estilo/família da fonte, escolhido de uma **lista curada** (mantém o funcionamento offline).
  - Tamanho da fonte (escala do texto da interface).

- **Temas nomeados**
  - Salvar as configurações atuais como um tema com nome (ex.: "Escuro Roxo", "Foco Claro").
  - **Alternar** entre temas salvos com um clique; o tema escolhido vira o ativo.
  - Editar, renomear e excluir temas.
  - **Presets prontos** (alguns temas de fábrica) para começar rápido, que podem ser aplicados como estão ou usados como ponto de partida.
  - **Restaurar padrão** (volta ao visual original do Harness).

- **Escopo e armazenamento**
  - **Global** por enquanto: o tema ativo vale para a ferramenta inteira.
  - Salvo **apenas neste navegador** — nada vai para servidor, 100% offline.

## Fluxo de uso
1. Abrir Configurações → aba **Aparência**.
2. Escolher um preset ou começar do tema padrão.
3. Ajustar background (upload desktop/mobile + opacidade do overlay), opacidade/blur das superfícies, cores e fontes — vendo a prévia mudar ao vivo.
4. Salvar como um tema nomeado.
5. Depois, alternar entre temas salvos quando quiser; o Harness abre sempre com o último tema ativo.

## Sensação de UI/UX
Painel de edição organizado por grupos (Background, Superfícies, Cores, Fontes, Temas), com deslizadores, seletores de cor e miniaturas de prévia. A prévia ao vivo é o centro da experiência: cada ajuste reflete imediatamente na interface real ao redor, sem precisar salvar para ver o efeito. Presets aparecem como cartões clicáveis. Tom coerente com o visual atual do Harness (escuro, translúcido, tipografia display).

## Fases de implementação

### Fase 1 — MVP (construída agora)
- Aba **Aparência** em Configurações com prévia ao vivo.
- Background: upload desktop + mobile, overlay escuro com opacidade configurável, prévia desktop/mobile.
- Opacidade + blur para header, sidebar esquerda, painel direito e terminal; toggle de transparência sem blur no header.
- 6 papéis de cor (primária, secundária, terciária, highlight, título, subtítulo).
- Fonte: família (lista curada) + tamanho.
- Temas nomeados: salvar, alternar, editar, excluir; alguns presets de fábrica; restaurar padrão.
- Tudo salvo localmente no navegador (offline), escopo global.

### Fase 2 — Futuro
- **Temas por projeto** (cada projeto pode sobrescrever o tema global).
- **Exportar/importar** um tema como arquivo, para levar entre navegadores/máquinas.
- Mais presets e controles mais granulares (ex.: separar sidebar esquerda do painel direito, ajustar bordas e sombras).

### Fase 3 — Futuro
- Sincronização opcional dos temas no servidor entre dispositivos.
- Variantes de base clara (light mode) além do escuro.
- Troca automática de tema (ex.: por horário) e links de tema compartilháveis.

## Suposições (decisões tomadas sem perguntar)
- A personalização fica em uma nova aba **Aparência** na tela de Configurações existente.
- **Tema padrão = aparência atual** do Harness, então nada quebra: quem não personalizar continua vendo o visual de hoje.
- **Superfícies cobertas**: header, sidebar esquerda, painel direito e painel inferior (terminal/aprovações). "Sidebars" inclui esquerda e painel direito.
- O **overlay** do background é escuro (preto) com opacidade ajustável; opacidade e blur das superfícies são deslizadores com faixas pré-definidas.
- **Mapa de cores**: primária = ação/acento principal (botões, foco); secundária e terciária = acentos de apoio; highlight = realce/seleção; título e subtítulo = cores de texto de cabeçalhos.
- **Fontes** vêm de uma **lista curada** embutida (para não depender de internet); o tamanho é uma escala aplicada ao texto da interface.
- Imagens de background são guardadas **no próprio navegador**; imagens muito grandes podem ser reduzidas automaticamente para caber no armazenamento local.
- Serão incluídos **cerca de 4–6 presets** de fábrica.
- A prévia é **ao vivo na própria ferramenta** (aplica imediatamente); "Restaurar padrão" reverte tudo.
- Como o armazenamento é só neste navegador, limpar os dados do navegador apaga os temas (exportar/importar chega na Fase 2).
