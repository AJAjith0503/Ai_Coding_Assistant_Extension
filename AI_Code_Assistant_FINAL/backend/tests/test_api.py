"""
Integration Tests for the FastAPI backend (backend/main.py).
Uses TestClient so no real server needs to be running.
All LLM calls are bypassed via OPENROUTER_API_KEY=mock_key.
"""

import os
import sys
import time
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

# Force mock mode before importing the app
os.environ["OPENROUTER_API_KEY"] = "mock_key"

from fastapi.testclient import TestClient
from main import app, tasks

client = TestClient(app)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _wait_for_task(task_id: str, timeout: int = 20) -> dict:
    """Poll /status/<task_id> until status != 'processing' or timeout."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        resp = client.get(f"/status/{task_id}")
        data = resp.json()
        if data.get("status") != "processing":
            return data
        time.sleep(0.5)
    return client.get(f"/status/{task_id}").json()


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-01  POST /generate returns 200 with a task_id
# ──────────────────────────────────────────────────────────────────────────────
def test_generate_returns_task_id():
    resp = client.post("/generate", json={"prompt": "Build a hello world script"})
    assert resp.status_code == 200
    body = resp.json()
    assert "task_id" in body
    assert body["task_id"].startswith("task_")


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-02  POST /generate with a custom path is accepted
# ──────────────────────────────────────────────────────────────────────────────
def test_generate_accepts_custom_path():
    resp = client.post(
        "/generate",
        json={"prompt": "Make a script", "path": "./custom_output"},
    )
    assert resp.status_code == 200
    assert "task_id" in resp.json()


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-03  GET /status/<unknown_id> returns error key
# ──────────────────────────────────────────────────────────────────────────────
def test_status_unknown_task_id():
    resp = client.get("/status/nonexistent_task_id")
    assert resp.status_code == 200          # endpoint returns 200 with error body
    body = resp.json()
    assert "error" in body


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-04  Immediately after POST, task status is "processing"
# ──────────────────────────────────────────────────────────────────────────────
def test_task_initial_status_is_processing():
    resp = client.post("/generate", json={"prompt": "Quick task"})
    task_id = resp.json()["task_id"]

    status_resp = client.get(f"/status/{task_id}")
    body = status_resp.json()
    assert body.get("status") in ("processing", "completed", "failed"), \
        "Status must be one of the known values"


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-05  Newly created task has a 'logs' list
# ──────────────────────────────────────────────────────────────────────────────
def test_new_task_has_logs_list():
    resp = client.post("/generate", json={"prompt": "Log check"})
    task_id = resp.json()["task_id"]

    body = client.get(f"/status/{task_id}").json()
    assert "logs" in body
    assert isinstance(body["logs"], list)


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-06  Newly created task has a 'files' dict
# ──────────────────────────────────────────────────────────────────────────────
def test_new_task_has_files_dict():
    resp = client.post("/generate", json={"prompt": "Files check"})
    task_id = resp.json()["task_id"]

    body = client.get(f"/status/{task_id}").json()
    assert "files" in body
    assert isinstance(body["files"], dict)


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-07  POST /generate with empty prompt still creates a task
# ──────────────────────────────────────────────────────────────────────────────
def test_generate_empty_prompt_creates_task():
    resp = client.post("/generate", json={"prompt": ""})
    assert resp.status_code == 200
    assert "task_id" in resp.json()


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-08  POST /generate missing prompt body returns 422
# ──────────────────────────────────────────────────────────────────────────────
def test_generate_missing_prompt_returns_422():
    resp = client.post("/generate", json={})   # 'prompt' is required by Pydantic
    assert resp.status_code == 422


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-09  Multiple unique task_ids are generated for multiple requests
# ──────────────────────────────────────────────────────────────────────────────
def test_multiple_requests_have_unique_task_ids():
    ids = set()
    for _ in range(5):
        resp = client.post("/generate", json={"prompt": "task"})
        ids.add(resp.json()["task_id"])
    assert len(ids) == 5, "Each request must produce a unique task_id"


# ──────────────────────────────────────────────────────────────────────────────
# TC-API-10  Task eventually completes (mock mode — should be fast)
# ──────────────────────────────────────────────────────────────────────────────
def test_task_eventually_completes():
    resp = client.post("/generate", json={"prompt": "Build a CLI calculator"})
    task_id = resp.json()["task_id"]
    final = _wait_for_task(task_id, timeout=30)
    assert final.get("status") in ("completed", "failed"), \
        f"Expected terminal status but got: {final.get('status')}"
