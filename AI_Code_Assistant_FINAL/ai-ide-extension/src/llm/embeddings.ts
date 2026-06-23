// Use the globally available fetch (Node 18+ / VS Code extension host)
// Do NOT import node-fetch — it is not available in the extension host context.

export async function embed(text: string): Promise<number[]> {
  try {
    const res = await fetch('http://localhost:11434/api/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'nomic-embed-text',
        prompt: text,
      }),
    });

    if (!res.ok) {
      console.error(`Embedding request failed: ${res.status} ${res.statusText}`);
      return [];
    }

    const data = (await res.json()) as { embedding: number[] };

    if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
      console.error('Ollama returned empty embedding vector. Is nomic-embed-text loaded?');
      return [];
    }

    return data.embedding;
  } catch (err) {
    console.error('Failed to generate embedding:', err);
    return [];
  }
}
