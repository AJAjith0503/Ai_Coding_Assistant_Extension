"""Workflow node unit tests (mock mode — no LLM required)."""

import os, sys, json
import unittest.mock as mock

os.environ["OPENROUTER_API_KEY"] = "mock_key"

sys.modules["langgraph"] = mock.MagicMock()
sys.modules["langgraph.graph"] = mock.MagicMock()
sys.modules["langchain_openai"] = mock.MagicMock()

class FakeSG:
    def __init__(self, *a, **k): self.nodes = {}
    def add_node(self, n, f): self.nodes[n] = f
    def set_entry_point(self, n): pass
    def add_edge(self, a, b): pass
    def add_conditional_edges(self, *a, **k): pass
    def compile(self): return self

sys.modules["langgraph.graph"].StateGraph = FakeSG
sys.modules["langgraph.graph"].END = "END"

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from graph.workflow import (
    discovery_node, manager_node, planner_node, structure_node,
    rag_node, coder_node, tester_node, reviewer_node,
    documentation_node, route_next, _strip_json_fences, VALID_AGENTS,
)


def base_state(**kw):
    s = {
        "task": "Build a Hello World FastAPI app",
        "project_path": "./nonexistent",
        "plan": [], "tech_stack": "", "file_structure": {},
        "code_files": {}, "tests": {}, "errors": [],
        "execution_output": "", "test_results": "", "review_comments": [],
        "current_step": 0, "iteration": 0, "next_agent": "", "logs": [],
        "rag_context": "",
    }
    s.update(kw)
    return s


# ── discovery ────────────────────────────────────────────────────────────────

def test_discovery_returns_expected_keys():
    r = discovery_node(base_state())
    assert "code_files" in r and "file_structure" in r and "logs" in r

def test_discovery_missing_path_empty():
    r = discovery_node(base_state(project_path="/no/such/dir"))
    assert r["code_files"] == {} and r["file_structure"] == {}

def test_discovery_initialises_rag_context():
    r = discovery_node(base_state())
    assert "rag_context" in r

def test_discovery_logs_non_empty():
    r = discovery_node(base_state())
    assert len(r["logs"]) > 0


# ── planner ──────────────────────────────────────────────────────────────────

def test_planner_mock_returns_plan():
    r = planner_node(base_state())
    assert isinstance(r["plan"], list) and len(r["plan"]) > 0

def test_planner_mock_returns_tech_stack():
    r = planner_node(base_state())
    assert r["tech_stack"] != ""

def test_planner_logs_populated():
    r = planner_node(base_state())
    assert len(r["logs"]) > 0


# ── structure ────────────────────────────────────────────────────────────────

def test_structure_mock_returns_file_structure():
    r = structure_node(base_state(plan=["step1"], tech_stack="Python/FastAPI"))
    assert isinstance(r["file_structure"], dict) and len(r["file_structure"]) > 0

def test_structure_never_returns_empty_on_mock():
    """FIX VERIFICATION: structure must never return empty file_structure."""
    r = structure_node(base_state())
    assert r["file_structure"] != {}


# ── rag ──────────────────────────────────────────────────────────────────────

def test_rag_returns_logs():
    r = rag_node(base_state())
    assert "logs" in r and len(r["logs"]) > 0

def test_rag_returns_rag_context_key():
    """FIX VERIFICATION: rag_node must return rag_context (not just a log stub)."""
    r = rag_node(base_state(task="FastAPI REST API"))
    assert "rag_context" in r

def test_rag_context_is_string():
    r = rag_node(base_state(task="Python best practices"))
    assert isinstance(r["rag_context"], str)

def test_rag_no_crash_empty_task():
    r = rag_node(base_state(task=""))
    assert "rag_context" in r


# ── coder ────────────────────────────────────────────────────────────────────

def test_coder_generates_code_for_all_files():
    r = coder_node(base_state(
        plan=["step1"], tech_stack="Python",
        file_structure={"main.py": "Entry", "utils.py": "Helpers"},
    ))
    assert "main.py" in r["code_files"] and "utils.py" in r["code_files"]

def test_coder_empty_structure_returns_empty():
    r = coder_node(base_state(plan=["step1"], tech_stack="Python", file_structure={}))
    assert r["code_files"] == {}

def test_coder_accepts_rag_context():
    r = coder_node(base_state(
        plan=["step1"], tech_stack="Python",
        file_structure={"main.py": "Entry"},
        rag_context="Use async/await for I/O operations.",
    ))
    assert "main.py" in r["code_files"]


