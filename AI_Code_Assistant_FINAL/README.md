# Helix — Autonomous Multi-Agent Coding Engine

A production-grade agentic AI coding system that autonomously plans, architects, generates, tests, reviews, and documents software projects. Built on **LangGraph** multi-agent workflows with a **React** dashboard and **VSCode extension**.

---

## Architecture

```
User Prompt
     │
     ▼
FastAPI Backend  ──────────────────────────────────────────────────────────
     │                                                                      
     ▼                                                                      
LangGraph StateGraph                                                        
                                                                            
  discovery ──► manager ──► planner                                        
                   ▲             │                                          
                   │             ▼                                          
                reviewer ◄── structure                                     
                   ▲             │                                          
                   │             ▼                                          
              documentation ◄── rag (FAISS / keyword fallback)             
                   ▲             │                                          
                   │             ▼                                          
                tester ◄────── coder                                       
                                                                            
FastAPI Backend also provides:                                              
  POST /generate          — submit a task                                  
  GET  /status/{id}       — poll status                                    
  GET  /stream/{id}       — SSE real-time log streaming (NEW)              
  GET  /health            — health check                                   
```

## Agent Nodes

| Agent | Role |
|---|---|
| `discovery` | Scans existing project directory, initialises RAG |
| `manager` | Orchestrates routing decisions (LLM or deterministic fallback) |
| `planner` | Decomposes task into steps + selects tech stack |
| `structure` | Defines file architecture as JSON |
| `rag` | Retrieves best-practice context (FAISS or keyword search) |
| `coder` | Generates per-file code, injects RAG context |
| `tester` | Executes code in sandboxed subprocess |
| `reviewer` | Security + quality review |
| `documentation` | Generates README.md |

---

## Quickstart

### 1. Backend

```bash
cd backend
cp .env.example .env
# Edit .env and add your OPENROUTER_API_KEY

pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
# Open http://localhost:5173
```

### 3. VSCode Extension (Helix)

```bash
cd ai-ide-extension
npm install
# Press F5 in VSCode to launch Extension Development Host
# Requires Ollama running locally: ollama pull qwen2.5-coder:7b
```

### 4. Docker (all-in-one)

```bash
docker-compose up --build
```

---

## Configuration

`backend/.env`:
```
OPENROUTER_API_KEY=your_key_here
OPENROUTER_MODEL=meta-llama/llama-3.1-8b-instruct:free
```

**Mock mode**: if `OPENROUTER_API_KEY` is not set or is the placeholder, all agents run with deterministic mock responses — no API needed, full pipeline still executes.

---

## Running Tests

```bash
cd backend
python -m pytest tests/ -v
```

**87 tests passing, 0 failures.**

Test suites:
- `test_workflow.py` — all 9 agent nodes, manager routing, iteration cap
- `test_rag_tool.py` — FAISS loading, keyword fallback, retrieval
- `test_shell_tool.py` — Python execution sandbox
- `test_file_tools.py` — directory scanning, write operations
- `test_git_tool.py` — git init, commit, branch (skips if git not on PATH)
- `test_prompts.py` — all 6 prompt templates

---

## Fixes Applied (v2.0.0)

| # | Issue | Fix |
|---|---|---|
| P0 | Real API key committed in `.env` | Key removed, `.env` in `.gitignore`, `.env.example` provided |
| P1 | `rag_node` was a stub | Full `rag_tool.py` — FAISS + keyword fallback, wired into workflow |
| P1 | Frontend missing | Complete React/Vite dashboard with SSE real-time streaming |
| P2 | `structure_node` infinite loop | Returns safe default `file_structure` on failure |
| P2 | In-memory task store note | Documented; Redis migration path noted in code |
| P3 | List fields overwriting | All list state fields use `Annotated[List, operator.add]` |
| P3 | No `documentation` agent | `documentation_node` added, generates README.md |
| P3 | No real-time streaming | `GET /stream/{id}` SSE endpoint added |
| P4 | No Git integration | `git_tool.py` — init, commit, branch, status, diff, log |
| P4 | JS execution stub | `run_node_code()` added (uses Node.js if available) |
| P4 | Manager infinite loop risk | Iteration cap at 20 forces FINISH |

---

## Project Structure

```
Helix/
├── backend/
│   ├── main.py                  # FastAPI app + SSE streaming
│   ├── state.py                 # LangGraph ProjectState
│   ├── agents/prompts.py        # 6 agent prompt templates
│   ├── graph/workflow.py        # LangGraph StateGraph (9 nodes)
│   ├── tools/
│   │   ├── rag_tool.py          # RAG: FAISS + keyword fallback (NEW)
│   │   ├── shell_tool.py        # Python + Node.js execution sandbox
│   │   ├── file_tools.py        # Directory scanner + file writer
│   │   └── git_tool.py          # Git integration (NEW)
│   ├── tests/                   # 87-test suite
│   ├── .env.example
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/                    # React/Vite dashboard (NEW)
│   ├── src/
│   │   ├── App.tsx              # Main UI with SSE live logs
│   │   └── lib/api.ts           # API client
│   ├── package.json
│   └── vite.config.ts
├── ai-ide-extension/            # Helix VSCode extension
│   └── src/
│       ├── controller/orchestrator.ts
│       ├── agent/{planner,executor,debugger}.ts
│       ├── tools/{file,terminal}.ts
│       └── llm/ollama.ts
├── data/best_practices.txt      # RAG knowledge base
├── docker-compose.yml
└── README.md
```
