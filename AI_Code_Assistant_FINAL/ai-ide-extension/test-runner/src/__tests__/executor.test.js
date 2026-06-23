"use strict";
/**
 * Unit Tests — Executor (ai-ide-extension/src/agent/executor.ts)
 *
 * The Executor dispatches ActionSteps to createFile / updateFile / runCommand.
 * All three underlying functions are mocked so no real I/O happens.
 */
Object.defineProperty(exports, "__esModule", { value: true });
// ── Mocks must be declared BEFORE imports ────────────────────────────────────
jest.mock('../../../src/tools/file', () => ({
    createFile: jest.fn().mockResolvedValue(undefined),
    updateFile: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../src/tools/terminal', () => ({
    runCommand: jest.fn().mockResolvedValue('command output'),
}));
const executor_1 = require("../../../src/agent/executor");
const file_1 = require("../../../src/tools/file");
const terminal_1 = require("../../../src/tools/terminal");
const mockCreateFile = file_1.createFile;
const mockUpdateFile = file_1.updateFile;
const mockRunCommand = terminal_1.runCommand;
// ──────────────────────────────────────────────────────────────────────────────
describe('Executor', () => {
    let executor;
    beforeEach(() => {
        executor = new executor_1.Executor();
        jest.clearAllMocks();
    });
    // TC-EX-01  create_file — happy path
    it('TC-EX-01: create_file calls createFile and returns success output', async () => {
        const result = await executor.execute({
            action: 'create_file',
            file: 'hello.py',
            content: 'print("hello")',
        });
        expect(mockCreateFile).toHaveBeenCalledWith('hello.py', 'print("hello")');
        expect(result.output).toContain('hello.py');
        expect(result.error).toBeUndefined();
    });
    // TC-EX-02  create_file — missing file property
    it('TC-EX-02: create_file without file returns error', async () => {
        const result = await executor.execute({
            action: 'create_file',
            content: 'code',
        });
        expect(result.error).toMatch(/Missing file or content/);
        expect(mockCreateFile).not.toHaveBeenCalled();
    });
    // TC-EX-03  create_file — missing content property
    it('TC-EX-03: create_file without content returns error', async () => {
        const result = await executor.execute({
            action: 'create_file',
            file: 'main.py',
        });
        expect(result.error).toMatch(/Missing file or content/);
    });
    // TC-EX-04  update_file — happy path
    it('TC-EX-04: update_file calls updateFile and returns success output', async () => {
        const result = await executor.execute({
            action: 'update_file',
            file: 'utils.py',
            content: '# updated',
        });
        expect(mockUpdateFile).toHaveBeenCalledWith('utils.py', '# updated');
        expect(result.output).toContain('utils.py');
        expect(result.error).toBeUndefined();
    });
    // TC-EX-05  update_file — underlying tool throws
    it('TC-EX-05: update_file propagates tool errors as result.error', async () => {
        mockUpdateFile.mockRejectedValueOnce(new Error('file not found'));
        const result = await executor.execute({
            action: 'update_file',
            file: 'missing.py',
            content: '# x',
        });
        expect(result.error).toContain('file not found');
    });
    // TC-EX-06  install action — whitelisted command succeeds
    it('TC-EX-06: install with whitelisted cmd calls runCommand', async () => {
        const result = await executor.execute({
            action: 'install',
            cmd: 'npm install axios',
        });
        expect(mockRunCommand).toHaveBeenCalledWith('npm install axios');
        expect(result.output).toBe('command output');
    });
    // TC-EX-07  run action — non-whitelisted command is rejected
    it('TC-EX-07: run with non-whitelisted cmd returns error without executing', async () => {
        const result = await executor.execute({
            action: 'run',
            cmd: 'rm -rf /',
        });
        expect(result.error).toMatch(/not whitelisted/);
        expect(mockRunCommand).not.toHaveBeenCalled();
    });
    // TC-EX-08  run action — missing cmd returns error
    it('TC-EX-08: run without cmd returns error', async () => {
        const result = await executor.execute({ action: 'run' });
        expect(result.error).toMatch(/Missing cmd/);
    });
    // TC-EX-09  unknown action
    it('TC-EX-09: unknown action returns descriptive error', async () => {
        const result = await executor.execute({ action: 'unknown' });
        expect(result.error).toMatch(/Unknown action/);
    });
    // TC-EX-10  all whitelisted prefixes are accepted
    const whitelisted = [
        'npm install lodash',
        'node index.js',
        'npm init -y',
        'npm run build',
        'tsc --noEmit',
    ];
    whitelisted.forEach((cmd, i) => {
        it(`TC-EX-10.${i + 1}: whitelisted cmd "${cmd.split(' ')[0]}…" is accepted`, async () => {
            const result = await executor.execute({ action: 'run', cmd });
            expect(result.error).toBeUndefined();
            expect(mockRunCommand).toHaveBeenCalledWith(cmd);
            mockRunCommand.mockClear();
        });
    });
});
//# sourceMappingURL=executor.test.js.map