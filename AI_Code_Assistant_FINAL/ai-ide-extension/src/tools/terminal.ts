import { spawn } from "child_process";
import * as vscode from "vscode";

export type ExecResult = {
  success: boolean;
  stdout: string;
  stderr: string;
  error?: string;
};

export function runCommand(
  cmd: string,
  onData?: (data: string) => void
): Promise<ExecResult> {
  return new Promise((resolve) => {
    const workspace = vscode.workspace.workspaceFolders;

    if (!workspace) {
      resolve({ success: false, stdout: "", stderr: "", error: "No workspace folder open" });
      return;
    }

    const cwd = workspace[0].uri.fsPath;

    console.log("Running command:", cmd);
    console.log("Working directory:", cwd);

    // Use shell: true to handle command strings with arguments easily
    const child = spawn(cmd, { cwd, shell: true });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data) => {
      const str = data.toString();
      stdout += str;
      if (onData) onData(str);
      console.log("STDOUT:", str);
    });

    child.stderr.on("data", (data) => {
      const str = data.toString();
      stderr += str;
      if (onData) onData(str);
      console.log("STDERR:", str);
    });

    child.on("error", (error) => {
      resolve({
        success: false,
        stdout,
        stderr,
        error: error.message
      });
    });

    child.on("close", (code) => {
      resolve({
        success: code === 0,
        stdout,
        stderr,
        error: code !== 0 ? `Process exited with code ${code}` : undefined
      });
    });
  });
}

