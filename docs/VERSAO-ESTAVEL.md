# Versão estável (checkpoint)

**Última versão estável: APK #71** — branch `estavel-v71` (código do commit `dcf58e1`, o mesmo do build #71, mais esta nota), outubro de 2026. A `main` também está nesse ponto.

Testada no celular do dia a dia. Se um trabalho grande der errado, é para cá que se volta:

- **Código:** `git checkout estavel-v71` (o branch não deve receber mais commits; é só o ponto de volta).
- **App Android:** o artefato `harness-apk-71` do Actions expira em 8/10/2026; guarde o APK baixado. Se ele se perder, um build manual do Android no branch `estavel-v71` gera o mesmo app.
- **App de PC:** o último build do Electron é o Desktop #2. A correção da troca na atualização (mesma porta, reabrir sozinho, tema mantido) já está no código deste checkpoint, mas ainda não foi gerada nem testada (Desktop #3).

## O que a #71 tem

- Conversa por voz (Live Speech) com o visual novo: estados repouso / ouvindo / pensando / falando, cristal que pulsa com a voz da Emma, ondas que seguem a voz do usuário, composer rápido no lugar do microfone e menu de legendas.
- "Oi Emma" no celular (Vosk, serviço em primeiro plano) e no PC.
- Interromper a Emma pela voz (barge-in), reconhecimento online com reserva offline.
- Assistente por cima de qualquer app (gesto do Android), ver a tela, lembretes, Yeelight, ferramentas do Android e do PC.
- Tela de atalhos (Ctrl+/), abas Conversas / Memórias / Skills na barra lateral.
- Voz local no PC (Whisper e Pocket TTS, instalados sob demanda) e app de PC em Electron com atualização pelo botão.

## Depois desta versão

O próximo trabalho grande é o **painel de modos** (modos personalizados por projeto, modo História e modo Aprendizado).
