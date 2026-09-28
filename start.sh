#!/bin/bash
podman run --rm -it --env-file .env -v ./:/app -p 8000:8000 -p 5173:5173 jira-front-dev
