# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Distinção mais fina entre os outros tipos** (Código, Estudo, Ideias): a História já ganhou
  guia e rédea; pensar no equivalente dos outros.
- **Guia da história com campos demais?** O usuário achou muitos campos; ver no uso se vale enxugar
  (ex.: juntar Permitido/Proibido em "Limites", esconder os menos usados).

- **Perfil privado lembrado ao reabrir.** Trocar de perfil e reabrir o app volta sempre pro comum.
  Já existe "Abrir sempre no perfil privado" (Ajustes → Conta, só aparece dentro do privado), que na
  prática já é "lembrar o último" (`/api/profile/boot` só volta pro comum se ele estiver desligado),
  mas o nome confunde e fica escondido. Ideia: renomear para "Lembrar o último perfil ao abrir",
  explicar direito e conferir no APK que o reinício do app/backend não perde o estado.

## Pacote atual (antes do próximo APK)

1. Modo História: Guia da história (`historia/guia.md`, lido em toda resposta) e Rédea por projeto
   (Autor guia, padrão da História / Parceria / Emma livre); janelas de novo projeto e de configurar
   projeto simplificadas.
2. Topo do celular enxuto: projeto com a cor e o estado ("conversando"), busca, perfil e um menu ⋮
   (Comandos, Modos fora do fluido, Ajustes, itens do app Android, Sair); a linha de abas some no
   fluido e quando só há o Chat.

## Pacotes já fechados

- beta-107: Preview "Instalar e rodar" (e a Emma propõe o install antes do RUN), perfil Full no
  Preview e nas dependências, conversa fluida no chat do Workspace, bolhas discretas (a ação só
  como "construindo / planejando", o modelo no tooltip).
- beta-106: barra lateral em tabs, topo enxuto, tipo do projeto (Modos em Avançado), Copiar log.
  O "crashed" do preview era falta de dependências (vite), achado com o "Levar pro chat".
