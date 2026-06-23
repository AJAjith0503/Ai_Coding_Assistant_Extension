"use strict";
/**
 * Minimal VSCode API mock for Jest tests.
 * Only the symbols actually used by the extension are mocked here.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Uri = exports.ViewColumn = exports.commands = exports.window = exports.workspace = void 0;
exports.workspace = {
    workspaceFolders: [
        {
            uri: { fsPath: require('os').tmpdir() },
            name: 'mock-workspace',
            index: 0,
        },
    ],
};
exports.window = {
    showErrorMessage: jest.fn(),
    showInformationMessage: jest.fn(),
    createWebviewPanel: jest.fn(),
};
exports.commands = {
    registerCommand: jest.fn(),
};
exports.ViewColumn = { One: 1 };
exports.Uri = {
    file: (p) => ({ fsPath: p }),
};
exports.default = {};
//# sourceMappingURL=vscode.js.map