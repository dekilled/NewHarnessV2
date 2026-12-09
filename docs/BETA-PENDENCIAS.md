# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Distinção mais fina entre os modos/tipos de projeto.** Hoje um tipo (Código, História,
  Estudo, Ideias) muda o foco e a persona; pensar em diferenças reais de comportamento entre eles.
- **Janelas de criação/configuração de projeto.** Os diálogos de novo projeto e de configurar
  projeto têm campos que fazem pouco sentido para o uso de hoje; repensar o que pedir e quando.
- **Preview do app (`npm run dev`) termina como "crashed" no celular**, no perfil Build. Falta o
  log: dá para usar o terminal do próprio LUMNA, ou o botão "Copiar log" nos processos (item 4 do
  pacote atual).
- **Topo do celular** ainda tem os atalhos antigos (Modos, Comandos, Ajustes): lá não há trilho
  lateral; decidir onde eles moram no celular.

## Pacote atual (antes do próximo APK)

1. Barra lateral em tabs: feito.
2. Topo enxuto (PC): feito.
3. Esconder os Modos da frente com a conversa fluida (o projeto só tem um tipo).
4. Botão "Copiar log" nos processos que falharem.
