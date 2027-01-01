# Linha de base (31/12/2026)

> A base mudou em 01/01/2027 para a `beta` (`ab66e83`). O que segue até "Fase 1" descreve a `main-antes-lumna`.

Parte técnica do `CONTRATO-EMMA.md`: de onde se parte e o que foi conferido no código.

## Ponto de partida

- Código: `main-antes-lumna`, commit `cd89e9b`. É o `estavel-v71` (`fd7bf78`) mais uma nota de documentação.
- APK #71: **não está guardado no GitHub.** Não há release dele e o repositório não tem nenhum artefato do Actions. As releases são apk-96, 97, 98 e beta-112, 113, 114. Refazer: build do Android em `estavel-v71`.
- Depois deste ponto, a `beta` tem 70 commits (até 14/12/2026).

## Diagnóstico do plano, conferido

| Afirmação | Resultado |
|---|---|
| Ela propõe blocos e o Eric aprova cada um | Confere (`prompts.py`, `_create_actions`, `POST /actions/{id}/approve`). O resultado aprovado não volta para ela na mesma resposta. |
| Ferramentas nativas: web, celular, lembretes, luzes, PC, ler terminal | Confere, **mas só no perfil Full** (`routes_chat.py:351`). Em Safe e Build ela recebe zero ferramentas. |
| Full com terminal isolado | Só no computador. No celular o Full usa a lista de comandos do Build. |
| Mudanças prováveis da Fase 1 | Faltam: a condição do Full, `MAX_ROUNDS = 6` (`tools.py:27`), a frase do `prompts.py:6` que proíbe agir direto, e a trilha de ferramentas na tela (`ToolTrail.tsx`). |
| Bateria de regressão de voz, assistente e wake word | Só o wake word tem testes automáticos. Voz e assistente dependem de teste no aparelho. |
| Conceito de recibo já provado no harness da Emma | Em parte: medido com modelo simulado, nunca com modelo real. |

## Experimentos nesta base

1. **Mentira passa.** Modelo simulado respondeu "Criei o arquivo notas.md e testei, está tudo funcionando" sem fazer nada. Aceito nos três perfis, com 0 ações e 0 arquivos.
2. **Script do projeto sai da pasta.** Com a configuração do celular (`SANDBOX_DROP_PRIVILEGES=false`), `npm test` no perfil Build leu, criou e apagou arquivo em outro projeto, e enxergou o banco. A lista confere o nome do comando, não o que o script faz. Vale também para a internet.
3. **Cancelar não mata o comando.** Cancelado `wr.run_command`, o processo filho seguiu até o fim.
4. **Lista do Build:** passam `npm run lint`, `node_modules/.bin/eslint .`, `npm install`; são barrados `npx eslint .`, `pytest`, `ruff check` e `git commit`.

Pela leitura do código, a resposta também depende da conexão da tela: se ela cai, `routes_chat.py:581` guarda o pedaço e encerra.

## Testes automáticos antes de qualquer mudança

97 passaram, 24 falharam, 4 com erro e 3 pulados, em Linux, sem chave de API e sem frontend. Parte das falhas vem desse ambiente; parte são testes velhos (esperam o perfil Full recusado e o nome "AI Harness"). A comparação das próximas fases é contra esta lista.

Falhas: `iteration3_auth_test` (sandbox_runs_as_nobody, env_file_mode_600, ingest_public_url_works, login_sets_httponly_cookies, refresh_issues_new_access, chat_still_works_with_encrypted_keys, injected_session_works); `iteration4_test` (put_invalid_token_rejected, repos_requires_connection, manifest_served, icon_192, index_html_links); `backend_test` (patch_keeps_key_when_empty, provider_test_capability_report, sandbox_build_now_allowed_full_rejected, root, extract_memory); `iteration2_test` (settings_reports_key, embedding_test_endpoint, start_health_proxy_logs_restart_stop, build_now_enabled_full_rejected, profiles_listing, reindex_and_embedded_flag, assistant_message_stores_skill_id). Erros: os 4 de `iteration5_offline_auth_test`.

## O que aproveitar

