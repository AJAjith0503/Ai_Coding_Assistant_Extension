/**
 * Chunks text by logical lines rather than raw character count.
 * Groups lines into blocks of `lineCount` lines each.
 * This keeps function bodies and require() statements in the same chunk,
 * so cosine similarity can correctly match file content to queries.
 */
export function chunkText(text: string, lineCount = 30): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];

  for (let i = 0; i < lines.length; i += lineCount) {
    const chunk = lines.slice(i, i + lineCount).join('\n').trim();
    if (chunk.length > 0) {
      chunks.push(chunk);
    }
  }

  // If the file is small enough to fit in one chunk, return it whole
  return chunks.length > 0 ? chunks : [text.trim()];
}
