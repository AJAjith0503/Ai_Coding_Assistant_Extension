/**
 * Unit Tests — Planner (ai-ide-extension/src/agent/planner.ts)
 *
 * callLLM is mocked so no real Ollama server is needed.
 */

jest.mock('../../../src/llm/ollama', () => ({
    callLLM: jest.fn(),
}));

import { Planner, ActionStep } from '../../../src/agent/planner';
import { callLLM } from '../../../src/llm/ollama';

const mockCallLLM = callLLM as jest.Mock;

// ──────────────────────────────────────────────────────────────────────────────

describe('Planner', () => {
    let planner: Planner;

    beforeEach(() => {
        planner = new Planner();
        jest.clearAllMocks();
    });

    // TC-PL-01  Clean JSON array is parsed correctly
    it('TC-PL-01: parses a clean JSON array from LLM', async () => {
        const steps: ActionStep[] = [
            { action: 'create_file', file: 'main.py', content: 'print("hi")' },
        ];
        mockCallLLM.mockResolvedValue(JSON.stringify(steps));

        const result = await planner.plan('Create a hello-world script');
        expect(result).toHaveLength(1);
        expect(result[0].action).toBe('create_file');
        expect(result[0].file).toBe('main.py');
    });

    // TC-PL-02  Markdown-wrapped JSON is stripped and parsed
    it('TC-PL-02: strips ```json ... ``` wrapper before parsing', async () => {
        const steps: ActionStep[] = [
            { action: 'run', cmd: 'npm install express' },
        ];
        mockCallLLM.mockResolvedValue('```json\n' + JSON.stringify(steps) + '\n```');

        const result = await planner.plan('Install express');
        expect(result[0].action).toBe('run');
    });

    // TC-PL-03  Plain backtick wrapper is stripped
    it('TC-PL-03: strips plain ``` wrapper', async () => {
        const steps: ActionStep[] = [{ action: 'install', cmd: 'npm install axios' }];
        mockCallLLM.mockResolvedValue('```\n' + JSON.stringify(steps) + '\n```');

        const result = await planner.plan('Install axios');
        expect(result[0].cmd).toBe('npm install axios');
    });

    // TC-PL-04  Invalid JSON throws a descriptive error
    it('TC-PL-04: throws descriptive error when LLM returns invalid JSON', async () => {
        mockCallLLM.mockResolvedValue('This is not JSON at all');

        await expect(planner.plan('bad response')).rejects.toThrow(
            /Failed to parse LLM planner response as JSON/
        );
    });

    // TC-PL-05  Empty array response is valid
    it('TC-PL-05: returns empty array when LLM returns []', async () => {
        mockCallLLM.mockResolvedValue('[]');
        const result = await planner.plan('do nothing');
        expect(result).toEqual([]);
    });

    // TC-PL-06  Multi-step plan is fully returned
    it('TC-PL-06: returns all steps from a multi-step plan', async () => {
        const steps: ActionStep[] = [
            { action: 'create_file', file: 'index.ts', content: '// entry' },
            { action: 'install',     cmd:  'npm install ts-node' },
            { action: 'run',         cmd:  'node index.js' },
        ];
        mockCallLLM.mockResolvedValue(JSON.stringify(steps));

        const result = await planner.plan('Build a TypeScript project');
        expect(result).toHaveLength(3);
        expect(result[2].action).toBe('run');
    });

    // TC-PL-07  callLLM receives the user prompt inside the system prompt
    it('TC-PL-07: includes the user prompt when calling the LLM', async () => {
        mockCallLLM.mockResolvedValue('[]');
        await planner.plan('My special task XYZ');

        const calledWith: string = mockCallLLM.mock.calls[0][0];
        expect(calledWith).toContain('My special task XYZ');
    });

    // TC-PL-08  callLLM network error bubbles up
    it('TC-PL-08: propagates LLM network errors', async () => {
        mockCallLLM.mockRejectedValue(new Error('Ollama connection error: connect ECONNREFUSED'));
        await expect(planner.plan('whatever')).rejects.toThrow(/Ollama|connection|ECONNREFUSED/i);
    });

    // TC-PL-09  update_file step is parsed correctly
    it('TC-PL-09: parses update_file step', async () => {
        const steps: ActionStep[] = [
            { action: 'update_file', file: 'README.md', content: '# Updated' },
        ];
        mockCallLLM.mockResolvedValue(JSON.stringify(steps));

        const result = await planner.plan('Update README');
        expect(result[0].action).toBe('update_file');
        expect(result[0].content).toBe('# Updated');
    });

    // TC-PL-10  System prompt instructs JSON-only response
    it('TC-PL-10: system prompt instructs LLM to return JSON only (no markdown)', async () => {
        mockCallLLM.mockResolvedValue('[]');
        await planner.plan('any');
        const prompt: string = mockCallLLM.mock.calls[0][0];
        expect(prompt).toMatch(/JSON/);
        expect(prompt).toMatch(/no.*markdown|NO.*markdown/i);
    });
});
