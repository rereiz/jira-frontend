"""Claude Code sessions per ticket, run in tmux on this machine and shown in the browser.

GET  /api/claude/{key}        what exists for the ticket: a running tmux session, worktrees whose
                              directory or branch names the key (with their latest Claude session)
                              and the repos a new session can start in
POST /api/claude/{key}/start  start tmux session <key> running claude (resume, or start with a prompt)
WS   /api/claude/{key}/term   attach to it: output as binary frames, input and resizes as JSON

These endpoints run programs, so they answer only to the local machine, to pages served by this
backend (Origin = Host, which also stops DNS rebinding), and only when tmux and claude are on PATH
(so not in the container, which has neither).
"""
import asyncio
import fcntl
import json
import os
import pty
import re
import shutil
import struct
import subprocess
import termios
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, WebSocket
from pydantic import BaseModel

KEY = re.compile(r"^[A-Z][A-Z0-9_]+-\d+$")
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}

router = APIRouter(prefix="/api/claude")


def repos_root() -> Path:
    return Path(os.environ.get("CLAUDE_REPOS_ROOT", "~/git")).expanduser()


def config_dir() -> Path:
    return Path(os.environ.get("CLAUDE_CONFIG_DIR", "~/.claude")).expanduser()


def available() -> bool:
    return bool(shutil.which("tmux") and shutil.which("claude"))


def names_key(key: str, name: str) -> bool:
    """True when `name` mentions the key as a whole token: qbd-133 and feat/QBD-133-x, not qbd-1330."""
    return re.search(rf"(?<![a-z0-9]){re.escape(key.lower())}(?![0-9])", name.lower()) is not None


def is_local(client: str | None, host: str | None, origin: str | None) -> bool:
    if client not in LOCAL_HOSTS or not host or urlsplit(f"//{host}").hostname not in LOCAL_HOSTS:
        return False
    return origin is None or origin in (f"http://{host}", f"https://{host}")


def repos(root: Path) -> list[Path]:
    """Main checkouts directly under root (a .git directory; linked worktrees have a .git file)."""
    return sorted(p for p in root.iterdir() if (p / ".git").is_dir()) if root.is_dir() else []


def worktrees(repo: Path) -> list[tuple[Path, str]]:
    """(path, branch) of every worktree of a repo, the main checkout included."""
    out = subprocess.run(["git", "-C", str(repo), "worktree", "list", "--porcelain"], capture_output=True, text=True).stdout
    found = []
    for block in out.strip().split("\n\n"):
        lines = dict(line.split(" ", 1) for line in block.splitlines() if " " in line)
        if "worktree" in lines:
            found.append((Path(lines["worktree"]), lines.get("branch", "").removeprefix("refs/heads/")))
    return found


def latest_session(path: Path, config: Path) -> dict | None:
    """Claude Code keeps a directory's sessions in projects/<path with non-alphanumerics as dashes>."""
    d = config / "projects" / re.sub(r"[^A-Za-z0-9]", "-", str(path))
    files = sorted(d.glob("*.jsonl"), key=lambda f: f.stat().st_mtime) if d.is_dir() else []
    return {"id": files[-1].stem, "updated": files[-1].stat().st_mtime} if files else None


def tmux_running(key: str) -> bool:
    return subprocess.run(["tmux", "has-session", "-t", f"={key}"], capture_output=True).returncode == 0


def find(key: str, root: Path, config: Path) -> dict:
    trees, seen = [], set()
    for repo in repos(root):
        for path, branch in worktrees(repo):
            if path in seen or not path.is_dir() or not (names_key(key, path.name) or names_key(key, branch)):
                continue
            seen.add(path)
            trees.append({"path": str(path), "repo": repo.name, "branch": branch, "session": latest_session(path, config)})
    trees.sort(key=lambda t: -(t["session"] or {}).get("updated", 0))
    return {"worktrees": trees, "repos": [r.name for r in repos(root)]}