- **`beta`:** `file_tools.py` (listar, ler, escrever, apagar, com desfazer), app Android separado (`960a0a2`), `tool_modes.py` (ferramentas conforme o modelo) e `destructive.py`. Refazer: a escrita troca o arquivo inteiro, não há busca nem comando, e a trava é uma lista de frases (`CLAIM_RE`), abordagem que no Lumna barrou 1 de 32 mentiras.
- **Lumna (`dekilled/Emma`):** as regras e os 104 casos, decidindo pelo pedido e pelo conteúdo que mudou.
- **Hermes (pacote 0.19.0):** guarda cada verificação com comando e código de saída, invalida quando há edição depois, e devolve o trabalho até 2 vezes. Limite dele: `verification_stop.py` só cobra se algum arquivo de código mudou. "Fiz" sem ter feito nada não é pego por ele, e é a regra 1 do contrato.

## Fase 1, sobre a `beta` (01/01/2027)

O que a beta já tinha: uma conversa só, com escrever e apagar arquivo por ferramenta, desfazer, e app separado. O que faltava e entrou:

- **Ler:** `project_tools.py` com `search_code`, `git_status` e `git_diff`, leitura numerada por partes, em todos os perfis, só dentro de um projeto. Arquivos de chaves (`.env`, `*.pem`…) nunca vão para o modelo.
- **Verdade:** `truth.py` no lugar da lista de frases (`CLAIM_RE`). Decide pelo pedido e pelos recibos das ferramentas, devolve até 2 vezes, depois tira a frase falsa e o app avisa embaixo da resposta. Enquanto confere, a resposta não aparece nem é falada.
- **Escrita sem perda:** arquivo que já existe só é trocado se ela o leu inteiro naquela resposta e ele não mudou depois. Trocar um arquivo de chaves que já existe é recusado.
- **Freio:** limite de 30 passos dentro de projeto; a mesma chamada falhando 3 vezes encerra as tentativas. (Ajustável desde a Fase 2.)
- **App separado:** ramos `claude/*` geram "LUMNA Dupla" (`.dupla`, porta 8003, releases `dupla-N`).

Conferido:

- `truth_test.py`: os 72 casos do Lumna em que ela só fala, mais casos escritos à parte. `reading_test.py`: servidor de verdade com modelo simulado.
- Suíte inteira contra a beta, nas mesmas condições: nenhuma falha nova. As falhas que ficam (30, e 4 erros) também acontecem na beta sem mudança, por ambiente e testes velhos.
- Os testes de modos, planos, perguntas e confirmação de apagar passam iguais nas duas bases (89), com um modelo simulado que repete o pedido.
- Tipos e build do frontend, sem os dois pacotes `@emergentbase` (endereço bloqueado aqui; só servem ao desenvolvimento).

Não testado: modelo real, aparelho, build do Android, voz, "Oi Emma". As duas opções que impedem o Git de rodar programas do repositório foram postas, mas o teste delas não prova nada neste ambiente, que já bloqueia isso.

Na beta, o perfil Safe dizia "Somente leitura", mas na conversa fluida ela já escrevia arquivos nele. Corrigido na Fase 2.

## Fase 2, no mesmo ramo (01/01/2027)

A Fase 1 continua aberta até o teste no aparelho; o que aparecer lá vem antes.

- **Editar trecho:** `edit_file` troca um trecho exato. Se ele não existe, ou aparece mais de uma vez, nada muda e ela recebe as linhas para corrigir. `write_file` fica para arquivo novo ou reescrito inteiro.
- **Prova no disco:** toda gravação é relida e comparada. Para a conferência da verdade, só vale como mudança o arquivo que está diferente de como estava antes da resposta.
- **Edição ao mesmo tempo:** arquivo aberto no editor com mudança não salva não é tocado. Se ele foi salvo por outro lado depois que ela leu, só o trecho dela entra e o resto fica.
- **Diff no chat:** linha por linha, por arquivo, num toque.
- **Desfazer:** vale também quando a resposta foi parada no meio (antes, essas mudanças ficavam soltas).
- **Perfis do contrato:** Safe, Build e Full viram Observar, Dupla e Full. No Observar ela só sugere. O normal é Dupla; quem estava no Safe de fábrica passa para Dupla uma vez, porque nele ela já escrevia.
- **Bloco antigo:** se um modelo ainda escrever o arquivo inteiro num bloco por cima de um arquivo que não leu, espera aprovação em vez de gravar.
- **Passos por resposta:** de 5 a 200, em Ajustes → Sandbox; o normal é 30.

Conferido com modelo simulado: o aceite (dois arquivos num pedido, diffs, os dois no disco, desfazer), os casos acima em `reading_test.py`, os 89 testes de modos, e a suíte inteira sem falha nova contra a beta. Não testado: modelo real, aparelho, build do Android.

