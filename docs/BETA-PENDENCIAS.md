# Beta: o que ficou para depois

Ideias e problemas anotados durante o upgrade da Beta (branch `beta`), para não se perderem.
O ritmo combinado: juntar 3 ou 4 mudanças antes de fechar um APK, a não ser que o usuário peça antes.

## Para trabalhar depois

- **Guia da história com campos demais?** O usuário achou muitos campos; ver no uso se vale enxugar
  (ex.: juntar Permitido/Proibido em "Limites", esconder os menos usados).

## Pacote atual (antes do próximo APK)

1. Chat livre no perfil privado: aviso de PERFIL PRIVADO antes da personalidade, regras do sistema
   restritas a arquivos/comandos/dados/chaves, e o resumo de conversa longa nunca guarda uma recusa
   (um já salvo é descartado e refeito).
2. Chave de API limpa ao salvar (espaço, quebra de linha, caractere invisível) e recusa do provider
   explicada: 401/403 = chave recusada; 402 = chave aceita, mas a conta pede pagamento (no Venice,
   saldo de API ou limite de gasto da chave).
3. Autonomia da Emma na conversa fluida: analisa e traz à tona um buraco por vez, no máximo 2
   perguntas, e oferece fazer quando há material (bloco OFFER, guardado na mensagem, com botão
   "Fazer"); "vai", "vai fundo", "Emma, pode" constroem a oferta (intent.is_yes); Autor guia sem o
   ciclo resumo-e-espera; Emma livre aceita a própria oferta sozinha.

## Pacotes já fechados

- beta-108: Modo História (guia da história e rédea), janelas de projeto simplificadas, topo do
  celular enxuto (menu ⋮), Aprendizado com a Emma de sempre focada em ensinar, Ideias salvando em
  `ideias/` quando pedido.
- beta-107: Preview "Instalar e rodar" (e a Emma propõe o install antes do RUN), perfil Full no
  Preview e nas dependências, conversa fluida no chat do Workspace, bolhas discretas (a ação só
  como "construindo / planejando", o modelo no tooltip).
- beta-106: barra lateral em tabs, topo enxuto, tipo do projeto (Modos em Avançado), Copiar log.
  O "crashed" do preview era falta de dependências (vite), achado com o "Levar pro chat".
