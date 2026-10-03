# LUMNA para Android

App Android que roda o Harness inteiro **no próprio celular, sem root e sem PC**: um Ubuntu 24.04
ARM64 dentro do [PRoot](https://github.com/termux/proot), com o backend Python servindo a
interface em `http://127.0.0.1:8001`, exibida numa WebView.

## Como funciona

```
APK
├── lib/arm64-v8a/libproot.so …   PRoot + loader + libs (do Termux), executáveis por estarem na pasta de libs nativas
├── assets/rootfs.bin             Ubuntu 24.04 ARM64 (tar.gz): Python, Node.js LTS, venv com o backend, frontend compilado
└── app (Kotlin)
    ├── MainActivity              tela de status → WebView em 127.0.0.1:8001 (tela cheia, sem barra nativa);
    │                             ações do menu ⋮ do Harness (login, logs, reiniciar) por um canal WebMessage
    ├── HarnessService            foreground service: instala o rootfs, sobe o PRoot, vigia o backend
    ├── RootfsExtractor           extrai o tar.gz com proteção contra path traversal/symlinks (testado)
    └── Credentials               gera JWT_SECRET, SECRETS_KEY e a senha do admin uma única vez
```

Dados do usuário (projetos, banco SQLite, caches) ficam em `files/runtime/home`, montado como
`/root` — **fora** do rootfs, então sobrevivem quando uma versão nova do app troca o rootfs.

## Pegando o APK

O workflow `.github/workflows/android.yml` roda a cada push em `android/`, `backend/` ou
`frontend/` (ou manualmente em *Actions → Android APK → Run workflow*). No fim da execução, o APK
fica em **Artifacts** (`harness-apk-N`, um .zip com o .apk dentro). Instale liberando
"fontes desconhecidas". Requisitos: Android 8+, processador ARM64, ~1,5 GB livres.

Na primeira abertura o app instala o Ubuntu (1–3 min) e mostra o **login** (e-mail e senha
gerados no aparelho). Dá para ver de novo no menu ⋮ do header do Harness → Ver login e senha.

## Chave de assinatura (importante para atualizar)

O Android só instala uma versão nova por cima da antiga se as duas tiverem a **mesma assinatura**;
sem isso, atualizar exige desinstalar (e perder os dados). Para fixar a chave, basta **um secret**,
criável pelo celular: *Settings → Secrets and variables → Actions → New repository secret*

- Nome: `HARNESS_SIGNING_SEED`
- Valor: uma frase-senha longa e aleatória (de preferência gerada por um gerenciador de senhas;
  mínimo 16 caracteres, recomendado 30+). **Guarde-a**: perder a frase = não conseguir mais
  atualizar o app instalado; quem tiver a frase consegue assinar atualizações para ele.

O CI deriva dela sempre a mesma chave RSA e o mesmo certificado (`scripts/signing-key.py`), e
mostra no log o SHA-256 do certificado usado. A primeira instalação com a chave nova ainda exige
desinstalar a versão anterior (assinada com a chave de debug); daí em diante, as atualizações
instalam por cima. Alternativa: um keystore próprio em `HARNESS_KEYSTORE_BASE64` +
`HARNESS_KEYSTORE_PASSWORD` + `HARNESS_KEY_ALIAS`.

## Build local

```
(cd frontend && yarn install && yarn build)
android/scripts/build-rootfs.sh      # precisa de docker buildx (+ QEMU em PCs x86)
android/scripts/fetch-proot.sh
cd android && ./gradlew assembleRelease
```

## Limitações conhecidas

- O terminal da sandbox roda como o próprio app (PRoot só simula root): sem o isolamento por
  usuário que existe num Linux de verdade; continuam os limites de CPU/memória/escrita.
- O Android pode encerrar o backend em segundo plano (economia de bateria/memória). Para evitar, ligue
  **Configurações → Conta → Manter a LUMNA ativa**: libera o app da economia de bateria, liga o
  backend junto com o celular e o religa se cair (até 3 vezes em 10 min). Na Samsung, deixe também a
  bateria do app em "Sem restrições". Se ainda assim cair, use ⋮ → Reiniciar backend.
- Só ARM64 (praticamente todos os celulares desde 2017).

Licenças dos componentes empacotados: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
