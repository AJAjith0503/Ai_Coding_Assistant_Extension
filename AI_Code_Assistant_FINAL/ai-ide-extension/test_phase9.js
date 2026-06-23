const path = require('path');
const fs = require('fs');
const Module = require('module');

// ── Isolated sandbox workspace ────────────────────────────────────────────────
// CRITICAL: workspace must point to testapp/ NOT the extension root.
// This ensures the loader only indexes utils.js — no TS source pollution.
const SANDBOX = path.resolve(__dirname, 'testapp');

// 1. Mock the VS Code API
const mockVscode = {
  window: {
    createOutputChannel: () => ({
      appendLine: (msg) => console.log('[OUTPUT]', msg),
      append:     (msg) => process.stdout.write(String(msg)),
      show:       ()    => {},
      dispose:    ()    => {},
    }),
    activeTextEditor: null,
    showInputBox:           async () => '',
    showInformationMessage: async (msg) => console.log('[INFO]', msg),
    showErrorMessage:       async (msg) => console.error('[ERROR]', msg),
  },
  workspace: {
    workspaceFolders: [
      { uri: { fsPath: SANDBOX } }
    ],
  },
  commands: {
    registerCommand: () => ({ dispose: () => {} }),
  },
};

// Intercept require('vscode') → mock
const originalRequire = Module.prototype.require;
Module.prototype.require = function (request) {
  if (request === 'vscode') { return mockVscode; }
  return originalRequire.apply(this, arguments);
};

// ── Checkpoint helpers ────────────────────────────────────────────────────────
let checkpoints = { retrieval: false, requireUtils: false, noRecreate: false, output: false };

const origLog = console.log.bind(console);
console.log = (...args) => {
  const line = args.join(' ');

  // Checkpoint 1: FILE: utils.js appears in CTX log
  if (line.includes('CTX:') && line.includes('utils.js')) {
    checkpoints.retrieval = true;
    origLog('\n✅ CHECK 1 PASS — utils.js retrieved from RAG context\n');
  }

  // Checkpoint 2: plan contains require('./utils')
  if ((line.includes("require('./utils')") || line.includes('require("./utils")')) &&
       line.includes('PLAN:')) {
    checkpoints.requireUtils = true;
    origLog('\n✅ CHECK 2 PASS — Plan contains require(\'./utils\')\n');
  }

  // Checkpoint 3: plan does NOT re-define getMessage
  if (line.includes('PLAN:') && !line.includes('function getMessage')) {
    checkpoints.noRecreate = true;
    origLog('\n✅ CHECK 3 PASS — getMessage() not redefined in plan\n');
  }

  origLog(...args);
};

// ── Validate server output ────────────────────────────────────────────────────
async function verifyServer() {
  // Poll /new-route then / for up to 8 seconds
  for (let i = 0; i < 16; i++) {
    for (const endpoint of ['/new-route', '/']) {
      try {
        const res = await fetch(`http://localhost:3000${endpoint}`);
        const body = await res.text();
        origLog(`\n[SERVER RESPONSE from ${endpoint}]`, body.trim());
        if (body.includes('REAL UTILS MESSAGE')) {
          checkpoints.output = true;
          origLog('\n✅ CHECK 4 PASS — Server returned: REAL UTILS MESSAGE\n');
          return;
        }
      } catch (_) {}
    }
    await new Promise(r => setTimeout(r, 500));
  }
  origLog('\n❌ CHECK 4 FAIL — Server did not return REAL UTILS MESSAGE on port 3000\n');
}

// ── Print final Phase 9 report ───────────────────────────────────────────────
function printReport() {
  origLog('\n══════════════════════════════════════════');
  origLog('         PHASE 9 VALIDATION REPORT');
  origLog('══════════════════════════════════════════');
  origLog(`✔ Check 1 (Retrieval)     : ${checkpoints.retrieval   ? 'PASS' : 'FAIL'}`);
  origLog(`✔ Check 2 (require utils) : ${checkpoints.requireUtils ? 'PASS' : 'FAIL'}`);
  origLog(`✔ Check 3 (No re-define)  : ${checkpoints.noRecreate  ? 'PASS' : 'FAIL'}`);
  origLog(`✔ Check 4 (Output)        : ${checkpoints.output       ? 'PASS' : 'FAIL'}`);
  origLog('══════════════════════════════════════════');
  const passed = Object.values(checkpoints).filter(Boolean).length;
  if (passed === 4) {
    origLog('🎉 PHASE 9 = SUCCESS — All 4 checkpoints passed!');
  } else {
    origLog(`⚠  PHASE 9 = INCOMPLETE — ${passed}/4 checkpoints passed`);
  }
  origLog('══════════════════════════════════════════\n');
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function runTest() {
  origLog('--- STARTING PHASE 9 DEFINITIVE TEST ---');
  origLog('Sandbox workspace:', SANDBOX);
  origLog('Files in sandbox:', fs.readdirSync(SANDBOX));

  const { runAgent } = require('./out/agent/orchestrator');
  const output = mockVscode.window.createOutputChannel();

  try {
    await runAgent(
      'create an express server in app.js with a GET route at /new-route that calls getMessage() from utils and sends the result, then run it on port 3000',
      output
    );
    origLog('--- AGENT RUN FINISHED ---');
  } catch (err) {
    origLog('--- AGENT THREW ERROR ---', err.message);
  }

  // Give server 2s to start
  await new Promise(r => setTimeout(r, 2000));
  await verifyServer();
  printReport();
  process.exit(0);
}

runTest();
