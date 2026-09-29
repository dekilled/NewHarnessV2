#!/usr/bin/env bash
# Sobe backend (FastAPI/uvicorn) e frontend (React) juntos. Ctrl+C encerra os dois.
#
#   ./start.sh              backend + frontend
#   ./start.sh backend      só o backend
#   ./start.sh frontend     só o frontend
#
# Na primeira execução: cria backend/.env (com segredos aleatórios e uma senha de admin),
# o venv do Python e instala as dependências (precisa de internet só nessa vez).
# Portas: BACKEND_PORT (8001), FRONTEND_PORT (3000). HOST do backend: BACKEND_HOST (127.0.0.1).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"
BACKEND_PORT="${BACKEND_PORT:-8001}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"
BACKEND_HOST="${BACKEND_HOST:-127.0.0.1}"
MODE="${1:-all}"

say() { printf '\033[1;35m[harness]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[harness]\033[0m %s\n' "$*" >&2; exit 1; }

case "$MODE" in all|backend|frontend) ;; *) die "Uso: ./start.sh [all|backend|frontend]" ;; esac

setup_backend() {
  command -v python3 >/dev/null || die "python3 não encontrado. Instale Python 3.11+."
  if [ ! -f "$BACKEND/.env" ]; then
    local password
    password="$(python3 -c 'import secrets; print(secrets.token_urlsafe(12))')"
    cat > "$BACKEND/.env" <<EOF
JWT_SECRET=$(python3 -c 'import secrets; print(secrets.token_hex(32))')
SECRETS_KEY=$(python3 -c 'import secrets; print(secrets.token_hex(32))')
ADMIN_EMAIL=admin@harness.app
ADMIN_PASSWORD=$password
WORKSPACE_ROOT=$ROOT/workspace_root
CORS_ORIGINS=http://localhost:$FRONTEND_PORT,http://127.0.0.1:$FRONTEND_PORT
EOF
    chmod 600 "$BACKEND/.env"
    say "Criei backend/.env. Login: admin@harness.app / $password (guarde; dá pra trocar no .env)"
  fi
  if [ ! -x "$BACKEND/.venv/bin/uvicorn" ]; then
    say "Preparando o ambiente Python (primeira vez)..."
    python3 -m venv "$BACKEND/.venv" || die "Falha ao criar o venv (no Ubuntu/Debian: apt install python3-venv)."
    "$BACKEND/.venv/bin/pip" install --upgrade pip >/dev/null
    "$BACKEND/.venv/bin/pip" install -r "$BACKEND/requirements.txt" || die "Falha ao instalar as dependências do backend."
  fi
}

setup_frontend() {
  command -v node >/dev/null || die "node não encontrado. Instale Node.js 18+."
  if ! command -v yarn >/dev/null; then
    command -v corepack >/dev/null && corepack enable 2>/dev/null || true
    command -v yarn >/dev/null || die "yarn não encontrado. Rode: corepack enable  (ou npm install -g yarn)"
  fi
  if [ ! -d "$FRONTEND/node_modules" ]; then
    say "Instalando dependências do frontend (primeira vez)..."
    (cd "$FRONTEND" && yarn install) || die "Falha no yarn install."
  fi
}

# setsid põe cada serviço no próprio grupo de processos, para o Ctrl+C derrubar também os filhos (webpack etc.).
SETSID="$(command -v setsid || true)"

PIDS=()
cleanup() {
  trap - INT TERM EXIT
  [ ${#PIDS[@]} -gt 0 ] || return 0
  say "Encerrando..."
  for pid in "${PIDS[@]}"; do kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

start_backend() {
  say "Backend em http://$BACKEND_HOST:$BACKEND_PORT"
  (cd "$BACKEND" && exec $SETSID .venv/bin/uvicorn server:app --host "$BACKEND_HOST" --port "$BACKEND_PORT") &
  PIDS+=($!)
}

start_frontend() {
  say "Frontend em http://localhost:$FRONTEND_PORT"
  # Variável de ambiente tem prioridade sobre frontend/.env (que pode apontar para o preview da nuvem).
  (cd "$FRONTEND" && REACT_APP_BACKEND_URL="${REACT_APP_BACKEND_URL:-http://localhost:$BACKEND_PORT}" \
    PORT="$FRONTEND_PORT" BROWSER=none exec $SETSID yarn start) &
  PIDS+=($!)
}

[ "$MODE" = frontend ] || setup_backend
[ "$MODE" = backend ] || setup_frontend
[ "$MODE" = frontend ] || start_backend
[ "$MODE" = backend ] || start_frontend

# Se qualquer um cair, derruba o outro.
wait -n
say "Um dos serviços parou."
