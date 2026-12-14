# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Guia da história com campos demais?** O usuário achou muitos campos; ver no uso se vale enxugar
  (ex.: juntar Permitido/Proibido em "Limites", esconder os menos usados).

## Pacote atual (antes do próximo APK)

1. Chamadas no formato do Claude (function_calls/invoke) são lidas; texto vazio com tool_calls vai
   como null.
2. Modo de ferramentas por modelo (tool_modes.py): detectado pela lista de modelos (Venice
   supportsFunctionCalling, OpenRouter supported_parameters), pelo "Testar capacidades" (ping) ou por
   uma falha na conversa; escolha no ⚙ (automático/nativas/texto); no texto, cada família na sua
   língua (Claude em XML); histórico com as ferramentas como chamadas de verdade, sem "→ Leu X".

## Pacotes já fechados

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
