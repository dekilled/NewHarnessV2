# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Testes ao vivo travam às vezes em paralelo** (1 em ~6 rodadas da suíte completa): a requisição
  do teste nem chega ao backend (sem log nem tarefa aberta). Investigar o cliente de teste
  (requests + keep-alive) e o uvicorn; não aparece rodando os arquivos em grupos menores.
- **Guia da história com campos demais?** O usuário achou muitos campos; ver no uso se vale enxugar
  (ex.: juntar Permitido/Proibido em "Limites", esconder os menos usados).

## Pacote atual (antes do próximo APK)

1. Erro 400 (Venice / Claude): chamadas antigas no histórico nativo iam com o JSON cortado (arquivo
   grande); agora os textos longos são encurtados e o JSON fica válido. Um 400 na rodada nativa cai
   para o protocolo de texto nessa resposta (a não ser que "nativas" tenha sido escolhido no ⚙), e o
   erro mostra o que o provedor disse.

## Pacotes já fechados

- beta-113: ferramentas do jeito de cada modelo (detecção pela lista de modelos, pelo Testar ou por
  falha; modo por modelo no ⚙; Claude em XML no modo texto; histórico com chamadas de verdade) e
  leitura do formato de chamada do Claude.
- beta-112: parâmetros por modelo no Roteamento, seletor de modelo com a lista inteira, configurações
  de cada provedor (Venice, Gemini, Groq, OpenRouter, OpenAI, Claude, Ollama) e JSON extra.
- beta-111: bloco de trabalho fechado no fim da bolha (arquivos com +/−, outras ferramentas) e linha
  viva discreta enquanto ela trabalha; texto antes e depois das ferramentas em parágrafos separados.
- beta-110: uma conversa só (chat + build): ferramentas de arquivo na mesma resposta, regra final no
  prompt, até 16 rodadas, só apagar pede confirmação, trava anti-mentira; stream do modelo fechado
  quando o loop para no meio (a resposta podia ficar pendurada).
- beta-109: autonomia da Emma (aponta buracos, pergunta pouco, oferece fazer; "vai" constrói a
  oferta; Emma livre aceita sozinha), chat livre no perfil privado (aviso de perfil e resumo que
  nunca guarda recusa), chave de API limpa e recusa do provider explicada (401/402/403).
- beta-108: Modo História (guia da história e rédea), janelas de projeto simplificadas, topo do
  celular enxuto (menu ⋮), Aprendizado com a Emma de sempre focada em ensinar, Ideias salvando em
  `ideias/` quando pedido.
- beta-107: Preview "Instalar e rodar" (e a Emma propõe o install antes do RUN), perfil Full no
  Preview e nas dependências, conversa fluida no chat do Workspace, bolhas discretas (a ação só
  como "construindo / planejando", o modelo no tooltip).
- beta-106: barra lateral em tabs, topo enxuto, tipo do projeto (Modos em Avançado), Copiar log.
  O "crashed" do preview era falta de dependências (vite), achado com o "Levar pro chat".
