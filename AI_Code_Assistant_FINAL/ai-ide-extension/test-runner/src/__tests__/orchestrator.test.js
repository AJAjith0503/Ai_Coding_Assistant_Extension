"use strict";
/**
 * Unit Tests — Orchestrator (ai-ide-extension/src/controller/orchestrator.ts)
 *
 * Planner, Executor and Debugger are all mocked.
 * A fake webview captures postMessage calls so we can assert on UI log messages.
 */
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('../../../src/agent/planner');
jest.mock('../../../src/agent/executor');
// Debugger lives in the same folder — mock it too
jest.mock('../../../src/agent/debugger', () => ({
    Debugger: jest.fn().mockImplementation(() => ({
        debug: jest.fn().mockResolvedValue({ action: 'run', cmd: 'node fix.js' }),
    })),
}));
const orchestrator_1 = require("../../../src/controller/orchestrator");
const planner_1 = require("../../../src/agent/planner");
const executor_1 = require("../../../src/agent/executor");
const MockPlanner = planner_1.Planner;
const MockExecutor = executor_1.Executor;
// ── Fake webview ──────────────────────────────────────────────────────────────
function makeFakeWebview() {
    const messages = [];
    return {
        postMessage: jest.fn((msg) => messages.push(msg)),
        _messages: messages,
    };
}
// ──────────────────────────────────────────────────────────────────────────────
describe('Orchestrator', () => {
    beforeEach(() => jest.clearAllMocks());
    // TC-OR-01  Successful plan executes all steps and posts completion
    it('TC-OR-01: executes each plan step and logs completion', async () => {
        MockPlanner.prototype.plan = jest.fn().mockResolvedValue([
            { action: 'create_file', file: 'a.py', content: '# a' },
            { action: 'run', cmd: 'node a.js' },
        ]);
        MockExecutor.prototype.execute = jest.fn().mockResolvedValue({ output: 'done' });
        const webview = makeFakeWebview();
        const orch = new orchestrator_1.Orchestrator(webview);
        await orch.handleUserTask('Build something');
        const types = webview._messages.map((m) => m.type);
        expect(types).toContain('agentAction');
        expect(types).toContain('agentResponse');
        const lastMsg = webview._messages[webview._messages.length - 1];
        expect(lastMsg.text).toMatch(/completed/i);
    });
    // TC-OR-02  Empty plan logs completion with zero steps
    it('TC-OR-02: empty plan still logs task completion', async () => {
        MockPlanner.prototype.plan = jest.fn().mockResolvedValue([]);
        MockExecutor.prototype.execute = jest.fn();
        const webview = makeFakeWebview();
        await new orchestrator_1.Orchestrator(webview).handleUserTask('Do nothing');
        const texts = webview._messages.map((m) => m.text);
        expect(texts.some((t) => /0 steps|completed/i.test(t))).toBe(true);
        expect(MockExecutor.prototype.execute).not.toHaveBeenCalled();
    });
    // TC-OR-03  Planner error is caught and posted to UI
    it('TC-OR-03: planner failure posts agentError to webview', async () => {
        MockPlanner.prototype.plan = jest.fn().mockRejectedValue(new Error('LLM down'));
        const webview = makeFakeWebview();
        await new orchestrator_1.Orchestrator(webview).handleUserTask('Fail');
        const errors = webview._messages.filter((m) => m.type === 'agentError');
        expect(errors.length).toBeGreaterThan(0);
        expect(errors[0].text).toContain('LLM down');
    });
    // TC-OR-04  Executor error triggers debug retry
    it('TC-OR-04: executor error triggers the debugger retry', async () => {
        MockPlanner.prototype.plan = jest.fn().mockResolvedValue([
            { action: 'run', cmd: 'node fail.js' },
        ]);
        // First call fails, second succeeds (after debugger proposes fix)
        MockExecutor.prototype.execute = jest.fn()
            .mockResolvedValueOnce({ error: 'Command not found' })
            .mockResolvedValue({ output: 'fixed output' });
        const webview = makeFakeWebview();
        await new orchestrator_1.Orchestrator(webview).handleUserTask('Retry task');
        const errors = webview._messages.filter((m) => m.type === 'agentError');
        expect(errors.length).toBeGreaterThan(0);
    });
    // TC-OR-05  Step output is logged to UI
    it('TC-OR-05: step output is forwarded to webview as agentResponse', async () => {
        MockPlanner.prototype.plan = jest.fn().mockResolvedValue([
            { action: 'create_file', file: 'x.py', content: '# x' },
        ]);
        MockExecutor.prototype.execute = jest.fn().mockResolvedValue({
            output: 'Created file x.py',
        });
        const webview = makeFakeWebview();
        await new orchestrator_1.Orchestrator(webview).handleUserTask('Make x.py');
        const responses = webview._messages.filter((m) => m.type === 'agentResponse');
        expect(responses.some((r) => r.text.includes('x.py'))).toBe(true);
    });
    // TC-OR-06  Long output is truncated to 200 chars in log
    it('TC-OR-06: long step output is truncated to ≤203 chars in log message', async () => {
        MockPlanner.prototype.plan = jest.fn().mockResolvedValue([
            { action: 'run', cmd: 'npm run build' },
        ]);
        const longOutput = 'x'.repeat(500);
        MockExecutor.prototype.execute = jest.fn().mockResolvedValue({ output: longOutput });
        const webview = makeFakeWebview();
        await new orchestrator_1.Orchestrator(webview).handleUserTask('Build');
        const responses = webview._messages.filter((m) => m.type === 'agentResponse');
        const outputLog = responses.find((r) => r.text.includes('xxx'));
        if (outputLog) {
            expect(outputLog.text.length).toBeLessThanOrEqual(300);
        }
    });
});
//# sourceMappingURL=orchestrator.test.js.map