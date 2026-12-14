import * as fs from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { FIX_LOG_FILE_NAME } from "./fixLogSpec.js";
import type {
  BugFixRecord,
  EntryStatus,
  FixLogStoreFile,
  IssueCategory,
  TimelineAuthor,
  TimelineEntry,
  TimelineKind,
} from "./types.js";

function emptyStore(): FixLogStoreFile {
  return { version: 1, bugs: [] };
}

function nowIso(): string {
  return new Date().toISOString();
}

function bugKey(product: string, bugId: string): string {
  return `${product.trim()}#${String(bugId).trim()}`;
}

/**
 * 修复跟进数据：存扩展 globalStorage（本机离线、跨项目共享），不写工作区。
 */
export class FixLogStore {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<FixLogStoreFile>();
  readonly onDidChange = this.onDidChangeEmitter.event;

  private cache: FixLogStoreFile = emptyStore();
  private watcher: vscode.FileSystemWatcher | undefined;
  private initPromise: Promise<void> | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {}

  get data(): FixLogStoreFile {
    return this.cache;
  }

  /** 始终指向 globalStorage 下的数据文件。 */
  get logUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.context.globalStorageUri, FIX_LOG_FILE_NAME);
  }

  get logAbsolutePath(): string {
    return this.logUri.fsPath;
  }

  /** 确保已从全局文件加载完成（可重复调用）。 */
  async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.doInit();
    }
    await this.initPromise;
  }

  /** 侧边栏打开时调用：等待 init，并再读一次磁盘，避免竞态拿到空缓存。 */
  async ensureLoaded(): Promise<FixLogStoreFile> {
    await this.init();
    return this.reload();
  }

  private async doInit(): Promise<void> {
    await fs.mkdir(this.context.globalStorageUri.fsPath, { recursive: true });
    await this.migrateFromWorkspaceIfNeeded();
    await this.reload();
    this.setupWatcher();
  }

  dispose(): void {
    this.watcher?.dispose();
    this.onDidChangeEmitter.dispose();
  }

  private setupWatcher(): void {
    this.watcher?.dispose();
    const pattern = new vscode.RelativePattern(
      this.context.globalStorageUri,
      FIX_LOG_FILE_NAME,
    );
    this.watcher = vscode.workspace.createFileSystemWatcher(pattern);
    const refresh = () => {
      void this.reload();
    };
    this.watcher.onDidChange(refresh);
    this.watcher.onDidCreate(refresh);
    // Windows 上保存文件可能误报 delete；以磁盘为准，勿直接清空缓存
    this.watcher.onDidDelete(() => {
      void this.reload();
    });
  }

  /**
   * 把当前工作区遗留的 `.cursor/zentao-fix-log.json` 合并进全局库（不删旧文件）。
   * - 全局为空：整份迁入
   * - 全局已有：按 bug.id 补缺，不覆盖已有条目
   */
  private async migrateFromWorkspaceIfNeeded(): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) return;
    const legacy = path.join(
      folder.uri.fsPath,
      ".cursor",
      "zentao-fix-log.json",
    );

    let legacyStore: FixLogStoreFile | undefined;
    try {
      const raw = await fs.readFile(legacy, "utf8");
      const parsed = JSON.parse(raw) as FixLogStoreFile;
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.bugs)) return;
      if (parsed.bugs.length === 0) return;
      legacyStore = parsed;
    } catch {
      return;
    }

    const globalPath = this.logAbsolutePath;
    let globalStore: FixLogStoreFile = emptyStore();
    try {
      const existing = await fs.readFile(globalPath, "utf8");
      const parsed = JSON.parse(existing) as FixLogStoreFile;
      if (parsed?.version === 1 && Array.isArray(parsed.bugs)) {
        globalStore = parsed;
      }
    } catch {
      // 全局尚无文件
    }

    const existingIds = new Set(globalStore.bugs.map((b) => b.id));
    const toAdd = legacyStore.bugs.filter((b) => b.id && !existingIds.has(b.id));
    if (toAdd.length === 0) return;

    const merged: FixLogStoreFile = {
      version: 1,
      bugs: [...globalStore.bugs, ...toAdd],
    };
    await fs.mkdir(path.dirname(globalPath), { recursive: true });
    await fs.writeFile(
      globalPath,
      `${JSON.stringify(merged, null, 2)}\n`,
      "utf8",
    );
    void vscode.window.showInformationMessage(
      `已将工作区旧修复跟进日志合并到本机全局存储（新增 ${toAdd.length} 条 Bug，合计 ${merged.bugs.length} 条）。`,
    );
  }

  async reload(): Promise<FixLogStoreFile> {
    const uri = this.logUri;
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
    const detail = input.detail.trim();
    if (
      (input.kind === "pending_confirm" || input.kind === "fix_success") &&
      !detail
    ) {
      throw new Error(
        input.kind === "pending_confirm"
          ? "存疑理由不能为空"
          : "修复理由不能为空",
      );
    }
    const bug = this.ensureBug(input.product, input.bugId, input.bugTitle ?? "");
    const entry: TimelineEntry = {
      id: randomUUID(),
      at: nowIso(),
      by: input.by,
      kind: input.kind,
      category: input.category,
      title: input.title.trim(),
      detail,
      status:
        input.status ??
        (input.kind === "pending_confirm"
          ? "waiting"
          : input.kind === "fix_success"
            ? "fixed"
            : "confirmed"),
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

    const reason = summary.trim();
    if (!reason) {
      throw new Error("修复理由不能为空");
    }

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
      detail: reason,
      status: "fixed",
      relatedEntryId: entryId,
    });
    bug.updatedAt = stamp;
    await this.persist();
  }

  /** 删除单个登记 Bug（含其时间线）。返回是否删除成功。 */
  async deleteBug(bugRecordId: string): Promise<boolean> {
    const id = String(bugRecordId || "").trim();
    if (!id) return false;
    const before = this.cache.bugs.length;
    this.cache.bugs = this.cache.bugs.filter((b) => b.id !== id);
    if (this.cache.bugs.length === before) return false;
    await this.persist();
    return true;
  }

  /**
   * 按产品名删除该产品下全部登记 Bug。
   * @returns 删除条数
   */
  async deleteBugsByProduct(product: string): Promise<number> {
    const name = String(product || "").trim();
    if (!name) return 0;
    const before = this.cache.bugs.length;
    this.cache.bugs = this.cache.bugs.filter(
      (b) => productLabelOf(b) !== name,
    );
    const removed = before - this.cache.bugs.length;
    if (removed > 0) await this.persist();
    return removed;
  }

  async openLogFile(): Promise<void> {
    const uri = this.logUri;
    if (this.cache.bugs.length === 0) {
      await this.persist();
    }
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false });
  }
}

function productLabelOf(bug: BugFixRecord): string {
  return (bug.product || "").trim() || "未命名产品";
}
