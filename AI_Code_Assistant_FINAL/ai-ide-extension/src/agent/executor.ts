import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { createOrUpdateFile } from '../tools/file';
import { runCommand } from '../tools/terminal';

export interface ActionStep {
  action: string;
  parameters?: {
    path?: string;
    content?: string;
    cmd?: string;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface ExecutionResult {
  success: boolean;
  stdout: string;
  stderr: string;
  error?: string;
}

function normalizeStep(step: any): any {
  if (!step.parameters) {
    step.parameters = {};
  }
  if (step.path) {
    step.parameters.path = step.path;
    delete step.path;
  }
  if (step.content) {
    step.parameters.content = step.content;
    delete step.content;
  }
  if (step.cmd) {
    step.parameters.cmd = step.cmd;
    delete step.cmd;
  }
  if (step.script_path) {
    step.parameters.path = step.script_path;
    delete step.script_path;
  }
  if (step.command) {
    step.parameters.cmd = step.command;
    delete step.command;
  }
  if (step.parameters.command) {
    step.parameters.cmd = step.parameters.command;
    delete step.parameters.command;
  }
  if (step.parameters.file_path) {
    step.parameters.path = step.parameters.file_path;
    delete step.parameters.file_path;
  }
  if (step.parameters?.path?.includes(':')) {
    step.parameters.path = path.basename(step.parameters.path);
  }
  return step;
}

function validateStep(step: any): void {
  if (step.action === 'run_command' && !step.parameters?.cmd) {
    throw new Error('Invalid run_command: missing cmd parameter');
  }
  if (step.action === 'create_file' && !step.parameters?.path) {
    throw new Error('Invalid create_file: missing path parameter');
  }
}

const BLOCKED_COMMANDS = [
  'express-generator',
  'npx create ',
  'npx -y create ',
  'scaffold',
  'install -g',
  'install --global',
];

function isBlockedCommand(cmd: string): boolean {
  if (cmd.includes('echo') && (cmd.includes('>>') || cmd.includes('>'))) {
    return true;
  }
  return BLOCKED_COMMANDS.some(b => cmd.toLowerCase().includes(b.toLowerCase()));
}

const PROTECTED_PATH_PATTERNS = [
  /^src[\\/]/,
  /\.ts$/,
  /test_phase9\.js$/,
];

function isProtectedPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return PROTECTED_PATH_PATTERNS.some(p => p.test(normalized));
}

export async function executorAgent(
  rawStep: any,
  output: vscode.OutputChannel
): Promise<ExecutionResult> {
  const step = normalizeStep(rawStep);

  try {
    validateStep(step);
  } catch (err: any) {
    output.appendLine(`❌ Step rejected by validator: ${err.message}`);
    return { success: false, stdout: '', stderr: err.message, error: err.message };
  }

  if (step.action === 'run_command' && isBlockedCommand(step.parameters.cmd)) {
    const msg = `❌ Blocked irrelevant command: ${step.parameters.cmd}`;
    output.appendLine(msg);
    return { success: false, stdout: '', stderr: msg, error: msg };
  }

  switch (step.action) {
    case 'create_file': {
      const filePath = step.parameters?.path;
      const content = step.parameters?.content ?? '';

      if (isProtectedPath(filePath)) {
        const msg = `❌ BLOCKED: LLM attempted to overwrite protected file: ${filePath}`;
        output.appendLine(msg);
        return { success: false, stdout: '', stderr: msg, error: msg };
      }

      try {
        const fullPath = createOrUpdateFile(filePath, content);
        output.appendLine(`Created/Updated file: ${fullPath}`);
        return { success: true, stdout: 'file written', stderr: '' };
      } catch (err: any) {
        return { success: false, stdout: '', stderr: err.message, error: err.message };
      }
    }

    case 'run_command': {
      const cmd = step.parameters.cmd;
      const workspace = vscode.workspace.workspaceFolders;

      if (workspace && cmd.startsWith('npm install')) {
        const cwd = workspace[0].uri.fsPath;
        const pkgPath = path.join(cwd, 'package.json');
        if (!fs.existsSync(pkgPath)) {
          output.appendLine('Auto-creating missing package.json for npm install');
          fs.writeFileSync(pkgPath, JSON.stringify({ name: 'app', version: '1.0.0', dependencies: {} }, null, 2));
        }
      }

      output.appendLine(`Running command: ${cmd}`);
      output.appendLine('');

      const result = await runCommand(cmd, (data) => {
        output.append(data);
      });

      const stdoutStr = result.stdout ? result.stdout.trim() : '';
      const stderrStr = result.stderr ? result.stderr.trim() : '';

      if (!result.success) {
        if (!stdoutStr && !stderrStr) {
          result.error = "No execution output → likely incomplete script";
          result.stderr = "No execution output → likely incomplete script";
        }
      }

      output.appendLine('');
      output.appendLine('RESULT (Full):');
      output.appendLine(result.stdout);

      if (result.stderr && !result.stdout.includes(result.stderr)) {
        output.appendLine('STDERR:');
        output.appendLine(result.stderr);
      }

      return result;
    }

    default:
      return { success: false, stdout: '', stderr: `Invalid action: ${step.action}` };
  }
}