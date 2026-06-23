"""Unit tests for shell_tool.py."""

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from tools.shell_tool import run_python_code

def test_simple_print():
    out = run_python_code({"main.py": "print('Hello, World!')"})
    assert "Hello, World!" in out and "EXECUTION FAILED" not in out

def test_syntax_error():
    out = run_python_code({"main.py": "def broken(: pass"})
    assert "EXECUTION FAILED" in out

def test_empty_files():
    out = run_python_code({})
    assert "No files to run" in out or "Execution" in out

def test_missing_entry_point():
    out = run_python_code({"helper.py": "def foo(): return 1"})
    assert "EXECUTION FAILED" not in out or "entry point" in out.lower() or "helper.py" in out

def test_app_py_preferred_over_main():
    out = run_python_code({
        "app.py": "print('from_app')",
        "main.py": "print('from_main')",
    })
    assert "from_app" in out

def test_runtime_exception():
    out = run_python_code({"main.py": "x = 1 / 0"})
    assert "EXECUTION FAILED" in out

def test_multi_file_import():
    out = run_python_code({
        "utils.py": "def greet(name): return f'Hi {name}'",
        "main.py": "from utils import greet\nprint(greet('Agent'))",
    })
    assert "Hi Agent" in out and "EXECUTION FAILED" not in out

def test_js_entry_not_supported():
    out = run_python_code({"index.js": "console.log('hello')"})
    assert "not yet supported" in out or "JavaScript" in out or "No entry point" in out.lower()

def test_stderr_captured():
    out = run_python_code({"main.py": "import sys\nsys.stderr.write('err_msg\\n')"})
    assert "err_msg" in out

def test_return_code_zero_on_success():
    out = run_python_code({"main.py": "x = 1 + 1"})
    assert "EXECUTION FAILED" not in out
