import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

function getWorkspaceRoot(): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder) {
    return folder.uri.fsPath;
  }

  const editor = vscode.window.activeTextEditor;
  if (editor) {
    return path.dirname(editor.document.uri.fsPath);
  }

  throw new Error('Please open a folder or file in VS Code before using this command.');
}

function resolvePath(relativePath: string): string {
  const root = getWorkspaceRoot();
  const normalized = path.normalize(relativePath);
  const absolutePath = path.resolve(root, normalized);
  if (vscode.workspace.workspaceFolders?.[0]) {
    const workspaceRoot = vscode.workspace.workspaceFolders[0].uri.fsPath;
    if (!absolutePath.startsWith(workspaceRoot)) {
      throw new Error('Path must be inside the current workspace.');
    }
  }
  return absolutePath;
}

export async function createFile(filePath: string, content: string): Promise<string> {
  const absolutePath = resolvePath(filePath);
  await fs.promises.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.promises.writeFile(absolutePath, content, 'utf8');
  return absolutePath;
}

export function createOrUpdateFile(filePath: string, content: string): string {
  const workspace = vscode.workspace.workspaceFolders;
  if (!workspace) throw new Error("No workspace");

  const base = workspace[0].uri.fsPath;
  const fullPath = path.join(base, filePath);

  if (fs.existsSync(fullPath)) {
    console.log("Updating existing file:", filePath);
  } else {
    console.log("Creating new file:", filePath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  }

  fs.writeFileSync(fullPath, content, "utf-8");
  return fullPath;
}

export async function readFile(filePath: string): Promise<string> {
  const absolutePath = resolvePath(filePath);
  return await fs.promises.readFile(absolutePath, 'utf8');
}
