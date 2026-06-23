export async function searchContext(task: string, files: any[]) {
  const taskLower = task.toLowerCase();

  let relevant: any[] = [];

  // 🔥 ALWAYS include utils.js if mentioned
  if (taskLower.includes("utils")) {
    const utilsFile = files.filter((f) =>
      f.path.toLowerCase().includes("utils")
    );
    relevant.push(...utilsFile);
  }

  // fallback (basic recall)
  relevant.push(...files.slice(0, 10));

  // remove duplicates
  const unique = new Map();
  relevant.forEach((f) => unique.set(f.path, f));

  const result = Array.from(unique.values());

  // Gracefully return empty instead of throwing — orchestrator handles this case
  return result;
}