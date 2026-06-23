import * as http from 'http';

export let ACTIVE_MODEL = 'qwen2.5-coder:7b';
export const OLLAMA_HOST  = '127.0.0.1';
export const OLLAMA_PORT  = 11434;

export function setActiveModel(modelName: string) {
  ACTIVE_MODEL = modelName;
}

const DEFAULT_OPTIONS = {
  num_predict: 8192,
  num_ctx:     16384,
  temperature: 0.15,
  top_p:       0.9,
  repeat_penalty: 1.1,
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildPostData(prompt: string, stream: boolean, customOptions?: Record<string, any>): string {
  return JSON.stringify({
    model: ACTIVE_MODEL,
    prompt,
    stream,
    options: customOptions ? { ...DEFAULT_OPTIONS, ...customOptions } : DEFAULT_OPTIONS,
  });
}

function makeRequestOptions(postData: string): http.RequestOptions {
  return {
    hostname: OLLAMA_HOST,
    port:     OLLAMA_PORT,
    path:     '/api/generate',
    method:   'POST',
    headers: {
      'Content-Type':   'application/json',
      'Content-Length': Buffer.byteLength(postData),
    },
  };
}

// ─── Non-streaming (full response) ───────────────────────────────────────────

export async function generateText(prompt: string, options?: Record<string, any>): Promise<string> {
  return new Promise((resolve, reject) => {
    const postData = buildPostData(prompt, false, options);

    const req = http.request(makeRequestOptions(postData), (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk.toString(); });
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            const parsed = JSON.parse(data);
            if (parsed.error) {
              reject(new Error(`Ollama error: ${parsed.error}`));
            } else {
              resolve((parsed.response ?? '').trim());
            }
          } catch (e) {
            reject(new Error(`Failed to parse Ollama response: ${data.slice(0, 200)}`));
          }
        } else {
          reject(new Error(`Ollama HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
        }
      });
    });

    req.on('error', (e) =>
      reject(new Error(`Ollama connection error: ${e.message}. Is Ollama running?`))
    );

    // 20-minute timeout for complex generation tasks
    req.setTimeout(1_200_000, () => {
      req.destroy();
      reject(new Error('Ollama timed out after 20 minutes'));
    });

    req.write(postData);
    req.end();
  });
}

// ─── Streaming (token-by-token) ───────────────────────────────────────────────

export async function* generateTextStream(
  prompt: string,
  options?: Record<string, any>
): AsyncGenerator<string, void, unknown> {
  const postData = buildPostData(prompt, true, options);

  const tokens = await new Promise<string[]>((resolve, reject) => {
    const collected: string[] = [];
    let buffer = '';

    const req = http.request(makeRequestOptions(postData), (res) => {
      res.on('data', (chunk: Buffer) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';           // keep incomplete last line

        for (const line of lines) {
          if (!line.trim()) { continue; }
          try {
            const json = JSON.parse(line);
            if (json.response) { collected.push(json.response); }
            if (json.done)     { resolve(collected); }
          } catch {
            // ignore malformed chunk
          }
        }
      });

      res.on('end', () => resolve(collected));
      res.on('error', reject);
    });

    req.on('error', (e) =>
      reject(new Error(`Ollama stream error: ${e.message}`))
    );

    req.setTimeout(1_200_000, () => {
      req.destroy();
      reject(new Error('Ollama stream timed out'));
    });

    req.write(postData);
    req.end();
  });

  for (const token of tokens) {
    yield token;
  }
}

// ─── Health check ─────────────────────────────────────────────────────────────

export async function checkOllamaHealth(): Promise<{ ok: boolean; models: string[] }> {
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: OLLAMA_HOST, port: OLLAMA_PORT, path: '/api/tags', method: 'GET' },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            const models = (parsed.models ?? []).map((m: any) => m.name as string);
            resolve({ ok: true, models });
          } catch {
            resolve({ ok: false, models: [] });
          }
        });
      }
    );
    req.on('error', () => resolve({ ok: false, models: [] }));
    req.setTimeout(3000, () => { req.destroy(); resolve({ ok: false, models: [] }); });
    req.end();
  });
}
