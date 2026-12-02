import * as fs from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { FIX_LOG_RELATIVE_POSIX } from "./fixLogSpec.js";
import type {
  BugFixRecord,
  EntryStatus,
  FixLogStoreFile,
  IssueCategory,
  TimelineAuthor,
  TimelineEntry,
  TimelineKind,
} from "./types.js";

/** 本机路径分隔符写法；提示词请用 FIX_LOG_RELATIVE_POSIX。 */
export const LOG_RELATIVE_PATH = path.join(
  ...FIX_LOG_RELATIVE_POSIX.split("/"),
);

function emptyStore(): FixLogStoreFile {
  return { version: 1, bugs: [] };
}

function nowIso(): string {
  return new Date().toISOString();
}

function bugKey(product: string, bugId: string): string {
  return `${product.trim()}#${String(bugId).trim()}`;
}

export class FixLogStore {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<FixLogStoreFile>();
  readonly onDidChange = this.onDidChangeEmitter.event;

  private cache: FixLogStoreFile = emptyStore();
  private watcher: vscode.FileSystemWatcher | undefined;
  private workspaceFolder: vscode.WorkspaceFolder | undefined;

  get data(): FixLogStoreFile {
    return this.cache;
  }

  get logUri(): vscode.Uri | undefined {
    if (!this.workspaceFolder) return undefined;
    return vscode.Uri.file(path.join(this.workspaceFolder.uri.fsPath, LOG_RELATIVE_PATH));
  }

  async init(): Promise<void> {
    this.workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    await this.reload();
    this.setupWatcher();
  }

  dispose(): void {
    this.watcher?.dispose();
    this.onDidChangeEmitter.dispose();
  }

  private setupWatcher(): void {
    this.watcher?.dispose();
    if (!this.workspaceFolder) return;

    const pattern = new vscode.RelativePattern(
      this.workspaceFolder,
      LOG_RELATIVE_PATH.replace(/\\/g, "/"),
    );
    this.watcher = vscode.workspace.createFileSystemWatcher(pattern);
    const refresh = () => {
      void this.reload();
    };
    this.watcher.onDidChange(refresh);
    this.watcher.onDidCreate(refresh);
    this.watcher.onDidDelete(() => {
      this.cache = emptyStore();
      this.onDidChangeEmitter.fire(this.cache);
    });
  }

  async reload(): Promise<FixLogStoreFile> {
    this.workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    const uri = this.logUri;
    if (!uri) {
      this.cache = emptyStore();
      this.onDidChangeEmitter.fire(this.cache);
      return this.cache;
    }

    try {
      const raw = await fs.readFile(uri.fsPath, "utf8");
      const parsed = JSON.parse(raw) as FixLogStoreFile;
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.bugs)) {
        this.cache = emptyStore();
      } else {
        this.cache = parsed;
      }
    } catch {
      this.cache = emptyStore();
    }

    this.onDidChangeEmitter.fire(this.cache);
    return this.cache;
  }

  private async persist(): Promise<void> {
    const uri = this.logUri;
    if (!uri) {
      throw new Error("未打开工作区，无法写入修复跟进日志");
    }

    const dir = path.dirname(uri.fsPath);
    await fs.mkdir(dir, { recursive: true });
    const text = `${JSON.stringify(this.cache, null, 2)}\n`;
    await fs.writeFile(uri.fsPath, text, "utf8");
    this.onDidChangeEmitter.fire(this.cache);
  }

  ensureBug(product: string, bugId: string, bugTitle = ""): BugFixRecord {
    const id = bugKey(product, bugId);
    let bug = this.cache.bugs.find((b) => b.id === id);
    if (!bug) {
      const stamp = nowIso();
      bug = {
        id,
        product: product.trim(),
        bugId: String(bugId).trim(),
        bugTitle: bugTitle.trim(),
        createdAt: stamp,
        updatedAt: stamp,
        timeline: [],
      };
      this.cache.bugs.unshift(bug);
    } else if (bugTitle.trim() && !bug.bugTitle) {
      bug.bugTitle = bugTitle.trim();
    }
    return bug;
  }

  async addTimelineEntry(input: {
    product: string;
    bugId: string;
    bugTitle?: string;
    by: TimelineAuthor;
    kind: TimelineKind;
    category: IssueCategory;
    title: string;
    detail: string;
    status?: EntryStatus;
    relatedEntryId?: string;
  }): Promise<TimelineEntry> {
    const bug = this.ensureBug(input.product, input.bugId, input.bugTitle ?? "");
    const entry: TimelineEntry = {
      id: randomUUID(),
      at: nowIso(),
      by: input.by,
      kind: input.kind,
      category: input.category,
      title: input.title.trim(),
      detail: input.detail.trim(),
      status: input.status ?? (input.kind === "pending_confirm" ? "waiting" : "confirmed"),
      relatedEntryId: input.relatedEntryId,
    };
    bug.timeline.push(entry);
    bug.updatedAt = entry.at;
    await this.persist();
    return entry;
  }

  async updateEntryStatus(
    bugIdKey: string,
    entryId: string,
    status: EntryStatus,
  ): Promise<void> {
    const bug = this.cache.bugs.find((b) => b.id === bugIdKey || b.bugId === bugIdKey);
    if (!bug) throw new Error(`未找到 Bug 记录: ${bugIdKey}`);
    const entry = bug.timeline.find((e) => e.id === entryId);
    if (!entry) throw new Error(`未找到时间线条目: ${entryId}`);
    entry.status = status;
    bug.updatedAt = nowIso();
    await this.persist();
  }

  async confirmEntry(
    bugRecordId: string,
    entryId: string,
    userNote: string,
  ): Promise<void> {
    const bug = this.cache.bugs.find((b) => b.id === bugRecordId);
    if (!bug) throw new Error("未找到 Bug 记录");
    const pending = bug.timeline.find((e) => e.id === entryId);
    if (!pending) throw new Error("未找到待确认条目");

    pending.status = "confirmed";
    const stamp = nowIso();
    bug.timeline.push({
      id: randomUUID(),
      at: stamp,
      by: "user",
      kind: "user_confirm",
      category: pending.category,
      title: `确认：${pending.title}`,
      detail: userNote.trim() || `用户确认处理「${pending.title}」`,
      status: "confirmed",
      relatedEntryId: pending.id,
    });
    bug.updatedAt = stamp;
    await this.persist();
  }

  async markFixed(
    bugRecordId: string,
    entryId: string | undefined,
    summary: string,
    by: TimelineAuthor = "user",
  ): Promise<void> {
    const bug = this.cache.bugs.find((b) => b.id === bugRecordId);
    if (!bug) throw new Error("未找到 Bug 记录");

    if (entryId) {
      const target = bug.timeline.find((e) => e.id === entryId);
      if (target) target.status = "fixed";
    }

    const stamp = nowIso();
    const related = entryId
      ? bug.timeline.find((e) => e.id === entryId)
      : undefined;

    bug.timeline.push({
      id: randomUUID(),
      at: stamp,
      by,
      kind: "fix_success",
      category: related?.category ?? "other",
      title: related ? `修复成功：${related.title}` : "修复成功",
      detail: summary.trim() || "用户确认思路后已修复成功",
      status: "fixed",
      relatedEntryId: entryId,
    });
    bug.updatedAt = stamp;
    await this.persist();
  }

  async openLogFile(): Promise<void> {
    const uri = this.logUri;
    if (!uri) {
      void vscode.window.showWarningMessage("请先打开一个工作区文件夹");
      return;
    }
    if (this.cache.bugs.length === 0) {
      await this.persist();
    }
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false });
  }
}
