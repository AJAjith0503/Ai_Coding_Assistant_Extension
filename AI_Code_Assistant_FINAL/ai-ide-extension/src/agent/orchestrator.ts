import * as vscode from 'vscode';
import { plannerAgent, isValidPlan, AgentStep } from './planner';
import { executorAgent } from './executor';
import { debuggerAgent, classifyError, getErrorSummary } from './debugger';
import { testerAgent, parseTestOutput } from './tester';
import { reviewFiles } from './reviewer';
import { indexProject } from '../context/indexer';
import { buildPatchFromPlan } from '../tools/patch';
import { loadProjectFiles } from '../context/loader';

// ─── Types ────────────────────────────────────────────────────────────────────

export type AgentEvent =
  | { type: 'token';   data: string }
  | { type: 'log';     data: string }
  | { type: 'plan';    data: AgentStep[] }
  | { type: 'patch';   data: Array<{ path: string; content: string; isModification?: boolean; originalContent?: string | null }> }
  | { type: 'review';  data: { file: string; verdict: string; issues: string[]; summary: string } }
  | { type: 'tests';   data: { passed: number; failed: number; total: number; failures: string[] } }
  | { type: 'error';   data: string }
  | { type: 'done';    data: string };

// ─── Execution resume gate (for patch approval flow) ─────────────────────────

export let resumeExecution: (() => void) | null = null;

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_RETRIES   = 3;
const ALLOWED_ACTIONS = new Set(['create_file', 'modify_file', 'run_command', 'run_test']);

// ─── Utility: normalize legacy step shapes ────────────────────────────────────

function normalizeStep(step: any): AgentStep {
  if (!step.parameters) { step.parameters = {}; }
  // Flatten top-level shorthand fields
  for (const [from, to] of [['path','path'],['content','content'],['cmd','cmd'],['command','cmd'],['script_path','path']] as const) {
    if (step[from] && !step.parameters[to]) {
      step.parameters[to] = step[from];
      delete step[from];
    }
  }
  // Normalize modify_file -> create_file only when no search/replace present
  if (step.action === 'modify_file' && !step.parameters?.search) {
    step.action = 'create_file';
  }
  return step as AgentStep;
}

// ─── Main streaming orchestrator ──────────────────────────────────────────────

import { generateText, generateTextStream, setActiveModel } from '../llm/ollama';
import { buildClassifierPrompt, buildChatPrompt, buildClarifyPrompt, formatContext, ChatMessage, EditorContext } from './prompts';

export interface AgentSettings {
  fastMode?: boolean;
  model?: string;
  history?: ChatMessage[];
  editorContext?: EditorContext | null;
}