def guard(key: str, client: str | None, host: str | None, origin: str | None):
    if not is_local(client, host, origin):
        raise HTTPException(403, "only from this machine")
    if not KEY.match(key):
        raise HTTPException(400, "not an issue key")
    if not available():
        raise HTTPException(501, "tmux and claude must be on PATH where the backend runs")


@router.get("/{key}")
async def lookup(key: str, request: Request):
    if not available():
        return {"available": False}
    guard(key, request.client and request.client.host, request.headers.get("host"), request.headers.get("origin"))
    found = await asyncio.to_thread(find, key, repos_root(), config_dir())
    return {"available": True, "running": await asyncio.to_thread(tmux_running, key), **found}


class Start(BaseModel):
    path: str | None = None  # an existing worktree of this ticket: resume its latest session
    repo: str | None = None  # or a repo under the root: start a new session there with the prompt
    prompt: str = ""


@router.post("/{key}/start")
async def start(key: str, body: Start, request: Request):
    guard(key, request.client and request.client.host, request.headers.get("host"), request.headers.get("origin"))
    if await asyncio.to_thread(tmux_running, key):
        return {"started": False}
    found = await asyncio.to_thread(find, key, repos_root(), config_dir())
    if body.path:
        tree = next((t for t in found["worktrees"] if t["path"] == body.path), None)
        if not tree:
            raise HTTPException(400, "not a worktree of this ticket")
        cwd, cmd = tree["path"], ["claude", "--resume", tree["session"]["id"]] if tree["session"] else ["claude"]
    elif body.repo in found["repos"]:
        cwd, cmd = str(repos_root() / body.repo), ["claude", *([body.prompt] if body.prompt.strip() else [])]
    else:
        raise HTTPException(400, "choose a worktree or a repo")
    # Several arguments after the options: tmux runs the command directly, no shell parses the prompt.
    r = await asyncio.to_thread(subprocess.run, ["tmux", "new-session", "-d", "-s", key, "-c", cwd, "-x", "200", "-y", "50", *cmd], capture_output=True, text=True)
    if r.returncode:
        raise HTTPException(500, r.stderr.strip() or "tmux failed")
    return {"started": True}


@router.websocket("/{key}/term")
async def term(key: str, ws: WebSocket):
    try:
        guard(key, ws.client and ws.client.host, ws.headers.get("host"), ws.headers.get("origin") or "missing")
    except HTTPException:
        await ws.close(code=1008)
        return
    await ws.accept()
    master, slave = pty.openpty()
    # The pty must be the client's controlling terminal, or a resize sends it no SIGWINCH and tmux keeps
    # the old size. preexec_fn runs after setsid, with the pty already on fd 0.
    proc = subprocess.Popen(["tmux", "attach-session", "-t", f"={key}"], stdin=slave, stdout=slave, stderr=slave,
                            start_new_session=True, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0),
                            env={**os.environ, "TERM": "xterm-256color"})
    os.close(slave)
    loop = asyncio.get_running_loop()
    output: asyncio.Queue[bytes] = asyncio.Queue()

    def readable():
        try:
            output.put_nowait(os.read(master, 65536))
        except OSError:  # the attach process ended (session closed or detached)
            loop.remove_reader(master)
            output.put_nowait(b"")

    loop.add_reader(master, readable)

    async def pump_out():
        while chunk := await output.get():
            await ws.send_bytes(chunk)
        await ws.close()

    async def pump_in():
        while True:
            msg = json.loads(await ws.receive_text())
            if msg.get("t") == "in":
                os.write(master, msg["d"].encode())
            elif msg.get("t") == "resize":
                fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", int(msg["rows"]), int(msg["cols"]), 0, 0))

    tasks = [asyncio.create_task(pump_out()), asyncio.create_task(pump_in())]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for t in tasks:
            t.cancel()
        loop.remove_reader(master)
        proc.terminate()  # detaches; the tmux session keeps running
        await asyncio.to_thread(proc.wait)
        os.close(master)
