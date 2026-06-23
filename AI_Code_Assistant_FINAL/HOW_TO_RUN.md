# 🚀 How to Run Helix

A complete step-by-step guide to set up and run the **Helix** VSCode extension along with its backend and frontend services.

---

## 📋 Prerequisites

Before you begin, make sure the following tools are installed on your system:

| Tool | Version | Purpose |
|------|---------|---------  |
| [Node.js](https://nodejs.org/) | ≥ 18.x | Run the extension & frontend |
| [Python](https://www.python.org/) | ≥ 3.10 | Run the FastAPI backend |
| [VSCode](https://code.visualstudio.com/) | ≥ 1.80.0 | Host and debug the extension |
| [Ollama](https://ollama.com/) | Latest | Local LLM inference for the extension |
| [Git](https://git-scm.com/) | Latest | Git tool integration (optional) |

---

## 🗂️ Project Structure Overview

```
Helix/
├── backend/            ← FastAPI + LangGraph multi-agent backend
├── frontend/           ← React/Vite monitoring dashboard
├── ai-ide-extension/   ← Helix VSCode extension (THIS IS THE MAIN EXTENSION)
├── data/               ← RAG knowledge base
└── docker-compose.yml  ← All-in-one Docker option
```

---

## Step 1 — Start Ollama (Local LLM)

The Helix VSCode extension uses Ollama for local AI inference. **This must be running first.**

### 1a. Install Ollama
Download from [https://ollama.com/download](https://ollama.com/download) and install it.

### 1b. Pull the required model

```powershell
ollama pull qwen2.5-coder:7b
```

> **Note:** This downloads ~4.7 GB. Ensure you have enough disk space.

### 1c. Verify Ollama is running

```powershell
ollama list
```

Ollama runs as a background service automatically on Windows after installation. To start it manually:

```powershell
ollama serve
```

It should be accessible at `http://localhost:11434`.

---

## Step 2 — Start the Backend (FastAPI + LangGraph)

The backend provides the multi-agent AI pipeline (planner, coder, reviewer, tester, etc.).

### 2a. Navigate to the backend directory

```powershell
cd e:\Agentic_AI\AI_Code_Assistant_v2\AI_Code_Assistant_FINAL\backend
```

### 2b. Create and activate a Python virtual environment

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```

### 2c. Install dependencies

```powershell
pip install -r requirements.txt
```

### 2d. Configure environment variables

```powershell
copy .env.example .env
```

Open `.env` and set your API key:

```env
OPENROUTER_API_KEY=your_openrouter_api_key_here
OPENROUTER_MODEL=meta-llama/llama-3.1-8b-instruct:free
```

> **Mock Mode:** If you leave the key blank or as a placeholder, all agents run with deterministic mock responses — no API key needed, the full pipeline still executes.

### 2e. Start the backend server

```powershell
uvicorn main:app --reload --port 8000
```

The backend will be available at: **`http://localhost:8000`**

Verify it's running:
```powershell
curl http://localhost:8000/health
```

---

## Step 3 — Start the Frontend Dashboard (Optional)

The React dashboard provides a visual interface to monitor and submit tasks to the backend.

### 3a. Navigate to the frontend directory

```powershell
cd e:\Agentic_AI\AI_Code_Assistant_v2\AI_Code_Assistant_FINAL\frontend
```

### 3b. Install dependencies

```powershell
npm install
```

### 3c. Start the development server

```powershell
npm run dev
```

Open your browser at: **`http://localhost:5173`**

---

## Step 4 — Run the Helix VSCode Extension

This is the **primary interface** — a VSCode sidebar panel with a chat UI for interacting with the Helix agent directly inside your editor.

### 4a. Open the extension folder in VSCode

```powershell
code e:\Agentic_AI\AI_Code_Assistant_v2\AI_Code_Assistant_FINAL\ai-ide-extension
```

### 4b. Install Node.js dependencies

Open the VSCode integrated terminal (`Ctrl + `` ` ``) and run:

```powershell
npm install
```

### 4c. Compile the TypeScript source

```powershell
npm run compile
```

### 4d. Build the Webview UI (React chat panel)

```powershell
npm run build:webview
```

This bundles the React chat interface into `webview/dist/main.js`.

### 4e. Launch the Extension Development Host

Press **`F5`** in VSCode.

This opens a new **Extension Development Host** window (a second VSCode instance) with the Helix extension loaded and active.

---

## 🎮 Using Helix

Once the Extension Development Host is open:

### Option A — Chat Panel (Recommended)

1. Click the **Helix icon** (🧬) in the Activity Bar (left sidebar).
2. The **Helix Agent** panel opens in the sidebar.
3. Type your task or question and press **Enter**.
4. Helix will stream its responses, generate code, and propose file patches.
5. **Review** each proposed file change individually.
6. Click **Accept** to apply a change, or **Reject** to skip it.
7. Use **Undo / Redo** buttons to revert or re-apply changes.

### Option B — Command Palette

Open the Command Palette (`Ctrl+Shift+P`) and run any of these commands:

| Command | Keyboard Shortcut | Description |
|---------|------------------|-------------|
| `Helix: Open Chat Panel` | — | Opens the Helix sidebar chat |
| `Helix: Ask` | `Ctrl+R` | Ask Helix a quick question; response is inserted at cursor |
| `Helix: Run Agent` | — | Run the full agentic pipeline for a task |

---

## 🔄 Development Workflow (Watch Mode)

For active development, use watch mode instead of manual compile steps:

```powershell
# Terminal 1 — Watch TypeScript changes
npm run watch

# Terminal 2 — Rebuild webview on changes (re-run manually)
npm run build:webview
```

Then press **`F5`** to launch/reload the Extension Development Host.

---

## 🐳 Docker (All-in-One Alternative)

To run the backend and frontend together using Docker:

```powershell
cd e:\Agentic_AI\AI_Code_Assistant_v2\AI_Code_Assistant_FINAL
docker-compose up --build
```

> **Note:** The Helix VSCode extension still needs to be run via **F5** in VSCode as described in Step 4. Docker only manages the backend and frontend services.

---

## ✅ Running Tests

### Backend Tests

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python -m pytest tests/ -v
```

Expected: **87 tests passing, 0 failures.**

Test suites include:
- `test_workflow.py` — All 9 agent nodes
- `test_rag_tool.py` — FAISS + keyword fallback
- `test_shell_tool.py` — Python execution sandbox
- `test_file_tools.py` — Directory scanning & file writing
- `test_git_tool.py` — Git integration
- `test_prompts.py` — All 6 prompt templates

### Extension Tests

```powershell
cd ai-ide-extension
node test_phase9.js
```

---

## 🌐 API Endpoints Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/generate` | Submit a new task to the Helix agent pipeline |
| `GET` | `/status/{id}` | Poll the status of a running task |
| `GET` | `/stream/{id}` | SSE real-time log streaming |
| `GET` | `/health` | Health check |

---

## 🛠️ Troubleshooting

### Helix extension doesn't activate
- Ensure `npm install` and `npm run compile` completed without errors.
- Check the **Output** panel → select **"Helix"** channel for logs.
- Make sure you pressed **F5** from within the `ai-ide-extension` folder.

### Ollama connection errors
- Confirm Ollama is running: open `http://localhost:11434` in your browser.
- Verify the model is downloaded: `ollama list` should show `qwen2.5-coder:7b`.

### Backend fails to start
- Activate the virtual environment before running `uvicorn`.
- Check that all packages in `requirements.txt` are installed.
- Confirm Python version: `python --version` (must be ≥ 3.10).

### Webview panel is blank
- Run `npm run build:webview` to ensure `webview/dist/main.js` exists.
- Reload the Extension Development Host window (`Ctrl+R`).

### PowerShell execution policy error
If you see an error running `.\venv\Scripts\Activate.ps1`:
```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

---

## 📦 Summary — Quick Start Checklist

```
☐ 1. ollama pull qwen2.5-coder:7b        (one-time setup)
☐ 2. ollama serve                         (keep running)
☐ 3. cd backend && pip install -r requirements.txt
☐ 4. uvicorn main:app --reload --port 8000
☐ 5. cd ai-ide-extension && npm install
☐ 6. npm run compile && npm run build:webview
☐ 7. Press F5 in VSCode → Extension Development Host opens
☐ 8. Click the Helix icon (🧬) in the sidebar → Start chatting!
```
