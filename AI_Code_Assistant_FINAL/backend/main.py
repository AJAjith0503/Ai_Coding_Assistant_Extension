"""
Helix — FastAPI backend for the multi-agent autonomous coding engine.

Endpoints:
    POST /generate      — Submit a task; returns a task_id
    GET  /status/{id}   — Poll task status, logs, and generated files
    GET  /stream/{id}   — Server-Sent Events real-time log stream
    GET  /health        — Simple health check
"""

from fastapi import FastAPI, BackgroundTasks, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Optional
import os
import asyncio
import json
import logging
from dotenv import load_dotenv

load_dotenv()

from graph.workflow import app_graph

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Helix API",
    description="Helix — Multi-agent LangGraph backend for autonomous code generation.",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class GenerationRequest(BaseModel):
    prompt: str
    path: Optional[str] = None


# In-memory task store + SSE subscriber queues
tasks: dict = {}
_sse_queues: dict = {}     # task_id -> list of asyncio.Queue


@app.get("/health")
async def health():
    return {"status": "ok", "version": "2.0.0"}


@app.post("/generate")
async def generate_project(request: GenerationRequest, background_tasks: BackgroundTasks):
    task_id = "task_" + os.urandom(4).hex()
    tasks[task_id] = {
        "status": "processing",
        "logs": [],
        "files": {},
        "current_agent": "discovery",
    }
    _sse_queues[task_id] = []
    background_tasks.add_task(run_graph_task, task_id, request.prompt, request.path)
    logger.info("Task %s created for prompt: %r", task_id, request.prompt[:80])
    return {"task_id": task_id}


def _broadcast_sse(task_id: str, event: dict):
    """Push a message to all active SSE subscribers for this task."""
    for q in _sse_queues.get(task_id, []):
        try:
            q.put_nowait(event)
        except asyncio.QueueFull:
            pass


async def run_graph_task(task_id: str, prompt: str, project_path: Optional[str] = None):
    initial_state = {
        "task": prompt,
        "project_path": project_path or "./output",
        "plan": [],
        "tech_stack": "",
        "file_structure": {},
        "code_files": {},
        "tests": {},
        "errors": [],
        "execution_output": "",
        "test_results": "",
        "review_comments": [],
        "current_step": 0,
        "iteration": 0,
        "next_agent": "",
        "logs": ["SYSTEM: Initializing multi-agent workflow…"],
        "rag_context": "",
    }

    try:
        async for event in app_graph.astream(initial_state):
            for key, value in event.items():
                if isinstance(value, dict):
                    if "logs" in value:
                        new_logs = value["logs"]
                        tasks[task_id]["logs"].extend(new_logs)
                        _broadcast_sse(task_id, {"type": "log", "agent": key, "lines": new_logs})
                    if "code_files" in value:
                        tasks[task_id]["files"].update(value["code_files"])
                        _broadcast_sse(task_id, {"type": "files", "keys": list(value["code_files"].keys())})
                tasks[task_id]["current_agent"] = key
            await asyncio.sleep(0.05)

        tasks[task_id]["status"] = "completed"
        tasks[task_id]["current_agent"] = None
        _broadcast_sse(task_id, {"type": "done", "status": "completed"})
        logger.info("Task %s completed.", task_id)
    except Exception as e:
        logger.exception("Task %s failed: %s", task_id, e)
        tasks[task_id]["status"] = "failed"
        tasks[task_id]["logs"].append(f"SYSTEM ERROR: {e}")
        _broadcast_sse(task_id, {"type": "done", "status": "failed", "error": str(e)})


@app.get("/status/{task_id}")
async def get_status(task_id: str):
    task = tasks.get(task_id)
    if task is None:
        return {"error": "Task not found"}
    return task


@app.get("/stream/{task_id}")
async def stream_events(task_id: str):
    """
    NEW: Server-Sent Events endpoint for real-time log streaming.
    Connect with: EventSource('/stream/<task_id>')
    """
    if task_id not in tasks:
        raise HTTPException(status_code=404, detail="Task not found")

    queue: asyncio.Queue = asyncio.Queue(maxsize=200)
    _sse_queues.setdefault(task_id, []).append(queue)

    # Send buffered logs immediately so the client catches up
    buffered = tasks[task_id].get("logs", [])
    if buffered:
        initial = json.dumps({"type": "log", "agent": "replay", "lines": buffered})
    else:
        initial = None

    async def event_generator():
        if initial:
            yield f"data: {initial}\n\n"

        try:
            while True:
                # Check if task is done and queue is drained
                if tasks[task_id]["status"] != "processing" and queue.empty():
                    final = json.dumps({"type": "done", "status": tasks[task_id]["status"]})
                    yield f"data: {final}\n\n"
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=1.0)
                    yield f"data: {json.dumps(msg)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            _sse_queues.get(task_id, []).remove(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, log_level="info")
