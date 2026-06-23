import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

// Extensions that are worth indexing for RAG context
const INDEXABLE_EXTENSIONS = new Set([
  '.js', '.ts', '.jsx', '.tsx',
  '.json', '.md', '.py', '.java', '.go', '.rb', '.rs',
]);

const EXCLUDED_DIRS = new Set(['node_modules', '.git', 'out', 'dist', '.vscode']);

export function loadProjectFiles(): { path: string; content: string }[] {
  const workspace = vscode.workspace.workspaceFolders;
  if (!workspace) { return []; }

  const base = workspace[0].uri.fsPath;
  const files: { path: string; content: string }[] = [];

  function readDir(dir: string) {
    if (!fs.existsSync(dir)) { return; }

    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry);

      if (EXCLUDED_DIRS.has(entry)) { continue; }

      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        readDir(fullPath);
      } else {
        const ext = path.extname(entry).toLowerCase();
        if (!INDEXABLE_EXTENSIONS.has(ext)) { continue; }

        try {
          const content = fs.readFileSync(fullPath, 'utf-8');
          // Skip binary files
          if (content.includes('\0')) { continue; }

          files.push({
            path: path.relative(base, fullPath).replace(/\\/g, '/'), // normalize to forward slashes
            content: content.slice(0, 8000), // increased limit for larger files
          });
        } catch (err) {
          console.error(`Failed to read file ${fullPath}:`, err);
        }
      }
    }
  }

  readDir(base);
  console.log(`[Loader] Indexed ${files.length} file(s):`, files.map(f => f.path));
  return files;
}
