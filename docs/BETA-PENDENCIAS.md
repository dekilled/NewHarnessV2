# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Guia da história com campos demais?** O usuário achou muitos campos; ver no uso se vale enxugar
  (ex.: juntar Permitido/Proibido em "Limites", esconder os menos usados).

## Pacote atual (antes do próximo APK)

1. Modo História: Guia da história (`historia/guia.md`, lido em toda resposta) e Rédea por projeto
   (Autor guia, padrão da História / Parceria / Emma livre); janelas de novo projeto e de configurar
   projeto simplificadas.
2. Topo do celular enxuto: projeto com a cor e o estado ("conversando"), busca, perfil e um menu ⋮
   (Comandos, Modos fora do fluido, Ajustes, itens do app Android, Sair); a linha de abas some no
   fluido e quando só há o Chat.
3. Tipos de projeto: Aprendizado é a própria Emma com foco em ensinar (não uma "professora" no lugar
   dela); Ideias salva em `ideias/<tema>.md` quando o usuário pede ("guarda essa ideia" vira escrita
   só nos projetos de Ideias). Modos de modelo nunca editados seguem o texto novo
   (`modes.refresh_templates`). Código fica como está.

## Pacotes já fechados

- beta-107: Preview "Instalar e rodar" (e a Emma propõe o install antes do RUN), perfil Full no
  Preview e nas dependências, conversa fluida no chat do Workspace, bolhas discretas (a ação só
  como "construindo / planejando", o modelo no tooltip).
- beta-106: barra lateral em tabs, topo enxuto, tipo do projeto (Modos em Avançado), Copiar log.
  O "crashed" do preview era falta de dependências (vite), achado com o "Levar pro chat".
