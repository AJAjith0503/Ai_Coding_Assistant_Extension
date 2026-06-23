<div align="center">
  <img src="images/helix-logo.png" alt="Helix Logo" width="150"/>
</div>

# Helix — Autonomous Multi-Agent Coding Engine

A powerful VS Code extension that integrates a local LLM (via Ollama API) to provide autonomous AI-powered code planning, generation, testing, debugging, and review — all from a sidebar chat panel.

---

## Prerequisites

- [Visual Studio Code](https://code.visualstudio.com/) ≥ 1.80.0
- [Ollama](https://ollama.ai/) installed and running locally
- Pull the required model: `ollama pull qwen2.5-coder:7b`

## Installation

1. Clone or download this project.
2. Open the `ai-ide-extension` folder in VS Code.
3. Run `npm install` in the terminal.
4. Compile TypeScript: `npm run compile`.
5. Build the webview: `npm run build:webview`.
6. Press **F5** → Extension Development Host opens with Helix active.

---

## Features

### Core Intelligence

| Feature | Description |
|---|---|
| **Tri-State Intent Classification** | Every message is classified as `CHAT`, `CODE`, or `CLARIFY` — Helix routes to the right handler automatically |
| **Multi-Agent Pipeline** | 5 specialized agents: Planner → Executor → Debugger → Tester → Reviewer |
| **Conversation Memory** | Full multi-turn context — "now change the color to blue" works as a follow-up |
| **Active Editor Awareness** | Helix sees your current file, cursor position, selected text, and language |
| **Clarification Mode** | Vague queries trigger clarifying questions instead of blind execution |
| **Self-Healing Debugger** | On failure, classifies errors and injects fix steps (max 3 retries) |
| **Auto-Fix** | Missing npm/pip packages are auto-installed without LLM intervention |

### Code Generation & Editing

| Feature | Description |
|---|---|
| **Intelligent Planning** | Decomposes tasks into ordered steps: `create_file`, `modify_file`, `run_command`, `run_test` |
| **Plan Validation** | Plans are checked against a placeholder blocklist (`// TODO`, `// implement this`) — invalid plans auto-retry |
| **Visual Diff Preview** | Line-by-line red/green diffs shown before any file changes |
| **Per-File Approval** | Accept ✓ or Reject ✗ each file individually, or use Accept All / Reject All |
| **Undo / Redo** | Every accepted patch is tracked — Undo restores old content, Redo re-applies |
| **Fast Mode** | Toggle to skip all approvals, use smaller context, and auto-apply everything |
| **Protected Files** | Files under `src/`, `.ts` files, and `test_phase9.js` cannot be overwritten by the agent |
| **Blocked Commands** | `express-generator`, `npx create`, global installs, and shell redirects are blocked |

### Testing & Quality

| Feature | Description |
|---|---|
| **Test Framework Detection** | Auto-detects Jest, Vitest, Mocha (from `package.json`) and Pytest (from `.py` files) |
| **Test Generation** | LLM writes comprehensive unit tests — happy path, edge cases, error handling |
| **Test Output Parsing** | Pass/fail counts extracted from Jest, Vitest, and Pytest output formats |
| **5-Point Code Review** | Security, Logic Errors, Error Handling, Code Quality, and Correctness audit |
| **Per-File Verdicts** | Each file reviewed gets `APPROVED` or `NEEDS_FIX` with specific issues listed |

### LLM & Context

| Feature | Description |
|---|---|
| **Local-First (Ollama)** | 100% offline — no internet, no API keys, no cloud dependency |
| **3 Selectable Models** | `qwen2.5-coder:7b` (default), `deepseek-coder:6.7b`, `llama3.2:1b` — switchable via UI dropdown |
| **Streaming Tokens** | Token-by-token generation with blinking cursor indicator |
| **RAG Context Engine** | Workspace files indexed and searched for relevant context injection |
| **Smart File Loading** | Only loads relevant files (keyword + path matching), not everything |
| **Tuned Parameters** | `temperature: 0.15`, `top_p: 0.9`, `repeat_penalty: 1.1` for deterministic code output |

### User Interface

| Feature | Description |
|---|---|
| **Chat Bubbles** | User messages (right, blue) and assistant messages (left, dark) in a scrollable thread |
| **SVG Icon System** | Lucide-style inline SVG icons — no emojis, professional look |
| **Dual Tabs** | Chat tab (conversation + patches + reviews) and Console tab (pipeline logs) |
| **Turn Counter** | Badge showing number of conversation turns in header |
| **Clear Chat** | Button to reset conversation history and all state |
| **Markdown Rendering** | Headers, code blocks (with Copy button + language label), bullets, inline formatting |
| **Plan Card** | Visual step-by-step execution plan with color-coded indicators |
| **Test Card** | Pass/fail counts with individual failure details |
| **Review Cards** | Per-file review verdicts with issue lists |
| **Auto-Scroll** | Chat and console auto-scroll to latest content |

---

## Behaviors

### How Helix Routes Your Messages

```
User Input
    │
    ▼
┌─────────────┐
│  Classifier  │ ← Uses conversation history for context
└──────┬──────┘
       │
  ┌────┼────┐
  ▼    ▼    ▼
CHAT  CODE  CLARIFY
  │    │      │
  │    │      └─→ Streams 1-2 clarifying questions
  │    │
  │    └─→ Plan → Patch Preview → Execute → Debug → Test → Review
  │
  └─→ Streams conversational response with workspace context
```

### Message Classification Rules

| User Says | Classification | Behavior |
|---|---|---|
| "Hello" / "How are you?" | `CHAT` | Streams a friendly response |
| "What does this function do?" | `CHAT` | Reads active editor context + workspace files, explains code |
| "Create a login form" | `CODE` | Launches the full 5-phase pipeline |
| "Fix the bug in app.js" | `CODE` | Plans modification steps, shows diffs |
| "Make it better" / "Fix it" | `CLARIFY` | Asks "Which file? What specifically should I improve?" |
| "Change the color" (after previous task) | `CHAT`/`CODE` | Uses conversation history to understand context |

### Conversation Memory Behavior

- **Accumulates history** across messages within the same session
- **Last 6 turns** (12 messages) are injected into every prompt
- **History is included in classification** — so follow-ups are understood
- **Clear Chat** button resets all history and state
- **Input clears after send** — like a real chat application
- **Session-scoped** — history resets when the extension reloads

### Active Editor Awareness

When you send a message, Helix automatically captures:
- **File name** and **language** of your active editor
- **Cursor line** position
- **Selected text** (if any)
- **File content** (up to 4KB of the active document)

This means:
- "Explain this function" → Helix reads the file you're looking at
- Select code → "Refactor this" → Helix knows exactly what code you mean
- "Add a test for this" → Helix sees your cursor position and the surrounding code

### Fast Mode vs Normal Mode

| Behavior | Normal | Fast Mode |
|---|---|---|
| Patch approval | Manual per-file | Auto-applied |
| Code review | Full 5-point review | Skipped |
| Context files loaded | 8 files | 4 files |
| LLM token limit | 8192 predict / 16384 ctx | 2048 predict / 8192 ctx |
| Speed | Thorough | 2-3x faster |

### Self-Healing Pipeline

When a step fails during execution:

1. **Error Classification** — categorized as: `syntax`, `import`, `name`, `runtime`, `type`, or `empty_output`
2. **Auto-Fix Check** — missing packages trigger `npm install` or `pip install` automatically
3. **LLM Debugger** — if auto-fix doesn't apply, the debugger agent analyzes the error and generates fix steps
4. **Loop Protection** — same error can't repeat (tracked in `errorHistory`), max 3 retries
5. **Graceful Failure** — if all retries exhausted, reports the error and continues

### Execution Safety

| Protection | Details |
|---|---|
| **Blocked commands** | `express-generator`, `npx create`, scaffold tools, global installs, shell redirects (`>`, `>>`) |
| **Protected files** | `src/` directory files, `.ts` files, `test_phase9.js` — cannot be overwritten by the agent |
| **Step validation** | Missing required parameters (e.g., `path` or `cmd`) are rejected before execution |
| **Auto package.json** | If `npm install` runs without a `package.json`, one is auto-created |
| **Timeout** | 20-minute timeout on LLM calls for complex tasks |

---

## Commands

| Command | Shortcut | Description |
|---|---|---|
| `Helix: Open Chat Panel` | — | Opens the Helix sidebar chat |
| `Helix: Ask` | `Ctrl+R` | Quick question — response inserted at cursor |
| `Helix: Run Agent` | — | Full agentic pipeline via command palette |

---

## Project Structure

```
ai-ide-extension/
├── src/
│   ├── extension.ts          ← Entry point, WebviewViewProvider, message handler
│   ├── llm/
│   │   ├── ollama.ts         ← Ollama API client (streaming + non-streaming)
│   │   └── embeddings.ts     ← Ollama embeddings API
│   ├── agent/
│   │   ├── orchestrator.ts   ← Main pipeline: classify → route → execute
│   │   ├── prompts.ts        ← All prompt templates (classifier, chat, clarify, plan, review)
│   │   ├── planner.ts        ← Task decomposition + validation
│   │   ├── executor.ts       ← Step execution with safety checks
│   │   ├── debugger.ts       ← Error classification + auto-fix
│   │   ├── tester.ts         ← Test generation + output parsing
│   │   └── reviewer.ts       ← 5-point code review
│   ├── context/
│   │   ├── loader.ts         ← Recursive workspace file scanner
│   │   ├── search.ts         ← Keyword-based relevance matching
│   │   └── indexer.ts        ← Project-level indexing
│   └── tools/
│       ├── patch.ts          ← Diff generation, WorkspaceEdit API, undo/redo
│       ├── file.ts           ← File creation utilities
│       └── terminal.ts       ← Command execution
├── webview/
│   ├── main.tsx              ← React chat UI (bubbles, diffs, plan cards, icons)
│   └── dist/
│       ├── main.js           ← Bundled webview (esbuild)
│       └── style.css         ← Webview styles + animations
├── package.json              ← Extension manifest
└── tsconfig.json             ← TypeScript config
```