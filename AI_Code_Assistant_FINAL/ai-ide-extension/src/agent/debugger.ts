import { generateText } from '../llm/ollama';
import { safeParse } from './planner';
import { buildDebuggerPrompt, formatContext } from './prompts';
import { loadProjectFiles } from '../context/loader';
import { searchContext } from '../context/search';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

// ─── Error Classifier ─────────────────────────────────────────────────────────

export type ErrorType =
  | 'syntax'
  | 'import'
  | 'name'
  | 'runtime'
  | 'empty_output'
  | 'type'
  | 'unknown';

export function classifyError(stderr: string): ErrorType {
  if (!stderr) { return 'empty_output'; }
  const s = stderr.toLowerCase();
  if (s.includes('syntaxerror') || s.includes('unexpected token') || s.includes('unexpected end')) { return 'syntax'; }
  if (s.includes('cannot find module') || s.includes('modulenotfounderror') || s.includes('importerror')) { return 'import'; }
  if (s.includes('nameerror') || s.includes('is not defined') || s.includes('referenceerror')) { return 'name'; }
  if (s.includes('typeerror')) { return 'type'; }
  if (s.includes('error') || s.includes('exception') || s.includes('failed')) { return 'runtime'; }
  return 'unknown';
}

export function getErrorSummary(stderr: string): string {
  return stderr.split('\n').slice(0, 6).join('\n').trim();
}

// ─── Read failing file content for context ────────────────────────────────────

function readFailingFileContent(step: any): string {
  try {
    const workspace = vscode.workspace.workspaceFolders?.[0];
    if (!workspace) { return ''; }
    const filePath = step?.parameters?.path;
    if (!filePath) { return ''; }
    const fullPath = path.join(workspace.uri.fsPath, filePath);
    if (fs.existsSync(fullPath)) {
      return fs.readFileSync(fullPath, 'utf-8').slice(0, 3000);
    }
  } catch { /* ignore */ }
  return '';
}

// ─── Debugger Agent ───────────────────────────────────────────────────────────

export interface DebuggerInput {
  task: string;
  error: string;
  step: any;
  stdout?: string;
}

export interface DebuggerResult {
  errorType: ErrorType;
  fixSteps: any[];
}

export async function debuggerAgent(input: DebuggerInput): Promise<DebuggerResult> {
  const errorType = classifyError(input.error);
  const errorSummary = getErrorSummary(input.error);
  const failingCode = readFailingFileContent(input.step);

  // Gather relevant context
  const files = loadProjectFiles();
  const relevant = await searchContext(`${input.error} ${input.task}`, files);
  const projectContext = formatContext(relevant);

  const prompt = buildDebuggerPrompt(
    input.task,
    input.step,
    errorSummary,
    failingCode,
    projectContext
  );

  try {
    const response = await generateText(prompt);
    const parsed = safeParse(response);
    const fixSteps = Array.isArray(parsed) ? parsed : [];

    // Mark all fix steps
    fixSteps.forEach((s: any) => { s.isFix = true; });

    return { errorType, fixSteps };
  } catch (err: any) {
    // If debugger itself fails, try a simple auto-fix for known errors
    const autoFix = tryAutoFix(input.step, input.error, errorType);
    return { errorType, fixSteps: autoFix };
  }
}

// ─── Auto-fix for common errors (no LLM needed) ───────────────────────────────

function tryAutoFix(step: any, error: string, errorType: ErrorType): any[] {
  // Auto-install missing npm package
  if (errorType === 'import') {
    const match = error.match(/Cannot find module '([^']+)'/);
    if (match) {
      const pkg = match[1];
      if (!pkg.startsWith('.') && !/^[A-Z]:/.test(pkg)) {
        return [{
          action: 'run_command',
          isFix: true,
          parameters: { cmd: `npm install ${pkg}` }
        }];
      }
    }

    // Python missing module
    const pyMatch = error.match(/No module named '([^']+)'/);
    if (pyMatch) {
      return [{
        action: 'run_command',
        isFix: true,
        parameters: { cmd: `pip install ${pyMatch[1]}` }
      }];
    }
  }

  return [];
}