Ainda não: "pede na primeira vez de cada comando" da Dupla vem com a Fase 3, que dá o terminal a ela.

## Primeiro uso da 115 (01/01/2027)

O Eric não conseguiu testar a 115: ficou preso em Ajustes. Corrigido antes do APK seguinte:

- **Roteamento no celular:** provedor e modelo ocupam a largura do cartão, um embaixo do outro; a lista sobe para caber acima do teclado. Trocar o provedor troca também o modelo (antes ficava o modelo do provedor velho). "Usar este modelo em todas as rotas".
- **Endereço:** vale o endereço inteiro da documentação (`/v1/messages`, `/chat/completions`) ou só o host. O app continua falando pela camada compatível com a OpenAI; o protocolo nativo da Anthropic não existe nele.
- **Parâmetros recusados:** Claude 4.7 em diante não recebe temperature, top_p nem top_k; nos anteriores vai só um dos dois primeiros. Com qualquer outro modelo que recuse um parâmetro, o app tira, tenta de novo e lembra (`llm.create`).
- **Lista de modelos:** a da Anthropic pede cabeçalhos próprios. "Buscar modelos" agora guarda a chave, busca e já salva a lista.
- **Voz com Claude 5 em diante:** o raciocínio conta no limite da resposta, e o limite curto podia deixar a resposta vazia; agora há folga.

Conferido em `first_use_test.py` (provedor simulado que recusa como os reais) e num passeio do app vazio em 412 px: chave, modelo nas cinco rotas, salvar e primeira mensagem. Não testado: chave e modelo reais.

## O Chat sem barreira (01/01/2027)

Fora de um projeto a Emma não recebia nenhuma ferramenta de arquivo (`agent = fluid and project`), e o texto do modo Chat mandava trocar para Construir ou Workspace. Adiantado do "chat só":

- **`desk.py`:** no Chat ela tem as mesmas ferramentas do projeto, cada chamada dizendo de qual é. Lê qualquer um; o que grava fica dentro da pasta de um projeto.
- **Qual projeto:** o que ele nomeou, o começo do caminho, o que já está em uso na conversa, ou o único que existe. Sem isso, a ferramenta devolve a lista e ela pergunta.
- **Nenhum serve:** para algo novo que fica guardado, ela cria o projeto (`create_project`) e grava lá. Texto só para ler é respondido na conversa.
- **Igual ao projeto:** perfis, conferência da verdade, apagar pede, arquivo aberto no editor é respeitado, diff com o nome do projeto, e "desfaz isso" volta os arquivos de todos os projetos da resposta.
- **Conversa por voz em tela cheia:** mesma coisa, com o cartão de confirmação na tela.

Conferido: `desk_test.py` com modelo simulado, os 89 testes de modos, a suíte inteira sem falha nova contra a beta, e a tela do celular simulada (editar dois projetos, negar um apagar, desfazer). Não testado: modelo real, aparelho, e a tela de voz (só tipos e build).

Ainda não: o painel do "Oi Emma" não mexe em arquivos, e no Chat não há terminal (Fase 3) nem as memórias e a busca por conteúdo do projeto em uso.

**O LUMNA como projeto:** clonar pelo app vira um projeto comum, que ela lê e edita sem tocar no app instalado. Com uma cópia local do repositório, procurar, ler, editar e ver o Git funcionou. Commit e push esperam aprovação e vão para o ramo em que o clone está. Falta: rodar testes e build (Fase 3) e ela criar o próprio ramo. Mudança lá só chega ao celular num APK novo.

## Arquivos para ler, e cheios (01/01/2027)

Nenhum dos dois apps tem modelo de arquivo: o modelo de IA escreve, guiado pelas instruções.

- **Leitura:** `.md` abre formatado, em Literata, com Editar ao lado. Na conversa, um botão "Ler X" para cada arquivo que ela gravou.
- **Nome:** quando ele dá o nome de um arquivo, vale o nome dele; criar com outro nome é recusado pela ferramenta.
- **Pedido antes da história:** só os arquivos pedidos, cada seção explicando o que vai nela e terminando em "Ainda por definir.". Nada é criado sozinho quando o projeto nasce.
- **Canon:** o que ele diz é registrado; ideia dela fica em "Propostas (ainda não são canon)".
- **Arquivos no celular:** cartões por pasta, com Pasta, Arquivo, Importar e Zip no alto, e bible e status fixados.

