"""
Helix — LangGraph agentic workflow for autonomous code generation.

Architecture:
  discovery → manager → [planner | structure | rag | coder | tester | reviewer | FINISH]
                  ↑______________________________________________|

Each non-manager node returns control to the manager which decides the next step.

Fixes applied:
  - rag_node: real retrieval via rag_tool (FAISS or keyword fallback)
  - structure_node: returns safe default file_structure on LLM failure (no infinite loop)
  - coder_node: injects rag_context into prompt
  - manager mock: iteration cap added to prevent runaway loops
  - All nodes: comprehensive error handling and logging
"""

from typing import List, Dict
from langgraph.graph import StateGraph, END
from state import ProjectState
from agents.prompts import (
    PLANNER_PROMPT, CODER_PROMPT, REVIEWER_PROMPT,
    ARCHITECT_PROMPT, MANAGER_PROMPT,
)
from tools.shell_tool import run_python_code
from tools.file_tools import scan_project_directory
from tools.rag_tool import load_vector_store, retrieve
from langchain_openai import ChatOpenAI
import os
import json
import re
import time
import logging

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# RAG initialisation (at import time, non-blocking)
# ---------------------------------------------------------------------------

_rag_loaded = False

def _ensure_rag():
    global _rag_loaded
    if not _rag_loaded:
        _rag_loaded = load_vector_store()


# ---------------------------------------------------------------------------
# Model / LLM helpers
# ---------------------------------------------------------------------------

FALLBACK_MODELS = [
    "meta-llama/llama-3.1-8b-instruct:free",
    "openrouter/free",
]


def get_llm(model_name: str = None) -> ChatOpenAI | None:
    api_key = os.getenv("OPENROUTER_API_KEY")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        return None
    model = model_name or os.getenv("OPENROUTER_MODEL", FALLBACK_MODELS[0])
    return ChatOpenAI(
        model=model,
        openai_api_base="https://openrouter.ai/api/v1",
        openai_api_key=api_key,
        max_retries=0,
    )


def invoke_with_retry(prompt: str, max_retries: int = 3, base_wait: int = 20) -> str:
    """Invoke LLM with exponential back-off and model fallback on 429 errors."""
    api_key = os.getenv("OPENROUTER_API_KEY")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        return None

    last_error = None
    for model in FALLBACK_MODELS:
        llm = get_llm(model)
        if llm is None:
            continue
        for attempt in range(max_retries):
            try:
                response = llm.invoke(prompt)
                return response.content
            except Exception as e:
                err_str = str(e)
                if "429" in err_str or "rate" in err_str.lower():
                    wait = base_wait * (2 ** attempt)
                    logger.warning(
                        "%s rate-limited (attempt %d). Waiting %ds…",
                        model, attempt + 1, wait,
                    )
                    time.sleep(wait)
                    last_error = e
                else:
                    logger.warning("%s failed: %s. Trying next model…", model, e)
                    last_error = e
                    break
        continue

    raise RuntimeError(f"All models exhausted. Last error: {last_error}")


def _strip_json_fences(text: str) -> str:
    """Remove markdown code-fence wrappers that LLMs sometimes emit."""
    text = text.strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    return text.strip()


# ---------------------------------------------------------------------------
# Graph nodes
# ---------------------------------------------------------------------------

def discovery_node(state: ProjectState):
    path = state.get("project_path", "./output")
    logs = [f"Discovery: Scanning directory '{path}'…"]

    files_data, file_structure = scan_project_directory(path)

    if files_data:
        logs.append(f"Discovery: Found {len(files_data)} existing file(s).")
    else:
        logs.append("Discovery: No existing files found — starting fresh.")

    # Initialise RAG in the background
    _ensure_rag()

    return {
        "code_files": files_data,
        "file_structure": file_structure,
        "logs": logs,
        "rag_context": "",
    }


