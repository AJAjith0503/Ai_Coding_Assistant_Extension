import { generateText } from '../llm/ollama';
import { safeParse } from './planner';
import { buildTesterPrompt, formatContext } from './prompts';
import { loadProjectFiles } from '../context/loader';
import { searchContext } from '../context/search';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

// ─── Framework Detection ──────────────────────────────────────────────────────

export type TestFramework = 'jest' | 'vitest' | 'mocha' | 'pytest' | 'node';

export function detectTestFramework(projectFiles: { path: string; content: string }[]): TestFramework {
  for (const f of projectFiles) {
    if (f.path === 'package.json') {
      const deps = f.content;
      if (deps.includes('"jest"'))   { return 'jest'; }
      if (deps.includes('"vitest"')) { return 'vitest'; }
      if (deps.includes('"mocha"'))  { return 'mocha'; }
    }
    if (f.path.endsWith('.py')) { return 'pytest'; }
  }
  return 'jest'; // default
}

function getFileContent(filePath: string): string {
  try {
    const workspace = vscode.workspace.workspaceFolders?.[0];
    if (!workspace) { return ''; }
    const fullPath = path.join(workspace.uri.fsPath, filePath);
    if (fs.existsSync(fullPath)) {
      return fs.readFileSync(fullPath, 'utf-8').slice(0, 6000);
    }
  } catch { /* ignore */ }
  return '';
}

// ─── Tester Agent ─────────────────────────────────────────────────────────────

export interface TesterInput {
  task: string;
  filesToTest: string[];  // relative paths of files to test
}

export interface TesterResult {
  testSteps: any[];
  framework: TestFramework;
}

export async function testerAgent(input: TesterInput): Promise<TesterResult> {
  const files = loadProjectFiles();
  const framework = detectTestFramework(files);

  const allSteps: any[] = [];

  for (const filePath of input.filesToTest) {
    // Skip files that are already test files
    if (filePath.includes('.test.') || filePath.includes('.spec.') || filePath.includes('_test.')) {
      continue;
    }

    const fileContent = getFileContent(filePath);
    if (!fileContent) { continue; }

    const relevant = await searchContext(`test ${filePath} ${input.task}`, files);
    const projectContext = formatContext(relevant);

    const prompt = buildTesterPrompt(input.task, filePath, fileContent, framework);

    try {
      const response = await generateText(prompt);
      const parsed = safeParse(response);
      if (Array.isArray(parsed)) {
        parsed.forEach((s: any) => { s.isFix = false; });
        allSteps.push(...parsed);
      }
    } catch {
      // If test generation fails, generate a basic run step
      allSteps.push({
        action: 'run_command',
        parameters: {
          cmd: framework === 'pytest'
            ? 'python -m pytest -v'
            : `npx ${framework} --no-coverage`
        }
      });
    }
  }

  return { testSteps: allSteps, framework };
}

// ─── Parse test output ────────────────────────────────────────────────────────

export interface TestSummary {
  passed: number;
  failed: number;
  total: number;
  failures: string[];
}

export function parseTestOutput(stdout: string, stderr: string): TestSummary {
  const output = stdout + '\n' + stderr;
  const failures: string[] = [];
  let passed = 0;
  let failed = 0;

  // Jest/Vitest pattern
  const jestMatch = output.match(/(\d+) passed/);
  const jestFail  = output.match(/(\d+) failed/);
  if (jestMatch)   { passed = parseInt(jestMatch[1]); }
  if (jestFail)    { failed = parseInt(jestFail[1]); }

  // Pytest pattern
  const pytestMatch = output.match(/(\d+) passed(?:, (\d+) failed)?/);
  if (pytestMatch) {
    passed = parseInt(pytestMatch[1]);
    failed = pytestMatch[2] ? parseInt(pytestMatch[2]) : 0;
  }

  // Extract failure names
  const failLines = output.split('\n').filter(l =>
    l.includes('FAIL ') || l.includes('✕') || l.includes('× ') || l.includes('FAILED ')
  );
  failures.push(...failLines.slice(0, 5).map(l => l.trim()));

  return { passed, failed, total: passed + failed, failures };
}
