export function buildContext(files: { path: string; content: string }[]) {
  return files
    .map(f => `FILE: ${f.path}\n${f.content}`)
    .join("\n\n");
}
