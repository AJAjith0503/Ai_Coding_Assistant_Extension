"""
RAG (Retrieval-Augmented Generation) tool.
Loads or builds a FAISS vector store from best_practices.txt and
exposes a simple retrieve() function used by rag_node in the workflow.
"""

from __future__ import annotations
import os
import logging
from pathlib import Path
from typing import List

logger = logging.getLogger(__name__)

_vectorstore = None   # module-level singleton


def _build_simple_index(text: str) -> List[str]:
    """Fallback: split text into chunks without embeddings."""
    chunk_size = 400
    overlap = 50
    chunks = []
    i = 0
    while i < len(text):
        chunks.append(text[i:i + chunk_size])
        i += chunk_size - overlap
    return chunks


def _keyword_search(chunks: List[str], query: str, top_k: int = 3) -> str:
    """Simple keyword-based ranking when embeddings are unavailable."""
    keywords = [w.lower() for w in query.split() if len(w) > 3]
    scored = []
    for chunk in chunks:
        cl = chunk.lower()
        score = sum(cl.count(kw) for kw in keywords)
        scored.append((score, chunk))
    scored.sort(key=lambda x: x[0], reverse=True)
    results = [c for _, c in scored[:top_k] if c.strip()]
    return "\n---\n".join(results) if results else ""


# Module-level chunk cache for fallback
_chunks: List[str] = []


def load_vector_store(data_path: str = None, index_path: str = None) -> bool:
    """
    Try to load or build FAISS. Falls back to keyword search on failure.
    Returns True if FAISS is available, False if using keyword fallback.
    """
    global _vectorstore, _chunks

    backend_root = Path(__file__).resolve().parent.parent
    repo_root = backend_root.parent

    if data_path is None:
        data_path = str(repo_root / "data" / "best_practices.txt")
    if index_path is None:
        index_path = str(backend_root / "vector_store" / "faiss_index")

    if not os.path.exists(data_path):
        logger.warning("[RAG] Data file not found: %s", data_path)
        return False

    with open(data_path, "r", encoding="utf-8") as f:
        text = f.read()

    # Always build keyword index as fallback
    _chunks = _build_simple_index(text)

    # Try FAISS
    api_key = os.getenv("OPENAI_API_KEY") or os.getenv("OPENROUTER_API_KEY")
    if not api_key or api_key in ("mock_key", "your_openrouter_api_key_here"):
        logger.info("[RAG] No valid API key — using keyword search fallback.")
        return False

    try:
        from langchain_openai import OpenAIEmbeddings
        from langchain_community.vectorstores import FAISS
        from langchain.text_splitter import CharacterTextSplitter

        # Check for existing saved index
        if os.path.exists(index_path):
            embeddings = OpenAIEmbeddings(openai_api_key=api_key)
            _vectorstore = FAISS.load_local(index_path, embeddings)
            logger.info("[RAG] Loaded existing FAISS index from %s", index_path)
            return True

        # Build new index
        splitter = CharacterTextSplitter(chunk_size=500, chunk_overlap=50)
        docs = splitter.create_documents([text])
        embeddings = OpenAIEmbeddings(openai_api_key=api_key)
        _vectorstore = FAISS.from_documents(docs, embeddings)
        os.makedirs(index_path, exist_ok=True)
        _vectorstore.save_local(index_path)
        logger.info("[RAG] Built and saved FAISS index to %s", index_path)
        return True

    except Exception as e:
        logger.warning("[RAG] FAISS unavailable (%s) — using keyword fallback.", e)
        _vectorstore = None
        return False


def retrieve(query: str, top_k: int = 3) -> str:
    """
    Retrieve relevant best-practice snippets for a given query.
    Uses FAISS if available, otherwise falls back to keyword search.
    """
    global _vectorstore, _chunks

    if not query:
        return ""

    if _vectorstore is not None:
        try:
            docs = _vectorstore.similarity_search(query, k=top_k)
            return "\n---\n".join(d.page_content for d in docs)
        except Exception as e:
            logger.warning("[RAG] FAISS search failed (%s), trying keyword fallback.", e)

    if _chunks:
        return _keyword_search(_chunks, query, top_k=top_k)

    return ""
