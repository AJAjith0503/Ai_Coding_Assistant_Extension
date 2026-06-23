import * as vscode from 'vscode';
import * as path from 'path';

export interface PatchItem {
  path: string;
  content: string;
  isModification?: boolean;
  originalContent?: string | null; // Track old content for Undo/Redo
}

/** Extracts create_file and modify_file steps from a plan into patch items with visual preview. */
export async function buildPatchFromPlan(plan: any[]): Promise<PatchItem[]> {
  if (!Array.isArray(plan)) { return []; }
  
  const workspace = vscode.workspace.workspaceFolders?.[0];
  const patches: PatchItem[] = [];

  for (const step of plan) {
    if (step.action === 'create_file' && step.parameters?.path && typeof step.parameters.content === 'string') {
      const filePath = step.parameters.path;
      const newContent = step.parameters.content;
      
      let oldContent: string | null = null;
      if (workspace) {
        const fullPath = path.join(workspace.uri.fsPath, filePath);
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(fullPath));
          oldContent = doc.getText();
        } catch {
          // File does not exist yet
          oldContent = null;
        }
      }

      patches.push({
        path: filePath,
        content: newContent,
        isModification: oldContent !== null,
        originalContent: oldContent
      });
    }

    if (step.action === 'modify_file' && step.parameters?.path && typeof step.parameters.search === 'string' && typeof step.parameters.replace === 'string') {
      if (!workspace) continue;

      const filePath = step.parameters.path;
      const searchStr = step.parameters.search;
      const replaceStr = step.parameters.replace;
      const fullPath = path.join(workspace.uri.fsPath, filePath);

      let fileContent = "";
      try {
        const uri = vscode.Uri.file(fullPath);
        const doc = await vscode.workspace.openTextDocument(uri);
        fileContent = doc.getText();
      } catch {
        // file doesn't exist, skip
        continue;
      }

      // 1. Exact match replacement
      if (fileContent.includes(searchStr)) {
        const newContent = fileContent.replace(searchStr, replaceStr);
        patches.push({
          path: filePath,
          content: newContent,
          isModification: true,
          originalContent: fileContent
        });
      } else {
        // 2. Normalized whitespace / Indentation fallback matching
        const escaped = searchStr.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regexStr = escaped.replace(/\s+/g, '\\s+');
        const regex = new RegExp(regexStr, 'g');

        if (regex.test(fileContent)) {
          const newContent = fileContent.replace(regex, replaceStr);
          patches.push({
            path: filePath,
            content: newContent,
            isModification: true,
            originalContent: fileContent
          });
        } else {
          console.warn(`Search block not found in file: ${filePath}`);
        }
      }
    }
  }

  return patches;
}

/** Applies patch items to the workspace using VS Code's WorkspaceEdit API. */
export async function applyPatch(patches: PatchItem[]): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0];
  if (!workspace) { throw new Error('No workspace folder open.'); }

  const edit = new vscode.WorkspaceEdit();

  for (const patch of patches) {
    const fullPath = path.join(workspace.uri.fsPath, patch.path);
    const uri = vscode.Uri.file(fullPath);

    let docExists = false;
    try {
      await vscode.workspace.openTextDocument(uri);
      docExists = true;
    } catch { /* file doesn't exist yet */ }

    if (docExists) {
      const doc = await vscode.workspace.openTextDocument(uri);
      const full = new vscode.Range(
        doc.positionAt(0),
        doc.positionAt(doc.getText().length)
      );
      edit.replace(uri, full, patch.content);
    } else {
      edit.createFile(uri, { overwrite: true, ignoreIfExists: false });
      edit.insert(uri, new vscode.Position(0, 0), patch.content);
    }
  }

  const ok = await vscode.workspace.applyEdit(edit);
  if (!ok) { throw new Error('WorkspaceEdit was rejected by VS Code.'); }
}

/** Restores previous file content or deletes the file if it didn't exist before, for Undo/Redo. */
export async function applyHistoryReversion(patches: Array<{ path: string; content: string | null }>): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0];
  if (!workspace) { throw new Error('No workspace folder open.'); }

  const edit = new vscode.WorkspaceEdit();

  for (const patch of patches) {
    const fullPath = path.join(workspace.uri.fsPath, patch.path);
    const uri = vscode.Uri.file(fullPath);

    if (patch.content === null) {
      // The file did not exist, so we delete it!
      edit.deleteFile(uri, { ignoreIfNotExists: true });
    } else {
      // The file did exist, so we restore its previous content!
      let docExists = false;
      try {
        await vscode.workspace.openTextDocument(uri);
        docExists = true;
      } catch { /* doesn't exist */ }

      if (docExists) {
        const doc = await vscode.workspace.openTextDocument(uri);
        const full = new vscode.Range(
          doc.positionAt(0),
          doc.positionAt(doc.getText().length)
        );
        edit.replace(uri, full, patch.content);
      } else {
        edit.createFile(uri, { overwrite: true, ignoreIfExists: false });
        edit.insert(uri, new vscode.Position(0, 0), patch.content);
      }
    }
  }

  const ok = await vscode.workspace.applyEdit(edit);
  if (!ok) { throw new Error('WorkspaceEdit was rejected by VS Code.'); }
}
