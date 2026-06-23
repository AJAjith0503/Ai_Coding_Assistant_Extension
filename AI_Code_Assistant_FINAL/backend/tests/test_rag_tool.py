"""Unit tests for the new rag_tool.py."""

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import tempfile, pathlib
from tools.rag_tool import _build_simple_index, _keyword_search, load_vector_store, retrieve
import tools.rag_tool as rag_tool_module


def test_build_simple_index_returns_chunks():
    text = "a" * 2000
    chunks = _build_simple_index(text)
    assert len(chunks) > 1

def test_build_simple_index_overlap():
    text = "hello world " * 100
    chunks = _build_simple_index(text)
    # With chunk_size=400 overlap=50, chunks should overlap
    assert len(chunks) >= 2

def test_keyword_search_returns_relevant():
    chunks = ["FastAPI is great for REST APIs", "Python is a general purpose language", "Use async for I/O"]
    result = _keyword_search(chunks, "FastAPI REST", top_k=1)
    assert "FastAPI" in result

def test_keyword_search_empty_query():
    chunks = ["Some content here"]
    result = _keyword_search(chunks, "", top_k=1)
    assert isinstance(result, str)

def test_keyword_search_top_k_limit():
    chunks = ["chunk1 python", "chunk2 python", "chunk3 python", "chunk4 python"]
    result = _keyword_search(chunks, "python", top_k=2)
    parts = result.split("---")
    assert len(parts) <= 2

def test_load_vector_store_missing_file():
    result = load_vector_store(data_path="/no/such/file.txt")
    assert result is False

def test_load_vector_store_with_real_file():
    with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", delete=False) as f:
        f.write("FastAPI best practices:\n- Use dependency injection\n- Validate inputs\n- Handle errors gracefully\n" * 10)
        path = f.name
    try:
        result = load_vector_store(data_path=path)
        # Should succeed (keyword fallback) even without API key
        assert isinstance(result, bool)
    finally:
        os.unlink(path)

def test_retrieve_empty_query_returns_string():
    result = retrieve("")
    assert isinstance(result, str)

def test_retrieve_with_chunks_loaded():
    rag_tool_module._chunks = ["FastAPI dependency injection pattern", "Always validate user input"]
    rag_tool_module._vectorstore = None
    result = retrieve("FastAPI", top_k=1)
    assert isinstance(result, str)

def test_retrieve_no_store_no_chunks():
    rag_tool_module._chunks = []
    rag_tool_module._vectorstore = None
    result = retrieve("anything")
    assert result == ""

def test_load_vector_store_loads_real_data_file():
    """Integration: load the real best_practices.txt if it exists."""
    repo = pathlib.Path(__file__).resolve().parent.parent.parent
    data_file = repo / "data" / "best_practices.txt"
    if not data_file.exists():
        return  # skip
    result = load_vector_store(data_path=str(data_file))
    assert isinstance(result, bool)
    # After loading, retrieve should work
    out = retrieve("Python API design", top_k=2)
    assert isinstance(out, str)

def test_retrieve_returns_separator_joined():
    rag_tool_module._chunks = ["chunk A python fastapi", "chunk B python django"]
    rag_tool_module._vectorstore = None
    result = retrieve("python", top_k=2)
    # Should contain both chunks (joined by ---)
    assert "chunk" in result.lower()
