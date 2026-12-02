import * as vscode from "vscode";
import { PROMPT_TIPS } from "./prompts.js";

export class PromptsViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = "zentaoBug.prompts";

  private view?: vscode.WebviewView;

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")],
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (message) => {
      if (message.type === "ready") {
        await webviewView.webview.postMessage({
          type: "setTips",
          tips: PROMPT_TIPS,
        });
        return;
      }
      if (message.type === "copy") {
        await vscode.env.clipboard.writeText(String(message.text ?? ""));
        await webviewView.webview.postMessage({ type: "copied" });
      }
    });
  }

  private getHtml(webview: vscode.Webview): string {
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "prompts.css"),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "prompts.js"),
    );
    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>能力提示词</title>
</head>
<body>
  <p class="intro">以下提示词可直接复制到 Cursor 对话，用于触发禅道 Bug 修复、待确认登记、跨端问题记录等能力。花括号内容请自行替换。</p>
  <input class="search" id="search" placeholder="搜索能力 / 提示词" />
  <div id="list"></div>
  <div class="toast" id="toast">已复制</div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function getNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let text = "";
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
