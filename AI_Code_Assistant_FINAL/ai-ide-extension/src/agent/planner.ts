import { generateText } from '../llm/ollama';
import { searchContext } from '../context/search';
import { buildPlannerPrompt, buildStrictRetryPrompt, formatContext } from './prompts';
import { loadProjectFiles } from '../context/loader';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AgentStep {
  action: 'create_file' | 'modify_file' | 'run_command' | 'run_test' | string;
  parameters?: {
    path?: string;
    content?: string;
    cmd?: string;
    search?: string;
    replace?: string;
    framework?: string;
    [key: string]: unknown;
  };
  isFix?: boolean;
  [key: string]: unknown;
}

export interface PlannerOptions {
  strictRetry?: boolean;
  retryReason?: string;
}

// ─── JSON Cleaners ────────────────────────────────────────────────────────────

export function cleanLLMOutput(text: string): string {
  // Remove markdown code fences
  let cleaned = text
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  // Extract JSON array or object if LLM added prose
  const arrMatch = cleaned.match(/(\[[\s\S]*\])/);
  if (arrMatch) { return arrMatch[1].trim(); }

  const objMatch = cleaned.match(/(\{[\s\S]*\})/);
  if (objMatch) { return objMatch[1].trim(); }

  return cleaned;
}

export function safeParse(response: string): unknown {
  const cleaned = cleanLLMOutput(response);
  try {
    return JSON.parse(cleaned);
  } catch (error: any) {
    throw new Error(
      `Invalid JSON from LLM: ${error.message}\n` +
      `--- RESPONSE START ---\n${response.slice(0, 500)}\n--- RESPONSE END ---`
    );
  }
}

// ─── Plan Validators ──────────────────────────────────────────────────────────

const PLACEHOLDER_STRINGS = [
  'content here', '// ...', '// TODO', '// implement',
  'placeholder', '// add code', 'your code here', '/* ... */',
  'pass  #', '...',
];

export function isValidPlan(plan: unknown): plan is AgentStep[] {
  if (!Array.isArray(plan) || plan.length === 0) { return false; }

  const str = JSON.stringify(plan);
  if (PLACEHOLDER_STRINGS.some(p => str.toLowerCase().includes(p.toLowerCase()))) {
    return false;
  }

  for (const step of plan) {
    if (!step.action) { return false; }

    if (step.action === 'create_file') {
      if (!step.parameters?.path) { return false; }
      const content = step.parameters?.content;
      if (typeof content !== 'string' || content.trim().length < 10) { return false; }
    }

    if (step.action === 'run_command' && !step.parameters?.cmd) { return false; }
    if (step.action === 'modify_file') {
      if (!step.parameters?.path) { return false; }
      if (!step.parameters?.search || !step.parameters?.replace) { return false; }
    }
  }

  return true;
}

// ─── Planner Agent ────────────────────────────────────────────────────────────

export async function plannerAgent(
  task: string,
  options: PlannerOptions = {}
): Promise<AgentStep[]> {
  const { strictRetry = false, retryReason } = options;

  // Build RAG context from workspace
  const files = loadProjectFiles();
  const relevant = await searchContext(task, files);
  const projectContext = formatContext(relevant);

  const prompt = strictRetry && retryReason
    ? buildStrictRetryPrompt(task, projectContext, retryReason)
    : buildPlannerPrompt(task, projectContext);

  const response = await generateText(prompt);
  const parsed = safeParse(response);

  if (!Array.isArray(parsed)) {
    throw new Error(`Planner returned non-array: ${JSON.stringify(parsed).slice(0, 200)}`);
  }

  return parsed as AgentStep[];
}