export async function* runAgentStream(
  task: string,
  settings?: AgentSettings
): AsyncGenerator<AgentEvent> {
  const sink = {
    appendLine: (_: string) => { /* no-op */ },
    append:     (_: string) => { /* no-op */ },
  } as vscode.OutputChannel;

  // Set the selected model if passed
  if (settings?.model) {
    setActiveModel(settings.model);
  }

  const fastMode = !!settings?.fastMode;
  const history = settings?.history ?? [];
  const editorCtx = settings?.editorContext ?? null;

  // Fast options for LLM queries to speed up inference
  const llmOpts = fastMode ? { num_predict: 2048, num_ctx: 8192 } : undefined;

  // ── Phase 0: Quick intent check (Chat vs Code vs Clarify) ─────────────
  yield { type: 'log', data: '🧠 Analyzing query...' };
  let intent: 'chat' | 'code' | 'clarify' = 'code';
  try {
    const classificationPrompt = buildClassifierPrompt(task, history);
    const classification = await generateText(classificationPrompt, llmOpts);
    const upper = classification.toUpperCase().trim();
    if (upper.includes('CHAT')) {
      intent = 'chat';
    } else if (upper.includes('CLARIFY')) {
      intent = 'clarify';
    }
  } catch (err) {
    // If classifier fails, default to code planning
  }

  // ── Route 1: Conversational Chat ──────────────────────────────────────
  if (intent === 'chat') {
    yield { type: 'log', data: '💬 Chatting with workspace context...' };
    try {
      const files = loadProjectFiles();
      const fileList = files.map(f => `- ${f.path}`).join('\n');
      const sliceCount = Math.min(files.length, fastMode ? 4 : 8);
      const projectContext = formatContext(files.slice(0, sliceCount));
      
      const combinedContext = `FILES IN WORKSPACE:\n${fileList}\n\nFILE CONTENTS:\n${projectContext}`;
      const prompt = buildChatPrompt(task, combinedContext, history, editorCtx);

      for await (const token of generateTextStream(prompt, llmOpts)) {
        yield { type: 'token', data: token };
      }
      yield { type: 'done', data: 'Done.' };
      return;
    } catch (chatErr: any) {
      yield { type: 'error', data: `Chat failed: ${chatErr.message}` };
      return;
    }
  }

  // ── Route 2: Clarification (ask before acting) ─────────────────────
  if (intent === 'clarify') {
    yield { type: 'log', data: '❓ Request needs clarification...' };
    try {
      const files = loadProjectFiles();
      const fileList = files.map(f => `- ${f.path}`).join('\n');
      const prompt = buildClarifyPrompt(task, fileList, history, editorCtx);

      for await (const token of generateTextStream(prompt, llmOpts)) {
        yield { type: 'token', data: token };
      }
      yield { type: 'done', data: 'Waiting for your response...' };
      return;
    } catch (clarifyErr: any) {
      yield { type: 'error', data: `Clarification failed: ${clarifyErr.message}` };
      return;
    }
  }

  // ── Route 2: Execution Agent (Planning -> Execution -> Debugging) ──────────
  yield { type: 'log', data: '🔍 Indexing workspace...' };
  try {
    await indexProject();
    const files = loadProjectFiles();
    yield { type: 'log', data: `📁 ${files.length} file(s) indexed.` };
  } catch (e: any) {
    yield { type: 'log', data: `⚠ Indexing skipped: ${e.message}` };
  }

  yield { type: 'log', data: '🧠 Planning your task...' };

  let plan: AgentStep[];
  let planAttempts = 0;
  const MAX_PLAN_ATTEMPTS = 3;

  while (true) {
    planAttempts++;
    try {
      const isRetry = planAttempts > 1;
      plan = await plannerAgent(task, {
        strictRetry: isRetry,
        retryReason: isRetry ? 'Previous plan contained invalid or placeholder content.' : undefined,
      });

      if (!isValidPlan(plan)) {
        if (planAttempts >= MAX_PLAN_ATTEMPTS) {
          yield { type: 'error', data: 'Planning failed: plan still invalid after 3 attempts. Please rephrase your task.' };
          return;
        }
        yield { type: 'log', data: `⚠ Plan attempt ${planAttempts} invalid → retrying with stricter prompt...` };
        continue;
      }

      break; // valid plan
    } catch (err: any) {
      if (planAttempts >= MAX_PLAN_ATTEMPTS) {
        yield { type: 'error', data: `Planning failed: ${err.message}` };
        return;
      }
      yield { type: 'log', data: `⚠ Planner error (attempt ${planAttempts}): ${err.message}` };
    }
  }

  yield { type: 'log',  data: `✅ Plan ready — ${plan!.length} step(s).` };
  yield { type: 'plan', data: plan! };

  // ── Phase 2: Patch preview (file creation/modification steps) ─────────────
  const fileSteps = plan!.filter(s =>
    (s.action === 'create_file' || s.action === 'modify_file') && !s.isFix
  );

  if (fileSteps.length > 0) {
    const patches = await buildPatchFromPlan(plan!);
    if (patches.length > 0) {
      yield { type: 'patch', data: patches };
      
      if (fastMode) {
        yield { type: 'log', data: '⚡ Fast Mode active: Automatically applying patches...' };
        // Apply patches immediately
        const { applyPatch } = require('../tools/patch');
        await applyPatch(patches);
      } else {
        yield { type: 'log', data: '⏳ Review the proposed changes. Click Accept/Reject for each file.' };
        // Wait for user to resolve all patches
        await new Promise<void>(resolve => { resumeExecution = resolve; });
        yield { type: 'log', data: '▶ Patch review complete. Continuing execution...' };
      }
    }
  }

  // ── Phase 3: Execute steps ────────────────────────────────────────────────
  yield { type: 'log', data: '⚙ Executing steps...' };

  const steps = [...plan!];
  const errorHistory = new Set<string>();
  let retries = 0;
  const createdFiles: string[] = [];

  for (let i = 0; i < steps.length; i++) {
    const raw = steps[i];
    const step = normalizeStep(raw);

    if (!ALLOWED_ACTIONS.has(step.action)) {
      yield { type: 'log', data: `⏭ Step ${i+1} skipped: unknown action "${step.action}"` };
      continue;
    }

    // File-write steps already applied via patch (unless it's a fix)
    if ((step.action === 'create_file' || step.action === 'modify_file') && !step.isFix) {
      const label = step.parameters?.path ?? '?';
      yield { type: 'log', data: `✔ Step ${i+1}/${steps.length}: ${label} (applied via patch)` };
      if (step.parameters?.path) { createdFiles.push(step.parameters.path); }
      continue;
    }

    // run_test → handled specially
    if (step.action === 'run_test') {
      const cmd = step.parameters?.cmd ?? 'npx jest --no-coverage';
      const label = step.parameters?.framework ?? 'test';
      yield { type: 'log', data: `🧪 Running tests: ${cmd}` };
      const result = await executorAgent({ action: 'run_command', parameters: { cmd } }, sink);

      const summary = parseTestOutput(result.stdout, result.stderr);
      yield { type: 'tests', data: summary };

      if (!result.success || summary.failed > 0) {
        yield { type: 'log', data: `❌ ${summary.failed} test(s) failed.` };
        // Feed test failures into debugger
        if (retries < MAX_RETRIES) {
          const failures = summary.failures.join('\n') || result.stderr;
          yield { type: 'log', data: `🔧 Debugging test failures...` };
          const { fixSteps } = await debuggerAgent({ task, error: failures, step, stdout: result.stdout });
          if (fixSteps.length > 0) {
            steps.splice(i + 1, 0, ...fixSteps);
            yield { type: 'log', data: `✔ Added ${fixSteps.length} fix step(s)` };
            retries++;
          }
        }
      } else {
        yield { type: 'log', data: `✅ Tests passed (${summary.passed}/${summary.total})` };
      }
      continue;
    }

    // Standard step execution
    const label = step.parameters?.path ?? step.parameters?.cmd ?? step.action;
    yield { type: 'log', data: `▶ Step ${i+1}/${steps.length}: ${step.action} → ${label}` };

    const result = await executorAgent(step, sink);

    if (result.success) {
      const preview = result.stdout?.trim().slice(0, 100) ?? '';
      yield { type: 'log', data: `✔ OK${preview ? ': ' + preview : ''}` };

      if (step.action === 'create_file' && step.parameters?.path) {
        createdFiles.push(step.parameters.path);
      }
      continue;
    }

    // ── Step failed ──────────────────────────────────────────────────────────
    const errStr = getErrorSummary(result.stderr || result.error || 'unknown error');
    yield { type: 'log', data: `❌ Step ${i+1} failed: ${errStr.slice(0, 120)}` };

    // Loop protection
    if (errorHistory.has(errStr)) {
      yield { type: 'error', data: 'FATAL: Same error repeated — aborting to prevent infinite loop.' };
      return;
    }
    errorHistory.add(errStr);

    if (retries >= MAX_RETRIES) {
      yield { type: 'log', data: `⚠ Max retries (${MAX_RETRIES}) reached. Skipping self-healing.` };
      break;
    }

    retries++;
    const errorType = classifyError(errStr);
    yield { type: 'log', data: `🔧 Debugging (${errorType})...` };

    try {
      const { fixSteps } = await debuggerAgent({ task, error: errStr, step, stdout: result.stdout });
      if (fixSteps.length > 0) {
        steps.splice(i + 1, 0, ...fixSteps);
        yield { type: 'log', data: `✔ Queued ${fixSteps.length} fix step(s)` };
      } else {
        yield { type: 'log', data: `⚠ Debugger found no fix. Continuing...` };
      }
    } catch (debugErr: any) {
      yield { type: 'log', data: `⚠ Debugger error: ${debugErr.message}` };
    }
  }

  // ── Phase 4: Code Review ──────────────────────────────────────────────────
  if (createdFiles.length > 0 && !fastMode) {
    yield { type: 'log', data: `🔎 Reviewing ${createdFiles.length} generated file(s)...` };

    const projectFiles = loadProjectFiles();
    const filesToReview = projectFiles.filter(f => createdFiles.includes(f.path));

    if (filesToReview.length > 0) {
      const reviews = await reviewFiles(task, filesToReview);
      for (const [file, review] of reviews) {
        yield {
          type: 'review',
          data: { file, verdict: review.verdict, issues: review.issues, summary: review.summary }
        };
        if (review.verdict === 'NEEDS_FIX' && review.issues.length > 0) {
          yield { type: 'log', data: `⚠ Review issues in ${file}: ${review.issues.slice(0,2).join('; ')}` };
        } else {
          yield { type: 'log', data: `✅ ${file}: APPROVED — ${review.summary}` };
        }
      }
    }
  }

  yield { type: 'done', data: '🎉 Agent completed successfully!' };
}

// ─── Non-streaming version (for ai.runAgent command) ─────────────────────────

export async function runAgent(task: string, output: vscode.OutputChannel): Promise<void> {
  for await (const event of runAgentStream(task)) {
    if (event.type === 'log' || event.type === 'error' || event.type === 'done') {
      output.appendLine(event.data);
    } else if (event.type === 'plan') {
      output.appendLine(`PLAN:\n${JSON.stringify(event.data, null, 2)}`);
    }
  }
}
