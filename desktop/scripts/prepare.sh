#!/usr/bin/env bash
# Builds desktop/res/ for the PC app: a standalone CPython with the backend's packages (plus the
# optional "Oi Emma" ones), the backend, the React build and the build's identity (for updates).
#   desktop/scripts/prepare.sh linux|win     (on Windows: Git Bash, as in GitHub Actions)
# Needs the frontend already built (frontend/build).
set -euo pipefail
OS="${1:?linux ou win}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RES="$ROOT/desktop/res"
PY_TAG=20241016
PY_VER=3.11.10
case "$OS" in
  linux) PY_ASSET="cpython-$PY_VER+$PY_TAG-x86_64-unknown-linux-gnu-install_only.tar.gz"; PY_BIN="$RES/python/bin/python3" ;;
  win)   PY_ASSET="cpython-$PY_VER+$PY_TAG-x86_64-pc-windows-msvc-install_only.tar.gz"; PY_BIN="$RES/python/python.exe" ;;
  *) echo "uso: prepare.sh linux|win" >&2; exit 1 ;;
esac
[ -f "$ROOT/frontend/build/index.html" ] || { echo "Rode antes: (cd frontend && yarn build)" >&2; exit 1; }

rm -rf "$RES" && mkdir -p "$RES/meta"
echo "Python $PY_VER ($OS)"
curl -fsSL "https://github.com/astral-sh/python-build-standalone/releases/download/$PY_TAG/$PY_ASSET" | tar -xz -C "$RES"
"$PY_BIN" -m pip install --no-cache-dir --disable-pip-version-check -q -r "$ROOT/backend/requirements.txt" vosk sounddevice

echo "backend + frontend"
mkdir -p "$RES/backend"
( cd "$ROOT/backend" && tar --exclude=data --exclude=tests --exclude=__pycache__ --exclude=.env --exclude='*.pyc' -cf - . ) | tar -xf - -C "$RES/backend"
cp -r "$ROOT/frontend/build" "$RES/frontend"

# Who this build is (the backend's update check compares it with GitHub): "<run>-<sha>" and "owner/repo@branch".
echo "${GITHUB_RUN_NUMBER:-0}-$(git -C "$ROOT" rev-parse --short=7 HEAD 2>/dev/null || echo dev)" > "$RES/meta/BUILD"
echo "${GITHUB_REPOSITORY:-local/lumna}@${GITHUB_REF_NAME:-local}" > "$RES/meta/SOURCE"
echo "pronto: $(cat "$RES/meta/BUILD")"
