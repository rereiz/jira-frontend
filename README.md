# jira-front

A personal, fast frontend for Jira Cloud: search and filter issues, work a sprint board, edit
tickets, and hand tickets to Claude Code in one gesture. A small FastAPI proxy holds the API token
and forwards requests to Jira (there is no CORS for token auth); the UI is React + Vite.

## Features

Search and filter with structured controls or raw JQL, including "is not" filters, saved views,
grouping, children nested under their parents, and drag-to-rank; an issue panel with quick edits,
metadata-driven field editing, comments, and time logging (Jira worklogs, which Tempo reads);
issue creation; bulk label and epic changes without spamming watchers, and moving tickets to
another project; a board view mirroring Jira boards where dragging a card transitions it, with
cards colored by label; a timeline of epics and their issues where dragging a bar sets its dates; a private
priority list of epics that leaves Jira untouched;
sprint burndown and velocity reports; and one-gesture hand-off of a ticket
to Claude Code, or a docked terminal running its Claude Code session in tmux. See [FEATURES.md](FEATURES.md) for the full list.

## Setup

1. Create an API token at https://id.atlassian.com/manage/api-tokens
2. `cp .env.example .env` and fill in `JIRA_SITE`, `JIRA_EMAIL`, `JIRA_API_TOKEN`
3. `direnv allow` (or run everything through `nix develop`) — the flake provides Python, Node and jq
4. `cd frontend && npm install`

## Run

Development (two terminals):

```
cd backend && uvicorn app:app --reload --port 8000 --env-file ../.env
cd frontend && npm run dev          # http://localhost:5173, proxies /api to :8000
```

Single process (serves the built frontend):

```
cd frontend && npm run build
cd backend && uvicorn app:app --port 8000 --env-file ../.env   # http://localhost:8000
```

## Run in a container (Podman or Docker)

One dev image with Node and a Python venv. The repo is bind-mounted, so both servers reload on edits.

```
podman build -t jira-front-dev .
podman run --rm -it --env-file .env -v ./:/app -p 8000:8000 -p 5173:5173 jira-front-dev
```

Open http://127.0.0.1:5173. The container has no tmux or claude, so the ▶ Claude terminal only
works when the backend runs on the host. The first start runs `npm install` if `frontend/node_modules` is
missing. Rebuild the image when `backend/requirements.txt` changes; rerun `npm install` when
`frontend/package.json` changes. Add `:Z` to the volume flag on SELinux hosts.

## Tests

```
cd backend && pytest
cd frontend && npm test
```

## How it works

- `backend/app.py`: `ANY /api/jira/{path}` forwards to Jira (`rest/api/3/…` and `rest/agile/1.0/…`
  only) with basic auth from `.env`, retrying once on 429/503; `GET /api/meta` bundles and caches
  projects, statuses, priorities, types, fields, labels and your filters for 10 minutes.
- `backend/claude_term.py`: finds a ticket's worktrees and Claude sessions, starts `claude` in a
  tmux session named after the key, and bridges it to the terminal dock (xterm.js) over a WebSocket.
  Requests must come from loopback with a matching Host and Origin.
- `frontend/src/jql.ts` turns the filter state into JQL (unit-tested); everything else talks to
  Jira through the proxy with TanStack Query.
- Writes go straight to Jira's REST API: transitions, assignee, labels, comments, worklogs, field
  edits, issue creation, and Agile rank / board endpoints. Nothing is stored server-side; personal
  settings (saved views, prompt template, card colors) live in the browser's localStorage.

## License

MIT, see `LICENSE`. This is an independent project and is not affiliated with or endorsed by
Atlassian. Jira and Atlassian are trademarks of Atlassian Pty Ltd.