def manager_node(state: ProjectState):
    api_key = os.getenv("OPENROUTER_API_KEY", "")

    # ------------------------------------------------------------------
    # Safety valve: cap iterations to prevent infinite loops
    # ------------------------------------------------------------------
    iteration = state.get("iteration", 0) + 1
    if iteration > 20:
        logger.warning("Manager: iteration cap reached (%d) — forcing FINISH.", iteration)
        return {
            "next_agent": "FINISH",
            "iteration": iteration,
            "logs": [f"Manager: Safety cap reached at iteration {iteration} — finishing."],
        }

    # ------------------------------------------------------------------
    # Mock / offline mode — deterministic rule-based routing
    # ------------------------------------------------------------------
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        logs_joined = " ".join(state.get("logs", []))

        if "Discovery:" not in logs_joined:
            return {"next_agent": "discovery", "iteration": iteration,
                    "logs": ["Manager: Starting with Discovery."]}
        if not state.get("plan"):
            return {"next_agent": "planner", "iteration": iteration,
                    "logs": ["Manager (Mock): No plan → calling Planner."]}
        if not state.get("file_structure"):
            return {"next_agent": "structure", "iteration": iteration,
                    "logs": ["Manager (Mock): No blueprint → calling Architect."]}
        if not state.get("rag_context"):
            return {"next_agent": "rag", "iteration": iteration,
                    "logs": ["Manager (Mock): Retrieving best practices via RAG."]}
        if not state.get("code_files"):
            return {"next_agent": "coder", "iteration": iteration,
                    "logs": ["Manager (Mock): No code → calling Coder."]}
        if not state.get("execution_output"):
            return {"next_agent": "tester", "iteration": iteration,
                    "logs": ["Manager (Mock): Code exists → running Tester."]}
        if not state.get("review_comments"):
            return {"next_agent": "reviewer", "iteration": iteration,
                    "logs": ["Manager (Mock): Tested → calling Reviewer."]}
        return {"next_agent": "FINISH", "iteration": iteration,
                "logs": ["Manager (Mock): Project complete."]}

    # ------------------------------------------------------------------
    # Live LLM mode
    # ------------------------------------------------------------------
    prompt = MANAGER_PROMPT.format(
        task=state["task"],
        plan=json.dumps(state.get("plan", [])),
        tech_stack=state.get("tech_stack", ""),
        file_structure_keys=list(state.get("file_structure", {}).keys()),
        code_files_keys=list(state.get("code_files", {}).keys()),
        execution_output=state.get("execution_output", ""),
        review_comments=state.get("review_comments", []),
        errors=state.get("errors", []),
    )

    try:
        content = invoke_with_retry(prompt)
        data = json.loads(_strip_json_fences(content))
        next_agent = data.get("next_agent", "FINISH")
        reasoning  = data.get("reasoning", "Deciding next step…")
        return {
            "next_agent": next_agent,
            "iteration": iteration,
            "logs": [f"Manager: {reasoning} → Moving to {next_agent}"],
        }
    except Exception as e:
        if state.get("code_files"):
            return {
                "next_agent": "FINISH",
                "iteration": iteration,
                "logs": [f"Manager: Error ({e}) but code exists — finishing gracefully."],
            }
        raise RuntimeError(f"Manager failed: {e}")


def planner_node(state: ProjectState):
    api_key = os.getenv("OPENROUTER_API_KEY", "")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        return {
            "plan": ["Setup environment", "Implement core logic", "Add tests"],
            "tech_stack": "Python/FastAPI",
            "logs": ["Planner (Mock): Strategy created."],
        }

    try:
        content = invoke_with_retry(PLANNER_PROMPT.format(task=state["task"]))
        data = json.loads(_strip_json_fences(content))
        return {
            "plan":       data.get("plan", []),
            "tech_stack": data.get("tech_stack", ""),
            "logs": [f"Planner: Strategy established for {data.get('tech_stack', 'unknown stack')}."],
        }
    except Exception as e:
        return {
            "plan": ["Setup", "Implement", "Test"],
            "tech_stack": "Python",
            "logs": [f"Planner: Failed ({e}) — using defaults."],
        }


