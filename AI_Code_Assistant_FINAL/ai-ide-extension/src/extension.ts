import * as vscode from 'vscode';
import * as path from 'path';
import { generateText } from './llm/ollama';
import { runAgent, runAgentStream, resumeExecution } from './agent/orchestrator';
import { createFile, readFile } from './tools/file';
import { runCommand } from './tools/terminal';
import { applyPatch, applyHistoryReversion, PatchItem } from './tools/patch';

const outputChannel = vscode.window.createOutputChannel('Helix');

function appendOutput(message: string): void {
  outputChannel.appendLine(message);
}

async function askUserInput(): Promise<string | undefined> {
  return vscode.window.showInputBox({
    prompt: 'Describe the code or task for Helix',
    placeHolder: 'Generate a helper function, refactor code, or create a new file',
  });
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  context.subscriptions.push(outputChannel);

  const provider = new ChatViewProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("aiChatViewRight", provider)
  );

  // Auto-open the right sidebar with the AI Agent panel on activation
  setTimeout(async () => {
    try {
      // Enable secondary sidebar (right side)
      await vscode.commands.executeCommand('workbench.action.toggleAuxiliaryBar');
      // Reveal the AI Agent in the secondary (right) sidebar
      await vscode.commands.executeCommand('aiChatViewRight.focus');
    } catch {
      // Fallback
      await vscode.commands.executeCommand('workbench.view.extension.ai-ide');
    }
  }, 1000);

  // ai.start command — opens right sidebar panel
  const startCommand = vscode.commands.registerCommand("ai.start", async () => {
    try {
      await vscode.commands.executeCommand('workbench.action.toggleAuxiliaryBar');
      await vscode.commands.executeCommand('aiChatViewRight.focus');
    } catch {
      await vscode.commands.executeCommand('workbench.view.extension.ai-ide');
    }
  });

  const askCommand = vscode.commands.registerCommand('ai.ask', async () => {
    const userInput = await askUserInput();
    if (!userInput) {
      return;
    }

    appendOutput('ai.ask input: ' + userInput);

    try {
      const response = await generateText(userInput);
      appendOutput('ai.ask response: ' + response);

      const activeEditor = vscode.window.activeTextEditor;
      if (activeEditor) {
        await activeEditor.edit((editBuilder) => {
          editBuilder.insert(activeEditor.selection.active, response);
        });
        await vscode.window.showInformationMessage('Helix response inserted into editor.');
      } else {
        await vscode.window.showInformationMessage(response);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendOutput('ai.ask error: ' + message);
      await vscode.window.showErrorMessage('Helix Ask failed: ' + message);
    }
  });

  const agentCommand = vscode.commands.registerCommand('ai.runAgent', async () => {
    const task = await askUserInput();
    if (!task) {
      return;
    }

    appendOutput('ai.runAgent task: ' + task);
    outputChannel.show(true);

    try {
      await runAgent(task, outputChannel);
      await vscode.window.showInformationMessage('Helix agent completed. See the Helix output channel for details.');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendOutput('ai.runAgent error: ' + message);
      await vscode.window.showErrorMessage('Helix Agent failed: ' + message);
    }
  });

  context.subscriptions.push(askCommand, agentCommand, startCommand);
}

export function deactivate(): void {
  outputChannel.dispose();
}

class ChatViewProvider implements vscode.WebviewViewProvider {
  private undoStack: Array<Array<{ path: string; oldContent: string | null; newContent: string }>> = [];
  private redoStack: Array<Array<{ path: string; oldContent: string | null; newContent: string }>> = [];

  constructor(private ctx: vscode.ExtensionContext) {}

  private updateHistoryStatus(view: vscode.WebviewView) {
    view.webview.postMessage({
      type: 'historyStatus',
      data: {
        canUndo: this.undoStack.length > 0,
        canRedo: this.redoStack.length > 0
      }
    });
  }

  resolveWebviewView(view: vscode.WebviewView) {
    view.webview.options = { 
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.file(path.join(this.ctx.extensionPath, 'webview')),
        vscode.Uri.file(path.join(this.ctx.extensionPath, 'images'))
      ]
    };
    
    // We will build the UI in a separate React webview
    // Note: Use a bundled JS file in production. We will use a script tag to link the compiled react code.
    const scriptUri = view.webview.asWebviewUri(vscode.Uri.file(path.join(this.ctx.extensionPath, 'webview', 'dist', 'main.js')));
    const styleUri = view.webview.asWebviewUri(vscode.Uri.file(path.join(this.ctx.extensionPath, 'webview', 'dist', 'style.css')));
    const logoUri = view.webview.asWebviewUri(vscode.Uri.file(path.join(this.ctx.extensionPath, 'images', 'helix-logo.png')));