# ── tester ───────────────────────────────────────────────────────────────────

def test_tester_no_code_returns_skip_message():
    r = tester_node(base_state(code_files={}))
    assert "No files to run" in r["execution_output"] or "Execution" in r["execution_output"]

def test_tester_valid_code_executes():
    r = tester_node(base_state(code_files={"main.py": "print('agent_test_ok')"}))
    assert "agent_test_ok" in r["execution_output"]
    assert "EXECUTION FAILED" not in r["execution_output"]

def test_tester_captures_syntax_error():
    r = tester_node(base_state(code_files={"main.py": "def broken(: pass"}))
    assert "EXECUTION FAILED" in r["execution_output"]


# ── reviewer ─────────────────────────────────────────────────────────────────

def test_reviewer_mock_returns_approved():
    r = reviewer_node(base_state(
        tech_stack="Python",
        code_files={"main.py": "print('ok')"},
        execution_output="STDOUT: ok",
    ))
    assert "APPROVED" in r["review_comments"]


# ── documentation ────────────────────────────────────────────────────────────

def test_documentation_generates_readme():
    r = documentation_node(base_state(
        task="Build a REST API", tech_stack="Python/FastAPI",
        file_structure={"main.py": "Entry point"},
        code_files={"main.py": "# code here"},
    ))
    assert "README.md" in r["code_files"]
    assert len(r["code_files"]["README.md"]) > 50

def test_documentation_readme_contains_task():
    r = documentation_node(base_state(
        task="My Awesome Project", tech_stack="Python",
        file_structure={"main.py": "Entry"},
        code_files={"main.py": "pass"},
    ))
    assert "My Awesome Project" in r["code_files"].get("README.md", "")


# ── manager routing ──────────────────────────────────────────────────────────

def test_manager_no_plan_routes_to_planner():
    r = manager_node(base_state(logs=["Discovery: done"]))
    assert r["next_agent"] == "planner"

def test_manager_plan_no_structure_routes_to_structure():
    r = manager_node(base_state(plan=["step1"], logs=["Discovery: done"]))
    assert r["next_agent"] == "structure"

def test_manager_no_rag_context_routes_to_rag():
    r = manager_node(base_state(
        plan=["step1"], file_structure={"main.py": "entry"},
        logs=["Discovery: done"],
    ))
    assert r["next_agent"] == "rag"

def test_manager_no_code_routes_to_coder():
    r = manager_node(base_state(
        plan=["step1"], file_structure={"main.py": "entry"},
        rag_context="some context", logs=["Discovery: done"],
    ))
    assert r["next_agent"] == "coder"

def test_manager_code_exists_routes_to_tester():
    r = manager_node(base_state(
        plan=["step1"], file_structure={"main.py": "entry"},
        rag_context="ctx", code_files={"main.py": "print('ok')"},
        logs=["Discovery: done"],
    ))
    assert r["next_agent"] == "tester"

def test_manager_increments_iteration():
    r = manager_node(base_state(iteration=5, logs=["Discovery: done"]))
    assert r["iteration"] == 6

def test_manager_iteration_cap_forces_finish():
    """FIX VERIFICATION: Safety cap at 20 iterations prevents infinite loops."""
    r = manager_node(base_state(iteration=20, logs=["Discovery: done"]))
    assert r["next_agent"] == "FINISH"


# ── route_next ───────────────────────────────────────────────────────────────

def test_route_next_valid_agents_pass_through():
    for agent in VALID_AGENTS:
        assert route_next(base_state(next_agent=agent)) == agent

def test_route_next_invalid_defaults_to_finish():
    for bad in ["refine", "done", "end", "unknown", "", "DONE", "finish"]:
        assert route_next(base_state(next_agent=bad)) == "FINISH"


# ── utilities ────────────────────────────────────────────────────────────────

def test_strip_json_fences_with_json_tag():
    assert _strip_json_fences("```json{\"a\":1}```") == '{"a":1}'

def test_strip_json_fences_clean_json():
    assert _strip_json_fences('{"a":1}') == '{"a":1}'

def test_strip_json_fences_newline_variant():
    assert _strip_json_fences("```\n{\"a\":1}\n```") == '{"a":1}'

def test_valid_agents_set_correct():
    for expected in ["planner", "structure", "rag", "coder", "tester",
                     "reviewer", "documentation", "FINISH"]:
        assert expected in VALID_AGENTS
    for invalid in ["refine", "done", "end", "manager"]:
        assert invalid not in VALID_AGENTS
