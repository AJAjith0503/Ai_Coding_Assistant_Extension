import { loadProjectFiles } from './loader';

export async function indexProject() {
  const files = loadProjectFiles();
  console.log("🔍 INDEXING FILES...");

  if (!files || files.length === 0) {
    console.warn("No files to index — workspace may be empty.");
    return [];
  }

  files.forEach((f) => {
    console.log("INDEXED:", f.path);
  });

  return files;
}