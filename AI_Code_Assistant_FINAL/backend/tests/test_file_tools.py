"""Unit tests for file_tools.py."""

import sys, os, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from tools.file_tools import scan_project_directory, write_files


def mk(directory, name, content="hello"):
    path = os.path.join(directory, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(content)
    return path


def test_nonexistent_path():
    fd, fs = scan_project_directory("/nonexistent/path/xyz")
    assert fd == {} and fs == {}

def test_empty_dir():
    with tempfile.TemporaryDirectory() as d:
        fd, fs = scan_project_directory(d)
    assert fd == {} and fs == {}

def test_single_python_file():
    with tempfile.TemporaryDirectory() as d:
        mk(d, "main.py", "print('hi')")
        fd, fs = scan_project_directory(d)
    assert "main.py" in fd and "print('hi')" in fd["main.py"]

def test_binary_extensions_skipped():
    for fname in ["photo.png", "doc.pdf", "archive.zip", "app.exe", "image.jpg", "anim.gif"]:
        with tempfile.TemporaryDirectory() as d:
            mk(d, fname, "data")
            fd, _ = scan_project_directory(d)
        assert fname not in fd

def test_pyc_skipped():
    with tempfile.TemporaryDirectory() as d:
        mk(d, "app.pyc", "bytecode")
        fd, _ = scan_project_directory(d)
    assert "app.pyc" not in fd

def test_ignored_dirs_pruned():
    for idir in ["__pycache__", ".git", "venv", "node_modules", ".next", "dist", "build"]:
        with tempfile.TemporaryDirectory() as d:
            sub = os.path.join(d, idir)
            os.makedirs(sub)
            mk(sub, "secret.py", "secret=True")
            fd, _ = scan_project_directory(d)
        for key in fd:
            assert idir not in key.split(os.sep)

def test_nested_files_included():
    with tempfile.TemporaryDirectory() as d:
        mk(os.path.join(d, "src"), "utils.py", "def add(a,b): return a+b")
        fd, _ = scan_project_directory(d)
    assert os.path.join("src", "utils.py") in fd

def test_large_file_excluded():
    with tempfile.TemporaryDirectory() as d:
        mk(d, "huge.py", "x" * 50001)
        fd, _ = scan_project_directory(d)
    assert "huge.py" not in fd

def test_just_under_limit_included():
    with tempfile.TemporaryDirectory() as d:
        mk(d, "just_under.py", "x" * 49999)
        fd, _ = scan_project_directory(d)
    assert "just_under.py" in fd

def test_exactly_at_limit_excluded():
    with tempfile.TemporaryDirectory() as d:
        mk(d, "boundary.py", "x" * 50000)
        fd, _ = scan_project_directory(d)
    assert "boundary.py" not in fd

def test_custom_ignore_dirs():
    with tempfile.TemporaryDirectory() as d:
        private = os.path.join(d, "private")
        os.makedirs(private)
        mk(private, "creds.py", "password='1234'")
        mk(d, "main.py", "pass")
        fd, _ = scan_project_directory(d, ignore_dirs=["private"])
    assert "main.py" in fd
    for key in fd:
        assert "private" not in key.split(os.sep)

def test_write_files_creates_files():
    with tempfile.TemporaryDirectory() as d:
        written = write_files(d, {"app.py": "print('hello')", "utils.py": "pass"})
    assert len(written) == 2

def test_write_files_creates_nested():
    with tempfile.TemporaryDirectory() as d:
        written = write_files(d, {"src/main.py": "pass"})
        assert os.path.exists(os.path.join(d, "src", "main.py"))
