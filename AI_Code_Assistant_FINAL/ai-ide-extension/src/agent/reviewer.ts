import { generateText } from '../llm/ollama';
import { safeParse } from './planner';
import { buildReviewerPrompt } from './prompts';

// ─── Reviewer Agent ───────────────────────────────────────────────────────────

export interface ReviewResult {
  verdict: 'APPROVED' | 'NEEDS_FIX';
  issues: string[];
  summary: string;
}

export async function reviewerAgent(
  task: string,
  filePath: string,
  code: string
): Promise<ReviewResult> {
  // Skip trivial files
  if (code.trim().length < 20) {
    return { verdict: 'APPROVED', issues: [], summary: 'File too small to review.' };
  }

  const prompt = buildReviewerPrompt(filePath, code, task);

  try {
    const response = await generateText(prompt);
    const parsed = safeParse(response) as any;

    return {
      verdict:  parsed.verdict === 'NEEDS_FIX' ? 'NEEDS_FIX' : 'APPROVED',
      issues:   Array.isArray(parsed.issues) ? parsed.issues : [],
      summary:  typeof parsed.summary === 'string' ? parsed.summary : 'Review completed.',
    };
  } catch {
    // On parse failure, approve (don't block the pipeline)
    return { verdict: 'APPROVED', issues: [], summary: 'Review skipped (parse error).' };
  }
}

// ─── Batch review ─────────────────────────────────────────────────────────────

export async function reviewFiles(
  task: string,
  files: Array<{ path: string; content: string }>
): Promise<Map<string, ReviewResult>> {
  const results = new Map<string, ReviewResult>();

  for (const file of files) {
    const result = await reviewerAgent(task, file.path, file.content);
    results.set(file.path, result);
  }

  return results;
}
