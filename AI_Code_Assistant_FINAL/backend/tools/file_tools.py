"""
File system tool for the Autonomous AI Software Engineer.
Scans a project directory and returns readable source files.
"""

import os
import logging
from typing import Tuple

logger = logging.getLogger(__name__)

IGNORE_DIRS = {
    "__pycache__", ".git", "venv", ".venv", "node_modules",
    ".next", "dist", "build", ".mypy_cache", ".pytest_cache",
    "vector_store", "coverage", ".idea", ".vscode",
}

IGNORE_EXTENSIONS = {
    ".pyc", ".pyo", ".pyd", ".so", ".dll", ".exe",
    ".png", ".jpg", ".jpeg", ".gif", ".ico", ".svg",
    ".pdf", ".zip", ".tar", ".gz", ".bz2", ".rar",
    ".mp3", ".mp4", ".wav", ".avi",
    ".lock",
}

MAX_FILE_SIZE = 50_000  # characters


def scan_project_directory(
    path: str,
    ignore_dirs: list[str] | None = None,
) -> Tuple[dict, dict]:
    """
    Walk the project directory and return two dicts:
      files_data:      { relative_path: file_content }
      file_structure:  { relative_path: "source file" }

    Files exceeding MAX_FILE_SIZE characters or in ignored dirs/extensions are skipped.
    """
    files_data: dict = {}
    file_structure: dict = {}

    if not os.path.exists(path):
        return files_data, file_structure

    combined_ignore = IGNORE_DIRS | set(ignore_dirs or [])

    for root, dirs, files in os.walk(path):
        # Prune ignored directories in-place
        dirs[:] = [d for d in dirs if d not in combined_ignore]

        for filename in files:
            _, ext = os.path.splitext(filename)
            if ext.lower() in IGNORE_EXTENSIONS:
                continue

            full_path = os.path.join(root, filename)
            rel_path  = os.path.relpath(full_path, path)

            try:
                with open(full_path, "r", encoding="utf-8", errors="replace") as f:
                    content = f.read()
            except Exception as e:
                logger.debug("Could not read %s: %s", rel_path, e)
                continue

            if len(content) >= MAX_FILE_SIZE:
                logger.debug("Skipping %s — exceeds size limit (%d chars).", rel_path, len(content))
                continue

            files_data[rel_path] = content
            file_structure[rel_path] = "source file"

    return files_data, file_structure


def write_files(output_path: str, files: dict) -> list[str]:
    """
    Write a dict of { filename: content } to output_path.
    Returns list of written file paths.
    """
    written = []
    os.makedirs(output_path, exist_ok=True)
    for filename, content in files.items():
        filepath = os.path.join(output_path, filename)
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, "w", encoding="utf-8") as f:
            f.write(content)
        written.append(filepath)
        logger.info("Wrote: %s", filepath)
    return written
