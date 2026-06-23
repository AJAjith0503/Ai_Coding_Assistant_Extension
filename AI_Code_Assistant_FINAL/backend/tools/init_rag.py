"""
Legacy entry point kept for backwards compatibility.
The real implementation lives in rag_tool.py.
"""
from tools.rag_tool import load_vector_store, retrieve

__all__ = ["load_vector_store", "retrieve"]
