# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Guia da história com campos demais?** O usuário achou muitos campos; ver no uso se vale enxugar
  (ex.: juntar Permitido/Proibido em "Limites", esconder os menos usados).

## Pacote atual (antes do próximo APK)

1. Parâmetros por modelo (temperature, top_p, frequency/presence penalty) no Roteamento, enviados em
   toda chamada do modelo; vazio = padrão do provedor.
2. Seletor de modelo que mostra a lista inteira (parecidos no topo ao digitar), no Roteamento e no
   "Testar" do provedor.
3. Configurações do provedor (provider_options.py): Venice (system prompt deles, raciocínio, web,
   personagem, top_k/min_p/repetition_penalty), Gemini (raciocínio, filtros de segurança), Groq,
   OpenRouter, OpenAI, Claude (orçamento de raciocínio), Ollama, e JSON extra para qualquer um.

## Pacotes já fechados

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