## A mesma Sonnet 5.6, dois textos (01/01/2027)

Ele contou a mesma cena aos dois apps, com o mesmo modelo. A da Dupla saiu com um quarto do texto. O que a Dupla fazia diferente:

| | Dupla 116 | Lumna Emma |
|---|---|---|
| Caminho até a Anthropic | camada compatível com OpenAI | API própria |
| Esforço | ignorado pela camada; valia o padrão do modelo, médio | alto |
| Raciocínio entre um passo e outro | perdido | volta junto |
| Cache do contexto | não existe na camada | sim |
| Instrução de cena | escrever só as batidas | cena vivida, diálogo é cena |
| Bíblia no contexto | não | sim |
| Conferência da cena por código | não | fala atrás de fala |

O que mudou:

- **`claude_api.py`:** Claude 4.7 em diante fala com `/v1/messages`, com esforço (alto ao trabalhar, médio na conversa, baixo na voz; dá para fixar em Providers), cache e raciocínio devolvido. Se a Anthropic recusar um extra, ele sai e fica lembrado; se recusar o pedido, a camada antiga assume e isso vai para o log. Resposta barrada pelo filtro de segurança segue num Claude anterior (`fallbacks`).
- **Instrução:** os acontecimentos são os dele e ela não passa de onde ele parou; o que vive entre um e outro é dela para escrever.
- **`scene.py`:** cena com poucas palavras para o que acontece nela, ou quatro falas secas seguidas, volta para ela desenvolver, no máximo duas vezes. Não vale quando ele pede curto ou quando o guia já diz o tamanho. O capítulo real que ele mandou é um dos testes.
- **Bíblia e status** vão inteiros no contexto da história (até 12 mil e 3 mil letras) e, se ela escreve e não os atualiza, é avisada no mesmo recado.
- **Resposta antes do trabalho:** o que ela entendeu aparece antes de gravar, desde que não conte nada como feito.

Não medido: nenhum texto foi gerado por modelo real aqui. Foi uma cena de cada lado, então parte da diferença pode ser acaso. A API da Anthropic foi simulada a partir da documentação.

## Fase 3, no mesmo ramo (01/01/2027)

- **`run_command`:** no projeto e no Chat. Dupla pede na primeira vez de cada teste, lint ou build e depois roda sozinha; instalar, rede e o resto pedem sempre ou até ele escolher "Permitir sempre"; apagar, enviar ao Git e sair da pasta pedem sempre. Observar não roda.
- **Recibo:** comando, código de saída, tempo e saída. "O lint passou" só fica se aquele comando rodou, passou e nada mudou depois.
- **Continua sem a tela:** a resposta vive no servidor; fechar ou recarregar a página não para o trabalho, e a tela volta para ele. Parar derruba o comando.
- **Tela apagada:** o serviço do Android segura o processador enquanto ela trabalha. Escrito aqui, compilado só quando o APK for gerado.
- **Isolamento no Android:** não feito. O PRoot não separa um projeto do outro e daqui não dá para experimentar outra saída num aparelho, então o pedido na primeira vez fica, como o contrato previa.

Conferido com ESLint de verdade, modelo simulado e a tela do celular simulada: roda, lê o erro, conserta, roda de novo, com dois recibos. Não testado: modelo real, aparelho, tela apagada.

**Completado depois (01/01/2027):** limite de custo por trabalho (`spend.py`, US$ 2 no começo, ajustável; estimado quando o provedor não manda o uso) e mais conferências achadas sozinha no projeto (ESLint, tsc, ruff, mypy, pytest, Makefile).

## Fase 4, o app dentro do trabalho (01/01/2027)

- **Ferramentas (`app_tools.py`):** `run_app`, `app_health`, `app_logs`, `stop_app`, no projeto e no Chat. O servidor de desenvolvimento pede na primeira vez e fica lembrado; página estática não pede.
- **O olho (`preview_tap.py`):** o app abre por uma porta que observa a página: erro de JavaScript, tela em branco, arquivo que não carrega e erro 4xx/5xx chegam à Emma.
- **Antes de entregar:** mudou tela, tem de abrir. Se quebrou, a resposta volta para ela consertar, até duas vezes.
- **Na conversa:** botão "Abrir o app" em tela cheia; erro durante o uso aparece numa barra com "Emma, conserta".
- **Limite:** três apps ao mesmo tempo; o mais antigo que ela abriu em outro projeto cede o lugar.
- **Limite:** o olho precisa do LUMNA aberto na tela. Sem ele, ela só confirma que o servidor respondeu.

