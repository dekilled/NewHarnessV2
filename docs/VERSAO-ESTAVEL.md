# Versão estável (checkpoint)

**Última versão estável: APK #71** — tag `v71-estavel` (commit `dcf58e1`), outubro de 2026.

Testada no celular do dia a dia. Se um trabalho grande der errado, é para cá que se volta:

- **Código:** `git checkout v71-estavel` (ou criar um branch a partir da tag).
- **App Android:** o APK #71 fica anexado ao release `v71-estavel` no GitHub (os artefatos do Actions expiram em 3 dias; o release não).
- **App de PC:** o último build do Electron é o Desktop #2. A correção da troca na atualização (mesma porta, reabrir sozinho, tema mantido) já está no código desta tag, mas ainda não foi gerada nem testada (Desktop #3).

## O que a #71 tem

- Conversa por voz (Live Speech) com o visual novo: estados repouso / ouvindo / pensando / falando, cristal que pulsa com a voz da Emma, ondas que seguem a voz do usuário, composer rápido no lugar do microfone e menu de legendas.
- "Oi Emma" no celular (Vosk, serviço em primeiro plano) e no PC.
- Interromper a Emma pela voz (barge-in), reconhecimento online com reserva offline.
- Assistente por cima de qualquer app (gesto do Android), ver a tela, lembretes, Yeelight, ferramentas do Android e do PC.
- Tela de atalhos (Ctrl+/), abas Conversas / Memórias / Skills na barra lateral.
- Voz local no PC (Whisper e Pocket TTS, instalados sob demanda) e app de PC em Electron com atualização pelo botão.

## Depois desta versão

O próximo trabalho grande é o **painel de modos** (modos personalizados por projeto, modo História e modo Aprendizado).
