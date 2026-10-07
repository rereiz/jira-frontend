#!/bin/bash
# Runs jira-front on the host (not in the container) so ▶ Claude can reach tmux, claude and your repos.
# Builds the frontend, then serves it and the API on http://127.0.0.1:8000 (loopback only).
set -e
cd "$(dirname "$0")"
exec nix develop . -c sh -c '
  cd frontend
  [ -d node_modules ] || npm install --no-audit --no-fund
  npm run build
  cd ../backend
  exec uvicorn app:app --host 127.0.0.1 --port 8000 --env-file ../.env
'