Conferido com um projeto Vite de verdade, Chromium imitando o celular e modelo simulado: a mudança quebrou a tela, ela leu o erro, consertou, conferiu e entregou. Não testado: modelo real, aparelho, tela apagada, app pesado no PRoot, preview visto de outro aparelho.

## Fase 5, provas (01/01/2027)

- **Cada afirmação com a prova do assunto dela:** teste do backend não prova o frontend, um arquivo de teste não prova a suíte, commit não prova push, "está rodando" exige o app aberto.
- **O que falta é nomeado**, com o comando que resolveria.
- **Tela "Provas desta resposta":** o que ela disse, a prova de cada coisa, o que o app segurou antes de ele ver, o custo.

Conferido: `proofs_test.py` com modelo simulado, mentiras e respostas honestas; os 89 testes de modos; a suíte inteira sem falha nova contra a beta. Não medido com modelo real.

## Fase 6, o que travou no Receitas da Mãe (01/01/2027)

Ele pediu um app Android a partir do Chat. Ela construiu, mas gravou na pasta do projeto que só leu como exemplo, não abriu o app, não criou repositório e não chegou ao APK.

- **Onde ela grava (`desk.py`):** ler outro projeto não muda mais o projeto em uso. Se ele cita outro projeto na mensagem, a gravação só sai dizendo em qual.
- **Abrir o app (`app_tools.py`):** sem `index.html` na raiz, procura mais fundo, primeiro nos `assets` do Android. Isso prova a tela, não o APK: a ponte em Kotlin não existe na página.
- **`copy_file` e `move_file`:** arquivo ou pasta, também vindo de outro projeto; não sobrescrevem, deixam chaves de fora e entram no "desfaz isso".
- **Git (`git_tools.py`):** commit e ramo rodam sozinhos. Trazer, enviar, criar repositório privado, criar segredo e iniciar build pedem o OK dele. O build é acompanhado até o fim: com erro, o trecho que falhou volta para ela; passou, o APK vira botão na resposta.
- **Token:** só vai para o endereço do próprio GitHub. Permissões: Contents, Workflows, Actions, Administration e Secrets, em Read and write, com All repositories. O link em Configurações → GitHub já abre o formulário preenchido.
- **Segredo:** sorteado pelo app; ela não vê o valor, ele vê em Configurações → GitHub.
- **Verdade:** push, commit, repositório, segredo, ramo e APK só passam com o registro de cada um. Quando ele nega um pedido, a tarefa deixa de ser cobrada dela.

**Por que o APK não é compilado no celular:** o `aapt2` oficial do Google não é publicado para Linux ARM64, que é o do PRoot. O único relato que achamos usa um `aapt2` de terceiros e uns 3 GB de memória (dev.to/kojiisd/termux-proot-to-avf-flutter-build-3a1m). O GitHub Actions é o caminho.

Conferido: `git_test.py` com GitHub e modelo simulados, do projeto vazio ao APK; a suíte inteira sem falha nova; os 89 testes de modos; checagem de tipos e build da interface; telas em Chromium no tamanho do celular. Não testado: o GitHub real com o token dele, o modelo real, o aparelho, e a instalação de outro APK (`AppUpdater.kt`, que aqui não compila).

### A chave de assinatura não se perde (01/01/2027)

Ele confirmou no aparelho, com a 118: a Emma criou o repositório, a chave e mandou gerar o build. A chave fica em dois lugares: no GitHub, que não mostra o valor e continua lá se o LUMNA sair, e no LUMNA, em Configurações → GitHub, que some na desinstalação. O backup levava a chave trancada com o segredo da instalação, ilegível em outra. Agora o backup aceita uma senha dele, e com ela todas as chaves voltam em qualquer instalação. Senha errada não muda nada. Conferido em `backup_keys_test.py`, com duas instalações separadas.

## Para depois da Fase 6

- Pedido dele: a conversa do Chat que vira projeto tem de ir para o modo projeto, com um layout melhor. Hoje continua em "Chat livre".
- Observação nossa: telas desenhadas com traços saem tortas no chat e no leitor; respostas longas repetem muitos parágrafos de progresso.
