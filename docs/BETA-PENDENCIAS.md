# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Guia da história com campos demais?** O usuário achou muitos campos; ver no uso se vale enxugar
  (ex.: juntar Permitido/Proibido em "Limites", esconder os menos usados).

## Pacote atual (antes do próximo APK)

1. Uma conversa só (chat + build): no projeto, a Emma tem ferramentas de arquivo (list_files,
   read_file, write_file, delete_file) em qualquer perfil e faz na mesma resposta quando há pedido ou
   acordo; regra final no fim do prompt; até 16 rodadas; só apagar pede confirmação; "desfaz isso"
   volta a resposta; trava anti-mentira (diz que fez sem ferramenta → refaz). Saíram a portaria
   (fica só o desfazer), a caneta, a oferta e o "Pra quê?".
2. Correção: o stream do modelo é fechado quando o loop para no meio (chamada de ferramenta escrita
   em texto); antes a resposta podia ficar pendurada.

## Pacotes já fechados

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
