# Harness para Android

App Android que roda o Harness inteiro **no próprio celular, sem root e sem PC**: um Ubuntu 24.04
ARM64 dentro do [PRoot](https://github.com/termux/proot), com o backend Python servindo a
interface em `http://127.0.0.1:8001`, exibida numa WebView.

## Como funciona

```
APK
├── lib/arm64-v8a/libproot.so …   PRoot + loader + libs (do Termux), executáveis por estarem na pasta de libs nativas
├── assets/rootfs.bin             Ubuntu 24.04 ARM64 (tar.gz): Python, venv com o backend, frontend compilado
└── app (Kotlin)
    ├── MainActivity              tela de status → WebView em 127.0.0.1:8001; menu ⋮: login, logs, reiniciar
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
gerados no aparelho). Dá para ver de novo no menu ⋮ → Login.

## Chave de assinatura (importante para atualizar)

O Android só instala uma versão nova por cima da antiga se as duas tiverem a **mesma assinatura**.
Sem configurar a chave, cada build do CI sai com uma chave diferente e atualizar exige desinstalar
(perdendo os dados). Para fixar a chave, crie uma vez (num PC):

```
keytool -genkeypair -keystore harness.jks -alias harness -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 harness.jks   # copie a saída
```

e cadastre em *Settings → Secrets and variables → Actions*: `HARNESS_KEYSTORE_BASE64` (a saída do
base64), `HARNESS_KEYSTORE_PASSWORD` e `HARNESS_KEY_ALIAS` (`harness`). Guarde o `harness.jks`:
perder a chave = não conseguir mais atualizar o app instalado.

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
- O Android pode encerrar o backend em segundo plano (economia de bateria/memória); a notificação
  só diminui a chance. Ao voltar para o app, use ⋮ → Reiniciar backend se precisar.
- O rootfs ainda não traz Node.js: comandos `node`/`npm` do perfil Build não funcionam no celular.
- Só ARM64 (praticamente todos os celulares desde 2017).

Licenças dos componentes empacotados: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