def structure_node(state: ProjectState):
    api_key = os.getenv("OPENROUTER_API_KEY", "")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        return {
            "file_structure": {"main.py": "Application entry point"},
            "logs": ["Architect (Mock): Blueprint created."],
        }

    prompt = ARCHITECT_PROMPT.format(
        task=state["task"],
        plan=json.dumps(state.get("plan", [])),
        tech_stack=state.get("tech_stack", ""),
    )
    try:
        content = invoke_with_retry(prompt)
        files = json.loads(_strip_json_fences(content))
        if not isinstance(files, dict) or not files:
            raise ValueError("Empty or invalid file structure returned")
        return {
            "file_structure": files,
            "logs": [f"Architect: Defined {len(files)} file(s)."],
        }
    except Exception as e:
        # FIX: Return a safe default instead of only logs → prevents infinite loop
        logger.warning("structure_node failed: %s — using safe default.", e)
        default_structure = {"main.py": "Application entry point (default)"}
        return {
            "file_structure": default_structure,
            "logs": [f"Architect: Failed ({e}) — using safe default structure."],
        }


def rag_node(state: ProjectState):
    """
    FIX: Real RAG retrieval — no longer a stub.
    Retrieves relevant best-practice snippets based on the current task.
    Falls back to keyword search when embeddings are unavailable.
    """
    _ensure_rag()

    task = state.get("task", "")
    tech_stack = state.get("tech_stack", "")
    query = f"{task} {tech_stack}".strip()

    try:
        context = retrieve(query, top_k=3)
        if context:
            return {
                "rag_context": context,
                "logs": [f"RAG: Retrieved {len(context)} chars of relevant best-practice context."],
            }
        else:
            return {
                "rag_context": "",
                "logs": ["RAG: No relevant context found in knowledge base."],
            }
    except Exception as e:
        logger.warning("rag_node error: %s", e)
        return {
            "rag_context": "",
            "logs": [f"RAG: Retrieval failed ({e}) — continuing without context."],
        }


def coder_node(state: ProjectState):
    api_key = os.getenv("OPENROUTER_API_KEY", "")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        mock_files = {
            filename: f"# Mock content for {filename}\nprint('Hello from {filename}')"
            for filename in state.get("file_structure", {}).keys()
        }
        return {"code_files": mock_files, "logs": ["Coder (Mock): Code generated."]}

    generated_files: dict = {}
    logs = ["Coder: Generating files…"]
    rag_context = state.get("rag_context", "")

    for filename in state.get("file_structure", {}).keys():
        prompt = CODER_PROMPT.format(
            task=state["task"],
            plan=json.dumps(state.get("plan", [])),
            tech_stack=state.get("tech_stack", ""),
            file_structure=json.dumps(state.get("file_structure", {})),
            filename=filename,
            existing_code=state.get("code_files", {}).get(filename, "New File"),
            rag_context=rag_context or "No additional context available.",
        )
        try:
            content = invoke_with_retry(prompt).strip()
            match = re.search(r"^```[a-zA-Z0-9]*\n(.*?)```$", content, re.DOTALL)
            if match:
                content = match.group(1).strip()
            generated_files[filename] = content
            logs.append(f"Coder: Finished {filename}.")
        except Exception as e:
            logs.append(f"Coder: Failed {filename} — {e}.")

    return {"code_files": generated_files, "logs": logs}


def reviewer_node(state: ProjectState):
    api_key = os.getenv("OPENROUTER_API_KEY", "")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        return {"review_comments": ["APPROVED"], "logs": ["Reviewer (Mock): Code verified."]}

    all_comments: list = []
    logs = ["Reviewer: Checking code…"]

    for filename, code in state.get("code_files", {}).items():
        prompt = REVIEWER_PROMPT.format(
            filename=filename,
            code=code,
            tech_stack=state.get("tech_stack", ""),
            execution_output=state.get("execution_output", "No execution data available."),
        )
        try:
            comment = invoke_with_retry(prompt)
            all_comments.append(comment)
            logs.append(f"Reviewer: Checked {filename}.")
        except Exception as e:
            logs.append(f"Reviewer: Failed {filename} — {e}.")

    return {"review_comments": all_comments, "logs": logs}


