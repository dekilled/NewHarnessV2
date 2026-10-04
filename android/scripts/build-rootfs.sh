#!/usr/bin/env bash
# Builds the ARM64 Ubuntu rootfs (android/rootfs/Dockerfile) and writes it into the APK assets:
#   app/src/main/assets/rootfs.bin   (docker export of the image)
#   app/src/main/assets/rootfs.version  (content hash; the app re-installs the rootfs when it changes)
# Requires docker with buildx; on x86 machines QEMU emulation (docker/setup-qemu-action in CI).
# The frontend must be built first (frontend/build).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ASSETS="$ROOT/android/app/src/main/assets"
IMAGE="harness-rootfs:arm64"

[ -f "$ROOT/frontend/build/index.html" ] || { echo "Rode antes: (cd frontend && yarn install && yarn build)" >&2; exit 1; }

BUILD_ID="${GITHUB_RUN_NUMBER:-local}-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo dev)"
# Where this build comes from: the app's "Atualizar" looks for newer builds there.
SOURCE="${GITHUB_REPOSITORY:-}@${GITHUB_REF_NAME:-}"
docker buildx build --platform linux/arm64 --load --build-arg HARNESS_BUILD="$BUILD_ID" --build-arg HARNESS_SOURCE="$SOURCE" -t "$IMAGE" -f "$ROOT/android/rootfs/Dockerfile" "$ROOT"
cid="$(docker create --platform linux/arm64 "$IMAGE")"
trap 'docker rm -f "$cid" >/dev/null' EXIT

mkdir -p "$ASSETS"
docker export "$cid" | gzip -6 > "$ASSETS/rootfs.bin"
sha256sum "$ASSETS/rootfs.bin" | cut -c1-16 > "$ASSETS/rootfs.version"
echo "rootfs: $(du -h "$ASSETS/rootfs.bin" | cut -f1), versão $(cat "$ASSETS/rootfs.version")"
