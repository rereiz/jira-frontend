import os
import re
import subprocess

import claude_term as ct


def test_names_key_as_whole_token():
    assert ct.names_key("QBD-133", "qbd-133-import-aws")
    assert ct.names_key("QBD-133", "feat/QBD-133")
    assert not ct.names_key("QBD-133", "qbd-1330-other")
    assert not ct.names_key("QBD-133", "xqbd-133")
    assert not ct.names_key("QD-133", "qbd-133")


def test_is_local_requires_loopback_client_host_and_same_origin():
    assert ct.is_local("127.0.0.1", "127.0.0.1:8000", None)
    assert ct.is_local("127.0.0.1", "localhost:5173", "http://localhost:5173")
    assert not ct.is_local("192.168.1.5", "127.0.0.1:8000", None)
    assert not ct.is_local("127.0.0.1", "evil.example:8000", None)  # DNS rebinding
    assert not ct.is_local("127.0.0.1", "127.0.0.1:8000", "https://evil.example")
    assert not ct.is_local("127.0.0.1", "127.0.0.1:8000", "missing")


def git(*args, cwd):
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True,
                   env={**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"})


def test_find_matches_worktrees_by_dir_or_branch_and_their_latest_session(tmp_path):
    root, config = tmp_path / "git", tmp_path / "cfg"
    repo = root / "infra"
    repo.mkdir(parents=True)
    git("init", "-q", "-b", "main", cwd=repo)
    git("commit", "-q", "--allow-empty", "-m", "x", cwd=repo)
    git("worktree", "add", "-q", "-b", "worktree-qbd-133-import", str(repo / ".claude/worktrees/qbd-133-import"), cwd=repo)
    git("worktree", "add", "-q", "-b", "feat/QBD-133-other", str(root / "elsewhere"), cwd=repo)
    git("worktree", "add", "-q", "-b", "feat/QBD-1330", str(root / "not-this-one"), cwd=repo)
    sessions = config / "projects" / re.sub(r"[^A-Za-z0-9]", "-", str(repo / ".claude/worktrees/qbd-133-import"))
    sessions.mkdir(parents=True)
    (sessions / "old.jsonl").write_text("{}")
    os.utime(sessions / "old.jsonl", (1, 1))
    (sessions / "new.jsonl").write_text("{}")

    found = ct.find("QBD-133", root, config)
    assert found["repos"] == ["infra"]
    assert [os.path.basename(t["path"]) for t in found["worktrees"]] == ["qbd-133-import", "elsewhere"]
    assert found["worktrees"][0]["session"]["id"] == "new"
    assert found["worktrees"][1]["session"] is None
