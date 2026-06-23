/**
 * Minimal VSCode API mock for Jest tests.
 * Only the symbols actually used by the extension are mocked here.
 */

export const workspace = {
    workspaceFolders: [
        {
            uri: { fsPath: require('os').tmpdir() },
            name: 'mock-workspace',
            index: 0,
        },
    ],
};

export const window = {
    showErrorMessage: jest.fn(),
    showInformationMessage: jest.fn(),
    createWebviewPanel: jest.fn(),
};

export const commands = {
    registerCommand: jest.fn(),
};

export const ViewColumn = { One: 1 };

export const Uri = {
    file: (p: string) => ({ fsPath: p }),
};

export default {};
