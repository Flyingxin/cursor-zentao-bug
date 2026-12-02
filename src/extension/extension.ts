import * as vscode from "vscode";
import { FixLogStore } from "./fixLogStore.js";
import { FixTrackerViewProvider } from "./FixTrackerViewProvider.js";
import { PromptsViewProvider } from "./PromptsViewProvider.js";
import { ZenTaoSession } from "./ZenTaoSession.js";
import type { IssueCategory } from "./types.js";
import { CATEGORY_LABELS } from "./types.js";

export function activate(context: vscode.ExtensionContext): void {
  const store = new FixLogStore();
  const session = new ZenTaoSession(context);
  void store.init();

  const fixTracker = new FixTrackerViewProvider(
    context.extensionUri,
    store,
    session,
  );
  const prompts = new PromptsViewProvider(context.extensionUri);

  context.subscriptions.push(
    store,
    vscode.window.registerWebviewViewProvider(
      FixTrackerViewProvider.viewType,
      fixTracker,
    ),
    vscode.window.registerWebviewViewProvider(PromptsViewProvider.viewType, prompts),
    vscode.commands.registerCommand("zentaoBug.refreshFixLog", () =>
      fixTracker.refresh(),
    ),
    vscode.commands.registerCommand("zentaoBug.openFixLog", () =>
      store.openLogFile(),
    ),
    vscode.commands.registerCommand("zentaoBug.addPending", async () => {
      const product = await vscode.window.showInputBox({
        title: "登记待确认",
        prompt: "产品名",
        placeHolder: "例如：订单中心",
      });
      if (!product) return;

      const bugId = await vscode.window.showInputBox({
        title: "登记待确认",
        prompt: "Bug 号",
        placeHolder: "例如：1234",
      });
      if (!bugId) return;

      const bugTitle = await vscode.window.showInputBox({
        title: "登记待确认",
        prompt: "Bug 标题（可选）",
      });

      const categoryPick = await vscode.window.showQuickPick(
        (Object.entries(CATEGORY_LABELS) as [IssueCategory, string][]).map(
          ([value, label]) => ({ label, value }),
        ),
        { title: "问题类型" },
      );
      if (!categoryPick) return;

      const title = await vscode.window.showInputBox({
        title: "登记待确认",
        prompt: "短标题",
      });
      if (!title) return;

      const detail = await vscode.window.showInputBox({
        title: "登记待确认",
        prompt: "待完善原因（等待确认）",
      });
      if (!detail) return;

      await store.addTimelineEntry({
        product,
        bugId,
        bugTitle: bugTitle ?? "",
        by: "user",
        kind: "pending_confirm",
        category: categoryPick.value,
        title,
        detail,
        status: "waiting",
      });
      void vscode.window.showInformationMessage("已写入修复跟进时间线");
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void store.init().then(() => fixTracker.refresh());
    }),
  );
}

export function deactivate(): void {}
