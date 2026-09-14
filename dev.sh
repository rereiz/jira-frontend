#!/bin/sh
# Runs both dev servers in the container; the repo is bind-mounted at /app.
set -e
cd /app/frontend
[ -d node_modules ] || npm install --no-audit --no-fund
cd /app/backend
uvicorn app:app --host 0.0.0.0 --port 8000 --reload &
cd /app/frontend
npm run dev -- --host 0.0.0.0 &
trap 'kill 0' INT TERM
wait
