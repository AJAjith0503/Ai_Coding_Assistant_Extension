"""Unit tests for agent prompts."""

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from agents.prompts import (
    PLANNER_PROMPT, CODER_PROMPT, REVIEWER_PROMPT,
    ARCHITECT_PROMPT, MANAGER_PROMPT, DOCUMENTATION_PROMPT,
)

SAMPLE = dict(
    task="Build a REST API", plan='["Setup env"]', tech_stack="Python/FastAPI",
    file_structure='{"main.py": "Entry point"}', filename="main.py",
    existing_code="# previous code", code="def hello(): pass",
    execution_output="STDOUT: OK", file_structure_keys='["main.py"]',
    code_files_keys='["main.py"]', review_comments='["APPROVED"]',
    errors="[]", rag_context="Always use type hints.",
    code_files='{"main.py": "pass"}',
)

def test_planner_formats():
    r = PLANNER_PROMPT.format(task=SAMPLE["task"])
    assert SAMPLE["task"] in r

def test_planner_mentions_json():
    r = PLANNER_PROMPT.format(task="anything")
    assert "JSON" in r or "json" in r

def test_coder_formats_all_fields():
    r = CODER_PROMPT.format(**{k: SAMPLE[k] for k in
        ["task","plan","tech_stack","file_structure","filename","existing_code","rag_context"]})
    assert SAMPLE["filename"] in r and SAMPLE["tech_stack"] in r

def test_coder_includes_rag_context():
    r = CODER_PROMPT.format(**{k: SAMPLE[k] for k in
        ["task","plan","tech_stack","file_structure","filename","existing_code","rag_context"]})
    assert "rag_context" in CODER_PROMPT or SAMPLE["rag_context"] in r

def test_coder_missing_var_raises():
    try:
        CODER_PROMPT.format(task="only this")
        assert False, "Should have raised"
    except KeyError:
        pass

def test_reviewer_security_mention():
    r = REVIEWER_PROMPT.format(
        filename="x.py", code="pass", tech_stack="Python", execution_output="ok")
    assert "security" in r.lower() or "Security" in r

def test_reviewer_mentions_approved():
    r = REVIEWER_PROMPT.format(
        filename="x.py", code="pass", tech_stack="Python", execution_output="ok")
    assert "APPROVED" in r

def test_architect_formats():
    r = ARCHITECT_PROMPT.format(
        task=SAMPLE["task"], plan=SAMPLE["plan"], tech_stack=SAMPLE["tech_stack"])
    assert "JSON" in r or "json" in r
    assert SAMPLE["tech_stack"] in r

def test_manager_formats():
    r = MANAGER_PROMPT.format(**{k: SAMPLE[k] for k in
        ["task","plan","tech_stack","file_structure_keys","code_files_keys",
         "execution_output","review_comments","errors"]})
    assert "planner" in r and "FINISH" in r

def test_manager_all_valid_agents_listed():
    r = MANAGER_PROMPT.format(**{k: SAMPLE[k] for k in
        ["task","plan","tech_stack","file_structure_keys","code_files_keys",
         "execution_output","review_comments","errors"]})
    for agent in ["planner","structure","rag","coder","tester","reviewer","documentation","FINISH"]:
        assert agent in r

def test_documentation_prompt_exists():
    r = DOCUMENTATION_PROMPT.format(
        task=SAMPLE["task"], tech_stack=SAMPLE["tech_stack"],
        file_structure=SAMPLE["file_structure"], code_files=SAMPLE["code_files"])
    assert len(r.strip()) > 50
    assert "README" in r or "readme" in r.lower()

def test_no_empty_prompts():
    for tmpl in [PLANNER_PROMPT, CODER_PROMPT, REVIEWER_PROMPT,
                 ARCHITECT_PROMPT, MANAGER_PROMPT, DOCUMENTATION_PROMPT]:
        assert tmpl.strip() != ""
