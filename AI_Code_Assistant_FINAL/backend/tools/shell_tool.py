"""
Shell / code execution tool.

Supports Python (sandboxed subprocess) and provides stubs for JavaScript/TypeScript.
"""

import subprocess
import os
import tempfile
import shutil
import logging

logger = logging.getLogger(__name__)

SUPPORTED_LANGUAGES = {
    "python": ["main.py", "app.py"],
    "javascript": ["index.js"],
}


def run_python_code(files: dict, timeout: int = 30) -> str:
    """
    Writes files to a temp directory and runs the Python entry point.
    Returns combined stdout/stderr.
    """
    if not files:
        return "No files to run. Execution skipped."

    with tempfile.TemporaryDirectory() as tmpdir:
        for filename, content in files.items():
            filepath = os.path.join(tmpdir, filename)
            os.makedirs(os.path.dirname(filepath), exist_ok=True)
            try:
                with open(filepath, "w", encoding="utf-8") as f:
                    f.write(content)
            except Exception as e:
                return f"Execution failed: Could not write {filename}: {e}"

        # Detect entry point (app.py preferred)
        entry_point = None
        if "app.py" in files:
            entry_point = "app.py"
        elif "main.py" in files:
            entry_point = "main.py"
        elif "index.js" in files:
            return "Execution skipped: JavaScript execution not yet supported in shell tool."

        if entry_point is None:
            # Try any .py file as fallback
            py_files = [f for f in files if f.endswith(".py")]
            if py_files:
                entry_point = py_files[0]
                logger.info("No main.py/app.py found; using %s as entry point.", entry_point)
            else:
                return "Execution failed: No entry point (main.py or app.py) found."

        try:
            import sys
            result = subprocess.run(
                [sys.executable, entry_point],
                cwd=tmpdir,
                capture_output=True,
                text=True,
                timeout=timeout,
            )
            output = f"STDOUT:\n{result.stdout}\nSTDERR:\n{result.stderr}"
            if result.returncode != 0:
                output = f"EXECUTION FAILED (Exit Code {result.returncode})\n{output}"
            return output
        except subprocess.TimeoutExpired:
            return f"Execution failed: Timeout after {timeout} seconds."
        except Exception as e:
            return f"Execution failed: {str(e)}"


def run_node_code(files: dict, timeout: int = 30) -> str:
    """
    NEW: JavaScript execution via Node.js (if available).
    """
    if not shutil.which("node"):
        return "Execution skipped: Node.js is not installed."

    if not files:
        return "No files to run."

    with tempfile.TemporaryDirectory() as tmpdir:
        for filename, content in files.items():
            filepath = os.path.join(tmpdir, filename)
            os.makedirs(os.path.dirname(filepath), exist_ok=True)
            with open(filepath, "w", encoding="utf-8") as f:
                f.write(content)

        entry = "index.js" if "index.js" in files else next((f for f in files if f.endswith(".js")), None)
        if not entry:
            return "Execution failed: No JavaScript entry point found."

        try:
            result = subprocess.run(
                ["node", entry],
                cwd=tmpdir,
                capture_output=True,
                text=True,
                timeout=timeout,
            )
            output = f"STDOUT:\n{result.stdout}\nSTDERR:\n{result.stderr}"
            if result.returncode != 0:
                output = f"EXECUTION FAILED (Exit Code {result.returncode})\n{output}"
            return output
        except subprocess.TimeoutExpired:
            return f"Execution failed: Timeout after {timeout} seconds."
        except Exception as e:
            return f"Execution failed: {str(e)}"