    view.webview.html = this.getHtml(scriptUri, styleUri, logoUri);

    view.webview.onDidReceiveMessage(async (msg) => {
      if (msg.type === "getHistoryStatus") {
        this.updateHistoryStatus(view);
      }
      
      if (msg.type === "run") {
        try {
          // Capture active editor context for Helix awareness
          const editor = vscode.window.activeTextEditor;
          const editorContext = editor ? {
            file: editor.document.fileName,
            language: editor.document.languageId,
            selection: editor.document.getText(editor.selection) || '',
            cursorLine: editor.selection.active.line,
            visibleText: editor.document.getText().slice(0, 4000),
          } : null;

          // Merge editor context into settings
          const settings = { ...msg.settings, editorContext };

          const emitter = runAgentStream(msg.task, settings);
          for await (const ev of emitter) {
            // Forward all event types: log, token, plan, patch, review, tests, error, done
            view.webview.postMessage(ev);
          }
        } catch (error) {
          view.webview.postMessage({ type: 'error', data: String(error) });
        }
      }
      
      if (msg.type === "applySinglePatch") {
        try {
          const patchItem = msg.patchItem as PatchItem;
          
          // Map to history entry (single file)
          const historyEntry = [{
            path: patchItem.path,
            oldContent: patchItem.originalContent !== undefined ? patchItem.originalContent : null,
            newContent: patchItem.content
          }];
          
          this.undoStack.push(historyEntry);
          this.redoStack = []; // Clear redo stack on new action
          
          await applyPatch([patchItem]);
          
          view.webview.postMessage({ type: 'log', data: `✔ Accepted and applied: ${patchItem.path}` });
          this.updateHistoryStatus(view);
        } catch (error) {
          view.webview.postMessage({ type: 'error', data: `Accept failed for ${msg.patchItem.path}: ` + String(error) });
        }
      }

      if (msg.type === "applyPatch") {
        try {
          const patches = msg.patch as PatchItem[];
          
          // Map to history entry
          const historyEntry = patches.map(p => ({
            path: p.path,
            oldContent: p.originalContent !== undefined ? p.originalContent : null,
            newContent: p.content
          }));
          
          this.undoStack.push(historyEntry);
          this.redoStack = []; // Clear redo stack on new action
          
          await applyPatch(patches);
          
          view.webview.postMessage({ type: 'log', data: '✔ Patch applied successfully.' });
          this.updateHistoryStatus(view);
        } catch (error) {
          view.webview.postMessage({ type: 'error', data: 'Patch failed: ' + String(error) });
        }
      }

      if (msg.type === "resolveExecution") {
        if (resumeExecution) {
          resumeExecution();
        }
      }

      if (msg.type === "undo") {
        const entry = this.undoStack.pop();
        if (entry) {
          try {
            const reversions = entry.map(e => ({
              path: e.path,
              content: e.oldContent
            }));
            
            await applyHistoryReversion(reversions);
            
            this.redoStack.push(entry);
            view.webview.postMessage({ type: 'log', data: '✔ Reverted last changes (Undo successful).' });
            this.updateHistoryStatus(view);
          } catch (error) {
            this.undoStack.push(entry); // Put it back on error
            view.webview.postMessage({ type: 'error', data: 'Undo failed: ' + String(error) });
          }
        }
      }

      if (msg.type === "redo") {
        const entry = this.redoStack.pop();
        if (entry) {
          try {
            const reapplies = entry.map(e => ({
              path: e.path,
              content: e.newContent
            }));
            
            await applyHistoryReversion(reapplies);
            
            this.undoStack.push(entry);
            view.webview.postMessage({ type: 'log', data: '✔ Re-applied last changes (Redo successful).' });
            this.updateHistoryStatus(view);
          } catch (error) {
            this.redoStack.push(entry); // Put it back on error
            view.webview.postMessage({ type: 'error', data: 'Redo failed: ' + String(error) });
          }
        }
      }
    });
  }

  private getHtml(scriptUri: vscode.Uri, styleUri: vscode.Uri, logoUri: vscode.Uri) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Helix</title>
    <link href="${styleUri}" rel="stylesheet">
</head>
<body>
    <script>
      window.HELIX_LOGO_URI = "${logoUri}";
    </script>
    <div id="app"></div>
    <script src="${scriptUri}"></script>
</body>
</html>`;
  }
}
