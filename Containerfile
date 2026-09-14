# Dev container: bind-mount the repo at /app; both servers reload on file changes.
#   podman build -t jira-front-dev .
#   podman run --rm -it --env-file .env -v ./:/app -p 8000:8000 -p 5173:5173 jira-front-dev
FROM docker.io/library/node:24-trixie-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv \
 && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /venv && /venv/bin/pip install --no-cache-dir -r /tmp/requirements.txt
ENV PATH="/venv/bin:$PATH"

WORKDIR /app
EXPOSE 8000 5173
CMD ["sh", "/app/dev.sh"]