def tester_node(state: ProjectState):
    logs = ["Tester: Running code for verification…"]
    code_files = state.get("code_files", {})

    if not code_files:
        return {
            "execution_output": "No files to run.",
            "logs": ["Tester: No code files found."],
        }

    output = run_python_code(code_files)
    status = "Success" if "EXECUTION FAILED" not in output else "Failed"
    return {
        "execution_output": output,
        "logs": [f"Tester: Execution {status}. Output captured."],
    }


def documentation_node(state: ProjectState):
    """
    NEW: Documentation agent — generates README and inline docstrings summary.
    """
    api_key = os.getenv("OPENROUTER_API_KEY", "")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        mock_readme = f"""# {state.get('task', 'Project')}

## Overview
Auto-generated project.

## Tech Stack
{state.get('tech_stack', 'Python')}

## Files
{chr(10).join(f'- `{f}`: {d}' for f, d in state.get('file_structure', {}).items())}

## Usage
```bash
python main.py
```
"""
        code_files = dict(state.get("code_files", {}))
        code_files["README.md"] = mock_readme
        return {
            "code_files": code_files,
            "logs": ["Documentation (Mock): README.md generated."],
        }

    from agents.prompts import DOCUMENTATION_PROMPT
    prompt = DOCUMENTATION_PROMPT.format(
        task=state["task"],
        tech_stack=state.get("tech_stack", ""),
        file_structure=json.dumps(state.get("file_structure", {})),
        code_files=json.dumps({k: v[:500] for k, v in state.get("code_files", {}).items()}),
    )
    try:
        readme = invoke_with_retry(prompt)
        code_files = dict(state.get("code_files", {}))
        code_files["README.md"] = readme
        return {"code_files": code_files, "logs": ["Documentation: README.md generated."]}
    except Exception as e:
        return {"logs": [f"Documentation: Failed ({e})."]}


# ---------------------------------------------------------------------------
# Routing
# ---------------------------------------------------------------------------

VALID_AGENTS = {
    "discovery", "planner", "structure", "rag",
    "coder", "tester", "reviewer", "documentation", "FINISH",
}


def route_next(state: ProjectState) -> str:
    next_agent = state.get("next_agent", "FINISH")
    if next_agent not in VALID_AGENTS:
        logger.warning("Manager returned unknown agent '%s' — defaulting to FINISH.", next_agent)
        return "FINISH"
    return next_agent


# ---------------------------------------------------------------------------
# Graph definition
# ---------------------------------------------------------------------------

workflow = StateGraph(ProjectState)

workflow.add_node("manager",       manager_node)
workflow.add_node("discovery",     discovery_node)
workflow.add_node("planner",       planner_node)
workflow.add_node("structure",     structure_node)
workflow.add_node("rag",           rag_node)
workflow.add_node("coder",         coder_node)
workflow.add_node("tester",        tester_node)
workflow.add_node("reviewer",      reviewer_node)
workflow.add_node("documentation", documentation_node)

workflow.set_entry_point("discovery")

for node in ("discovery", "planner", "structure", "rag",
             "coder", "tester", "reviewer", "documentation"):
    workflow.add_edge(node, "manager")

workflow.add_conditional_edges(
    "manager",
    route_next,
    {
        "discovery":     "discovery",
        "planner":       "planner",
        "structure":     "structure",
        "rag":           "rag",
        "coder":         "coder",
        "tester":        "tester",
        "reviewer":      "reviewer",
        "documentation": "documentation",
        "FINISH":        END,
    },
)

app_graph = workflow.compile()
