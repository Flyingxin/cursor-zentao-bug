import * as vscode from "vscode";
import { buildDoubtPrompt } from "./doubtPrompt.js";
import type { BugSummary } from "./zentao-client.js";
import { FixLogStore } from "./fixLogStore.js";
import { ZenTaoSession } from "./ZenTaoSession.js";
import {
  CATEGORY_LABELS,
  KIND_LABELS,
  type IssueCategory,
  type TimelineAuthor,
} from "./types.js";

type BugsListCache = {
  productId: string;
  productName: string;
  page: number;
  total: number;
  limit?: number;
  bugs: unknown[];
  assignees: string[];
  priorities: string[];
};

export class FixTrackerViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = "zentaoBug.fixTracker";

  private view?: vscode.WebviewView;
  private selectedProductId = "";
  private selectedProductName = "";
  private detailPanels = new Map<string, vscode.WebviewPanel>();
  /** Bug 列表内存缓存：侧边栏再次打开时直接回填，不重复打接口。 */
  private bugsListCache: BugsListCache | null = null;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly store: FixLogStore,
    private readonly session: ZenTaoSession,
  ) {
    this.store.onDidChange(() => this.postLogData());
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = webviewView;
    // 侧边栏只保留内容区，不显示「修复跟进」等可折叠抽屉标题
    webviewView.title = "";
    webviewView.description = undefined;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")],
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (message) => {
      try {
        await this.handleMessage(message);
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        this.notify(text, "error");
        await this.postAuthState();
      }
    });

    // 不在此处 bootstrap：html 刚注入时 JS 尚未监听 message，推送会丢。
    // 等 webview post("ready") 后再推送。
  }

  refresh(): void {
    void this.store.ensureLoaded().then(() => this.postLogData());
  }

  /** 侧边栏内 toast，约 3 秒自动关闭；无 webview 时回退到系统通知。 */
  private notify(
    message: string,
    kind: "info" | "warn" | "error" = "info",
  ): void {
    const text = String(message ?? "").trim();
    if (!text) return;
    if (this.view) {
      void this.view.webview.postMessage({ type: "showToast", message: text, kind });
      return;
    }
    if (kind === "error") void vscode.window.showErrorMessage(text);
    else if (kind === "warn") void vscode.window.showWarningMessage(text);
    else void vscode.window.showInformationMessage(text);
  }

  private async bootstrap(): Promise<void> {
    // 先保证全局日志已读入，再推给 webview（不要等禅道登录）
    await this.store.ensureLoaded();
    this.postLogData();

    const restored = await this.session.tryRestore();
    await this.postAuthState();
    // 登录恢复后日志可能未变，再推一次以免 ready 竞态丢包
    this.postLogData();
    if (restored) {
      // 有缓存则只回填；无缓存才首次拉取（点「刷新」才会强制重拉）
      await this.hydrateZenTaoFromCacheOrFetch();
    }
  }

  /** 用内存缓存回填产品/Bug；缓存为空时再请求接口。 */
  private async hydrateZenTaoFromCacheOrFetch(): Promise<void> {
    if (!this.view || !this.session.isLoggedIn()) return;

    const products = await this.session.listProducts(); // 命中 session 缓存则不打接口
    await this.view.webview.postMessage({ type: "setProducts", products });

    if (this.bugsListCache) {
      await this.view.webview.postMessage({
        type: "setBugs",
        ...this.bugsListCache,
      });
      return;
    }

    // 首次进入：拉一次 Bug 列表
    await this.view.webview.postMessage({ type: "autoLoadBugs" });
  }

  /** 强制刷新产品 + 触发列表重载（登录首次 / 用户点「刷新」）。 */
  private async refreshZenTao(options?: { announce?: boolean }): Promise<void> {
    if (!this.view || !this.session.isLoggedIn()) return;
    const products = await this.session.listProducts({ force: true });
    await this.view.webview.postMessage({ type: "setProducts", products });
    if (!products.length) {
      this.notify(
        "已登录，但未解析到产品。请确认账号有产品权限；若网页能看到产品，把禅道版本发我继续兼容。",
        "warn",
      );
      return;
    }
    if (options?.announce !== false) {
      this.notify(`已刷新：${products.length} 个产品，正在更新 Bug 列表…`);
    }
    this.bugsListCache = null;
    await this.view.webview.postMessage({ type: "autoLoadBugs" });
  }

  private async postAuthState(): Promise<void> {
    if (!this.view) return;
    await this.view.webview.postMessage({
      type: "authState",
      loggedIn: this.session.isLoggedIn(),
      account: this.session.account,
      selfName: this.session.selfName,
      baseUrl: this.session.baseUrl,
      role: this.session.devRole,
      roleLabel: this.session.devRoleLabel,
      frontendPath: this.session.frontendPath,
      backendPath: this.session.backendPath,
    });
  }

  private async postProjectPaths(): Promise<void> {
    if (!this.view) return;
    await this.view.webview.postMessage({
      type: "projectPaths",
      frontendPath: this.session.frontendPath,
      backendPath: this.session.backendPath,
    });
  }

  private async pickFolder(title: string): Promise<string | undefined> {
    const result = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: "选择",
      title,
    });
    return result?.[0]?.fsPath;
  }

  /** 设置角色；全栈缺路径时提示并返回 false。 */
  private async ensureRoleReadyForPrompt(role: string): Promise<boolean> {
    await this.session.setDevRole(role);
    if (role === "fullstack" && !this.session.hasFullstackPaths()) {
      this.notify(
        "全栈角色需先填写前端与后端项目路径，才能复制提示词并一并修改。",
        "warn",
      );
      if (this.view) {
        await this.view.webview.postMessage({
          type: "roleState",
          role: this.session.devRole,
          roleLabel: this.session.devRoleLabel,
          frontendPath: this.session.frontendPath,
          backendPath: this.session.backendPath,
          requirePaths: true,
        });
      }
      return false;
    }
    return true;
  }

  private postLogData(): void {
    if (!this.view) return;
    void this.view.webview.postMessage({
      type: "setLogData",
      store: this.store.data,
      labels: {
        category: CATEGORY_LABELS,
        kind: KIND_LABELS,
      },
    });
  }

  private async handleMessage(message: Record<string, unknown>): Promise<void> {
    switch (message.type) {
      case "ready":
        await this.bootstrap();
        break;
      case "login":
        await this.session.login({
          baseUrl: String(message.baseUrl ?? ""),
          account: String(message.account ?? ""),
          password: String(message.password ?? ""),
        });
        this.bugsListCache = null;
        await this.postAuthState();
        await this.refreshZenTao({ announce: false });
        this.notify("禅道登录成功（凭证仅保存在本机扩展密钥库）");
        break;
      case "logout":
        await this.session.logout();
        this.selectedProductId = "";
        this.selectedProductName = "";
        this.bugsListCache = null;
        await this.postAuthState();
        if (this.view) {
          await this.view.webview.postMessage({ type: "setProducts", products: [] });
          await this.view.webview.postMessage({
            type: "setBugs",
            bugs: [],
            assignees: [],
            priorities: [],
            page: 1,
            total: 0,
          });
        }
        break;
      case "refreshZenTao":
        await this.refreshZenTao();
        break;
      case "loadBugs": {
        this.selectedProductId = String(message.productId ?? "");
        this.selectedProductName = String(message.productName ?? "");
        const result = await this.session.listBugs({
          productId: this.selectedProductId,
          productName: this.selectedProductName,
          page: Number(message.page ?? 1),
          status: String(message.status ?? "unclosed"),
          assignee: String(message.assignee ?? "all"),
          priority: String(message.priority ?? "all"),
        });
        this.bugsListCache = {
          ...result,
          productId: this.selectedProductId,
          productName: this.selectedProductName,
        };
        if (this.view) {
          await this.view.webview.postMessage({
            type: "setBugs",
            ...this.bugsListCache,
          });
        }
        if (!result.bugs.length) {
          this.notify(
            "当前筛选条件下没有 Bug。可切换状态/人员/优先级后再点「刷新」。",
            "warn",
          );
        }
        break;
      }
      case "getBugDetail": {
        const bugId = String(message.bugId ?? "");
        const productName =
          String(message.productName ?? "") || this.selectedProductName;
        try {
          const summary = await this.session.getBugDetail(bugId, productName);
          if (this.view) {
            await this.view.webview.postMessage({
              type: "bugDetail",
              bugId,
              summary,
            });
          }
        } catch (error) {
          if (this.view) {
            await this.view.webview.postMessage({
              type: "bugDetail",
              bugId,
              summary: null,
              error: error instanceof Error ? error.message : String(error),
            });
          }
          throw error;
        }
        break;
      }
      case "openBugWindow": {
        const bugId = String(message.bugId ?? "");
        const productName =
          String(message.productName ?? "") || this.selectedProductName;
        const summary = await this.session.getBugDetail(bugId, productName);
        await this.openBugDetailPanel(summary);
        break;
      }
      case "setDevRole": {
        const role = await this.session.setDevRole(String(message.role ?? ""));
        if (this.view) {
          await this.view.webview.postMessage({
            type: "roleState",
            role,
            roleLabel: this.session.devRoleLabel,
            frontendPath: this.session.frontendPath,
            backendPath: this.session.backendPath,
          });
        }
        break;
      }
      case "setProjectPaths": {
        await this.session.setProjectPaths({
          frontendPath: String(message.frontendPath ?? ""),
          backendPath: String(message.backendPath ?? ""),
        });
        await this.postProjectPaths();
        break;
      }
      case "pickFrontendPath": {
        const path = await this.pickFolder("选择前端项目目录");
        if (path) {
          await this.session.setProjectPaths({ frontendPath: path });
          await this.postProjectPaths();
        }
        break;
      }
      case "pickBackendPath": {
        const path = await this.pickFolder("选择后端项目目录");
        if (path) {
          await this.session.setProjectPaths({ backendPath: path });
          await this.postProjectPaths();
        }
        break;
      }
      case "copyBugPrompt": {
        const bugId = String(message.bugId ?? "");
        const productName =
          String(message.productName ?? "") || this.selectedProductName;
        const role = String(message.role ?? "") || this.session.devRole;
        if (!(await this.ensureRoleReadyForPrompt(role))) break;
        const { prompt, summary } = await this.session.buildBugFixPrompt(
          bugId,
          productName,
          role,
        );
        await vscode.env.clipboard.writeText(prompt);
        this.notify(
          `已复制 Bug #${summary.id} 提示词（角色：${this.session.devRoleLabel}）。请到 Agent 对话 Ctrl+V。`,
        );
        break;
      }
      case "copyAllBugPrompts": {
        const role = String(message.role ?? "") || this.session.devRole;
        if (!(await this.ensureRoleReadyForPrompt(role))) break;
        const rawItems = Array.isArray(message.items) ? message.items : [];
        const items = rawItems
          .map((item) => {
            const row = item as { bugId?: unknown; productName?: unknown };
            const productName = String(row.productName ?? "").trim();
            return {
              bugId: String(row.bugId ?? "").trim(),
              productName:
                productName && productName !== "全部产品"
                  ? productName
                  : this.selectedProductName !== "全部产品"
                    ? this.selectedProductName
                    : "",
            };
          })
          .filter((item) => item.bugId);
        if (!items.length) {
          this.notify("当前筛选结果为空，没有可复制的提示词。", "warn");
          break;
        }
        let prompt = "";
        let okCount = 0;
        let failed: string[] = [];
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: "正在批量生成 Bug 提示词",
            cancellable: false,
          },
          async (progress) => {
            progress.report({ message: `拉取 ${items.length} 个 Bug 详情…` });
            const result = await this.session.buildBatchBugFixPrompt(items, role);
            prompt = result.prompt;
            okCount = result.summaries.length;
            failed = result.failed;
          },
        );
        if (!okCount || !prompt.trim()) {
          this.notify(
            `全部提示词生成失败：${failed.slice(0, 3).join("；") || "无有效 Bug"}`,
            "error",
          );
          break;
        }
        await vscode.env.clipboard.writeText(prompt);
        const failHint = failed.length
          ? `；失败 ${failed.length} 个：${failed.slice(0, 3).join("；")}`
          : "";
        this.notify(
          `已复制 ${okCount} 个 Bug 提示词（公共规范已去重，角色：${this.session.devRoleLabel}）${failHint}。请到 Agent Ctrl+V。`,
        );
        break;
      }
      case "copyDoubtPrompt": {
        const bugRecordId = String(message.bugRecordId ?? "");
        const entryId = String(message.entryId ?? "");
        const role = String(message.role ?? "") || this.session.devRole;
        await this.session.setDevRole(role);
        const bug = this.store.data.bugs.find((b) => b.id === bugRecordId);
        const entry = bug?.timeline.find((e) => e.id === entryId);
        if (!bug || !entry) {
          this.notify("未找到对应存疑记录", "error");
          break;
        }
        if (
          role === "fullstack" &&
          entry.category === "cross_layer" &&
          !this.session.hasFullstackPaths()
        ) {
          this.notify(
            "该存疑为多端联动：全栈请先补齐前后端项目路径，再复制提示词继续修改。",
            "warn",
          );
          if (this.view) {
            await this.view.webview.postMessage({
              type: "roleState",
              role: this.session.devRole,
              roleLabel: this.session.devRoleLabel,
              frontendPath: this.session.frontendPath,
              backendPath: this.session.backendPath,
              requirePaths: true,
            });
          }
          // 仍允许复制「仅讨论/确认」提示词，但会标注路径未齐
        }
        const prompt = buildDoubtPrompt({
          bug,
          entry,
          role: this.session.devRole,
          roleLabel: this.session.devRoleLabel,
          frontendPath: this.session.frontendPath,
          backendPath: this.session.backendPath,
          fixLogAbsolutePath: this.store.logAbsolutePath,
          extensionRoot: this.extensionUri.fsPath,
        });
        await vscode.env.clipboard.writeText(prompt);
        this.notify(
          `已复制存疑提示词：Bug #${bug.bugId} / ${CATEGORY_LABELS[entry.category] || entry.category}。请到 Agent Ctrl+V。`,
        );
        break;
      }
      case "refreshLog":
        await this.store.reload();
        this.postLogData();
        break;
      case "openLogFile":
        await this.store.openLogFile();
        break;
      case "toast":
        this.notify(
          String(message.message ?? ""),
          message.kind === "error" || message.kind === "warn"
            ? message.kind
            : "info",
        );
        break;
      case "addPending": {
        const detail = String(message.detail ?? "").trim();
        if (!detail) {
          this.notify("存疑理由不能为空", "warn");
          return;
        }
        await this.store.addTimelineEntry({
          product: String(message.product ?? ""),
          bugId: String(message.bugId ?? ""),
          bugTitle: String(message.bugTitle ?? ""),
          by: (message.by as TimelineAuthor) || "user",
          kind: "pending_confirm",
          category: (message.category as IssueCategory) || "other",
          title: String(message.title ?? ""),
          detail,
          status: "waiting",
        });
        this.notify("已登记待确认项");
        break;
      }
      case "confirmEntry": {
        const note = await vscode.window.showInputBox({
          title: "确认处理思路",
          prompt: "可选：写下你确认的改法 / 补充说明",
          placeHolder: "例如：先补后端字段再改前端默认值",
        });
        if (note === undefined) return;
        await this.store.confirmEntry(
          String(message.bugRecordId),
          String(message.entryId),
          note,
        );
        this.notify("已记录用户确认");
        break;
      }
      case "markFixed": {
        const summary = await vscode.window.showInputBox({
          title: "记录修复成功",
          prompt: "必填：修复理由（根因与改动要点，便于「完成」筛选追溯）",
          placeHolder: "例如：补齐 createOrder 入参 userId，前端同步传参",
          validateInput: (value) =>
            value.trim() ? undefined : "必须填写修复理由",
        });
        if (summary === undefined) return;
        if (!summary.trim()) {
          this.notify("修复理由不能为空", "warn");
          return;
        }
        await this.store.markFixed(
          String(message.bugRecordId),
          message.entryId ? String(message.entryId) : undefined,
          summary.trim(),
          "user",
        );
        this.notify("已记录修复成功");
        break;
      }
      case "cancelEntry":
        await this.store.updateEntryStatus(
          String(message.bugRecordId),
          String(message.entryId),
          "cancelled",
        );
        break;
      case "deleteBug": {
        const bugRecordId = String(message.bugRecordId ?? "").trim();
        const bug = this.store.data.bugs.find((b) => b.id === bugRecordId);
        if (!bug) {
          this.notify("未找到该登记 Bug", "warn");
          break;
        }
        const ok = await vscode.window.showWarningMessage(
          `删除登记 Bug #${bug.bugId}「${bug.bugTitle || "无标题"}」？仅清除本机跟进记录，不影响禅道。`,
          { modal: true },
          "删除",
        );
        if (ok !== "删除") break;
        const deleted = await this.store.deleteBug(bugRecordId);
        this.notify(
          deleted ? `已删除登记 Bug #${bug.bugId}` : "未找到该登记 Bug",
          deleted ? "info" : "warn",
        );
        break;
      }
      case "deleteProductBugs": {
        const product = String(message.product ?? "").trim();
        if (!product) {
          this.notify("产品名为空，无法删除", "warn");
          break;
        }
        const count = this.store.data.bugs.filter(
          (b) => ((b.product || "").trim() || "未命名产品") === product,
        ).length;
        if (!count) {
          this.notify(`「${product}」下没有登记 Bug`, "warn");
          break;
        }
        const ok = await vscode.window.showWarningMessage(
          `一键删除产品「${product}」下全部 ${count} 条登记 Bug？仅清除本机跟进记录，不影响禅道。`,
          { modal: true },
          "全部删除",
        );
        if (ok !== "全部删除") break;
        const removed = await this.store.deleteBugsByProduct(product);
        this.notify(
          removed > 0
            ? `已删除「${product}」下 ${removed} 条登记 Bug`
            : `「${product}」下没有可删记录`,
          removed > 0 ? "info" : "warn",
        );
        break;
      }
      default:
        break;
    }
  }

  private async openBugDetailPanel(summary: BugSummary): Promise<void> {
    const key = String(summary.id);
    const existing = this.detailPanels.get(key);
    if (existing) {
      existing.reveal(vscode.ViewColumn.Beside, true);
      existing.webview.html = this.getBugDetailHtml(summary);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "zentaoBug.detail",
      `Bug #${summary.id}`,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.detailPanels.set(key, panel);
    panel.webview.html = this.getBugDetailHtml(summary);
    panel.webview.onDidReceiveMessage(async (message) => {
      if (message.type === "copyBugPrompt") {
        const { prompt } = await this.session.buildBugFixPrompt(
          String(summary.id),
          summary.productName || this.selectedProductName,
          this.session.devRole,
        );
        await vscode.env.clipboard.writeText(prompt);
        this.notify(`已复制 Bug #${summary.id} 提示词，请到 Agent 对话 Ctrl+V。`);
      }
    });
    panel.onDidDispose(() => {
      this.detailPanels.delete(key);
    });
  }

  private getBugDetailHtml(summary: BugSummary): string {
    const product = summary.productName || summary.product || "-";
    const images = summary.imageUrls
      .map(
        (url, i) =>
          `<li><a href="${escapeAttr(url)}">图片 ${i + 1}</a><div class="url">${escapeHtml(url)}</div></li>`,
      )
      .join("");
    const videos = summary.videoUrls
      .map(
        (url, i) =>
          `<li><a href="${escapeAttr(url)}">视频 ${i + 1}</a><div class="url">${escapeHtml(url)}</div></li>`,
      )
      .join("");

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 20px; line-height: 1.5; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; color: var(--vscode-descriptionForeground); font-size: 12px; }
    .badge { border: 1px solid color-mix(in srgb, var(--vscode-foreground) 20%, transparent); border-radius: 999px; padding: 2px 8px; }
    .card { border: 1px solid color-mix(in srgb, var(--vscode-foreground) 18%, transparent); border-radius: 8px; padding: 14px; margin-bottom: 14px; }
    .card h2 { font-size: 14px; margin: 0 0 8px; }
    pre { white-space: pre-wrap; margin: 0; font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; }
    .url { word-break: break-all; color: var(--vscode-descriptionForeground); font-size: 12px; margin-top: 2px; }
    button { font: inherit; padding: 8px 12px; border: none; border-radius: 6px; cursor: pointer; background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
    ul { margin: 0; padding-left: 18px; }
  </style>
</head>
<body>
  <h1>Bug #${escapeHtml(String(summary.id))} ${escapeHtml(summary.title)}</h1>
  <div class="meta">
    <span class="badge">产品 ${escapeHtml(String(product))}</span>
    <span class="badge">状态 ${escapeHtml(summary.status || "-")}</span>
    <span class="badge">优先级 P${escapeHtml(String(summary.priority || "-"))}</span>
    <span class="badge">指派 ${escapeHtml(summary.assignedTo || "未指派")}</span>
    <span class="badge">创建 ${escapeHtml(summary.openedBy || "-")}</span>
  </div>
  <p><button id="copyBtn">复制修复提示词</button></p>
  <div class="card"><h2>重现步骤 / 详情</h2><pre>${escapeHtml(summary.steps || "（无）")}</pre></div>
  <div class="card"><h2>图片 URL</h2>${images ? `<ul>${images}</ul>` : "<div>（无）</div>"}</div>
  <div class="card"><h2>视频 URL</h2>${videos ? `<ul>${videos}</ul>` : "<div>（无）</div>"}</div>
  <script>
    const vscode = acquireVsCodeApi();
    document.getElementById('copyBtn').addEventListener('click', () => {
      vscode.postMessage({ type: 'copyBugPrompt' });
    });
  </script>
</body>
</html>`;
  }

  private getHtml(webview: vscode.Webview): string {
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "fix-tracker.css"),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "fix-tracker.js"),
    );
    const nonce = getNonce();
    const categoryOptions = (
      Object.entries(CATEGORY_LABELS) as [IssueCategory, string][]
    )
      .map(([value, label]) => `<option value="${value}">${label}</option>`)
      .join("");

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>禅道 Bug</title>
</head>
<body>
  <div class="tabs">
    <button class="tab active" data-tab="bugs">Bug 列表</button>
    <button class="tab" data-tab="log">修复跟进</button>
  </div>

  <section id="panel-bugs" class="panel active">
    <div id="loginBox" class="card">
      <h3>登录禅道</h3>
      <p class="hint">账号密码仅存本机扩展密钥库，不会写入提示词，也不会交给 AI。</p>
      <div class="form-grid">
        <label>地址<input id="baseUrl" value="https://zentao.shlongyi.cn" /></label>
        <label>账号<input id="account" autocomplete="username" /></label>
        <label>密码<input id="password" type="password" autocomplete="current-password" /></label>
      </div>
      <div class="form-actions">
        <button class="primary" id="btnLogin">登录</button>
      </div>
    </div>

    <div id="sessionBox" class="card hidden">
      <div class="session-row">
        <div class="session-left">
          <div class="session-user">
            <div class="session-name-row">
              <div class="bug-title" id="sessionAccount"></div>
              <button class="ghost btn-xs" id="btnLogout">退出</button>
            </div>
            <div class="bug-sub" id="sessionBase"></div>
          </div>
        </div>
        <div class="session-right">
          <button class="primary btn-sm" id="btnLoadBugs" title="刷新产品与 Bug 列表">刷新</button>
        </div>
      </div>
      <div class="filters-bar">
        <button type="button" class="ghost btn-sm" id="btnToggleFilters">收起筛选</button>
        <span class="filters-summary hint" id="filtersSummary"></span>
      </div>
      <div id="filtersWrap" class="filters-wrap">
        <div class="form-grid filters">
          <label>产品
            <select id="productSelect"><option value="all">全部产品</option></select>
          </label>
          <label>状态
            <select id="statusSelect">
              <option value="unclosed">未关闭</option>
              <option value="all">全部</option>
              <option value="active">激活</option>
              <option value="resolved">已解决</option>
              <option value="closed">已关闭</option>
            </select>
          </label>
          <label>人员
            <select id="assigneeSelect"><option value="all">全部人员</option></select>
          </label>
          <label>优先级
            <select id="prioritySelect"><option value="all">全部优先级</option></select>
          </label>
          <label>开发角色
            <select id="roleSelect">
              <option value="frontend">前端</option>
              <option value="backend">后端</option>
              <option value="fullstack">全栈</option>
            </select>
          </label>
        </div>
        <div id="fullstackPaths" class="fullstack-paths hidden">
          <div class="hint">全栈需填写前后端项目路径后，才能复制提示词并联动修改。</div>
          <div class="path-row">
            <label>前端路径
              <input id="frontendPath" placeholder="例如 D:\\projects\\web-app" />
            </label>
            <button class="btn-sm" id="btnPickFrontend" type="button">选择</button>
          </div>
          <div class="path-row">
            <label>后端路径
              <input id="backendPath" placeholder="例如 D:\\projects\\api-server" />
            </label>
            <button class="btn-sm" id="btnPickBackend" type="button">选择</button>
          </div>
        </div>
      </div>
      <input class="search" id="bugSearch" placeholder="Bug 号（如 101,102,103）或标题关键词" />
      <div class="list-toolbar">
        <div class="hint bugs-meta" id="bugsMeta"></div>
        <button class="primary btn-sm" id="btnCopyAllPrompts" title="按当前筛选结果，依次拉取并复制全部修复提示词">复制全部提示词</button>
      </div>
      <div id="bugList" class="bug-card-list"></div>
      <div class="empty" id="bugsEmpty">登录后默认加载全部产品未关闭 Bug。每个 Bug 一张卡片：可展开详情、开窗口查看，或复制提示词。</div>
    </div>
  </section>

  <section id="panel-log" class="panel">
    <div class="toolbar">
      <button class="primary" id="btnAdd">登记待确认</button>
      <button id="btnRefresh">刷新</button>
      <button class="ghost" id="btnOpenFile">打开日志文件</button>
    </div>

    <div class="form-panel" id="formPanel">
      <h3>登记待确认 / 待完善</h3>
      <p class="hint" id="pendingFormHint">产品与 Bug 号来自侧边栏已加载列表及修复跟进已有记录；若选项为空，请先在「Bug 列表」加载对应产品。存疑理由必填。</p>
      <div class="form-grid">
        <label>产品名<select id="fProduct"><option value="">请选择产品</option></select></label>
        <label>Bug 号<select id="fBugId"><option value="">请先选择产品</option></select></label>
        <label>Bug 标题（可选）<input id="fBugTitle" placeholder="选择 Bug 后自动填入" /></label>
        <label>类型<select id="fCategory">${categoryOptions}</select></label>
        <label>记录人<select id="fBy"><option value="user">用户</option><option value="ai">AI</option></select></label>
        <label>短标题<input id="fTitle" placeholder="一句话说明问题" /></label>
        <label>存疑理由（必填）<textarea id="fDetail" placeholder="需要用户确认的原因、影响面、建议方向…"></textarea></label>
      </div>
      <div class="form-actions">
        <button class="ghost" id="btnCancelForm">取消</button>
        <button class="primary" id="btnSubmitForm">写入时间线</button>
      </div>
    </div>

    <div class="log-filter-bar" role="tablist" aria-label="修复跟进状态筛选">
      <button type="button" class="log-filter-chip active" data-log-filter="all" id="logFilterAll">全部</button>
      <button type="button" class="log-filter-chip" data-log-filter="doubt" id="logFilterDoubt">存疑</button>
      <button type="button" class="log-filter-chip" data-log-filter="done" id="logFilterDone">完成</button>
      <span class="hint log-filter-meta" id="logFilterMeta"></span>
    </div>
    <input class="search" id="search" placeholder="搜索产品 / Bug 号 / 标题" />
    <div class="empty" id="empty">暂无记录。存疑与修复成功（含理由）都会写入本机全局日志，可按「存疑 / 完成」筛选追溯。</div>
    <div id="list"></div>
  </section>

  <div id="toastHost" class="toast-host" aria-live="polite"></div>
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

function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/'/g, "&#39;");
}
