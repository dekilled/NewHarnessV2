#!/bin/sh
# Runs inside PRoot (Ubuntu rootfs). /root is the app's persistent home, bound from outside the
# rootfs, so the workspace and the database survive rootfs updates. Secrets (JWT_SECRET,
# SECRETS_KEY, ADMIN_EMAIL, ADMIN_PASSWORD) come from the Android app as environment variables.
set -e
mkdir -p /root/workspace /root/data
export HOME=/root
export PATH=/opt/harness/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export LANG=C.UTF-8
export WORKSPACE_ROOT=/root/workspace
export SQLITE_PATH=/root/data/harness.db
export FRONTEND_DIST=/opt/harness/frontend
export CORS_ORIGINS="http://127.0.0.1:${HARNESS_PORT:-8001}"
# PRoot only fakes root: there is no real user switch to isolate terminal commands.
export SANDBOX_DROP_PRIVILEGES=false
cd /opt/harness/backend
exec python -m uvicorn server:app --host 127.0.0.1 --port "${HARNESS_PORT:-8001}"
