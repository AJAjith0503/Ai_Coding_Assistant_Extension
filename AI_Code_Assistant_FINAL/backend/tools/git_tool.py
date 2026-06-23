"""
Git integration tool for the Autonomous AI Software Engineer.
Provides commit, branch, status, and diff operations.
"""

import subprocess
import os
import logging
from typing import Optional

logger = logging.getLogger(__name__)


def _git(args: list[str], cwd: str, check: bool = False) -> tuple[str, str, int]:
    try:
        result = subprocess.run(
            ["git"] + args,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=30,
        )
        return result.stdout.strip(), result.stderr.strip(), result.returncode
    except FileNotFoundError:
        return "", "git not found on PATH", 1
    except subprocess.TimeoutExpired:
        return "", "git command timed out", 1


def init_repo(path: str) -> str:
    if os.path.exists(os.path.join(path, ".git")):
        return "Repository already initialized."
    stdout, stderr, code = _git(["init"], cwd=path)
    if code != 0:
        return f"git init failed: {stderr}"
    _git(["config", "user.email", "agent@ai-code-assistant.local"], cwd=path)
    _git(["config", "user.name", "AI Code Assistant"], cwd=path)
    return f"Initialized git repository at {path}"


def commit_all(path: str, message: str) -> str:
    """Stage all files and create a commit."""
    if not os.path.exists(os.path.join(path, ".git")):
        init_result = init_repo(path)
        logger.info(init_result)

    _git(["add", "-A"], cwd=path)
    stdout, stderr, code = _git(["commit", "-m", message], cwd=path)
    if code != 0:
        if "nothing to commit" in stdout + stderr:
            return "Nothing to commit — working tree clean."
        return f"git commit failed: {stderr}"
    return f"Committed: {stdout}"


def create_branch(path: str, branch_name: str) -> str:
    stdout, stderr, code = _git(["checkout", "-b", branch_name], cwd=path)
    if code != 0:
        return f"git checkout -b failed: {stderr}"
    return f"Created and switched to branch '{branch_name}'"


def get_status(path: str) -> str:
    stdout, stderr, code = _git(["status", "--short"], cwd=path)
    if code != 0:
        return f"git status failed: {stderr}"
    return stdout or "Clean working tree."


def get_diff(path: str) -> str:
    stdout, _, _ = _git(["diff", "--stat"], cwd=path)
    return stdout or "No changes."


def get_log(path: str, n: int = 5) -> str:
    stdout, _, _ = _git(["log", f"-{n}", "--oneline"], cwd=path)
    return stdout or "No commits yet."


def write_and_commit(path: str, files: dict, message: Optional[str] = None) -> str:
    """Write files to disk and auto-commit them."""
    os.makedirs(path, exist_ok=True)

    for filename, content in files.items():
        filepath = os.path.join(path, filename)
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, "w", encoding="utf-8") as f:
            f.write(content)

    commit_msg = message or f"feat: add {', '.join(files.keys())}"
    return commit_all(path, commit_msg)
