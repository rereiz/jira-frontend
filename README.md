# jira-front

Personal Jira Cloud frontend: a fast search/filter UI over JQL, with an issue side panel.
FastAPI proxy (holds the API token, adds auth, avoids CORS) + React frontend.

## Setup

1. Create an API token at https://id.atlassian.com/manage/api-tokens
2. `cp .env.example .env` and fill in `JIRA_SITE`, `JIRA_EMAIL`, `JIRA_API_TOKEN`
3. `direnv allow` (or run everything through `nix develop`)
4. `cd frontend && npm install`

## Run

Development (two terminals):

```
cd backend && uvicorn app:app --reload --port 8000 --env-file ../.env
cd frontend && npm run dev          # http://localhost:5173, proxies /api to :8000
```

Production-ish (single process):

```
cd frontend && npm run build
cd backend && uvicorn app:app --port 8000 --env-file ../.env   # serves frontend/dist at http://localhost:8000
```

## Tests

```
cd backend && pytest
cd frontend && npm test
```

## Notes

- Descriptions and comments are rendered from Jira's own HTML (`renderedFields`), trusted as it
  comes from your own instance.
- Saved views live in the browser's localStorage; the current filter is also mirrored in the URL.
- Keyboard: `j`/`k` move, `Enter`/click open, `Esc` close, `o` open in Jira, `/` focus text search.
