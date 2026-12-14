import * as path from "node:path";
import * as vscode from "vscode";
import {
  ZenTaoClient,
  buildBatchFixPrompt,
  buildFixPrompt,
  formatProductLabel,
  summarizeBug,
  type BugSummary,
  type FixPromptOptions,
} from "./zentao-client.js";
import { FIX_LOG_FILE_NAME } from "./fixLogSpec.js";
import {
  DEV_ROLE_LABELS,
  isDevRole,
  type DevRole,
} from "./roles.js";

const SECRET_ACCOUNT = "zentao.account";
const SECRET_PASSWORD = "zentao.password";
const STATE_BASE_URL = "zentao.baseUrl";
const STATE_DEV_ROLE = "zentao.devRole";
const STATE_FRONTEND_PATH = "zentao.frontendPath";
const STATE_BACKEND_PATH = "zentao.backendPath";
const DEFAULT_BASE_URL = "https://zentao.shlongyi.cn";
const DEFAULT_DEV_ROLE: DevRole = "frontend";

export type ProductItem = { id: string; name: string; status?: string };
export type BugListItem = {
  id: string;
  title: string;
  status: string;
  assignedTo: string;
  severity: string;
  priority: string;
  productId?: string;
  productName?: string;
};

export class ZenTaoSession {
  private client: ZenTaoClient;
  private ready = false;
  /** 产品 ID → 名称，避免提示词里产品只显示数字。 */
  private readonly productNameById = new Map<string, string>();
  /** 产品列表内存缓存；进入侧边栏复用，点「刷新」时强制更新。 */
  private productsCache: ProductItem[] | null = null;

  constructor(private readonly context: vscode.ExtensionContext) {
    const baseUrl =
      this.context.globalState.get<string>(STATE_BASE_URL) || DEFAULT_BASE_URL;
    this.client = new ZenTaoClient({ baseUrl });
  }

  private rememberProduct(id: string, name: string): void {
    const pid = String(id || "").trim();
    const pname = String(name || "").trim();
    if (!pid || !pname || pname === "全部产品" || /^\d+$/.test(pname)) return;
    this.productNameById.set(pid, pname);
  }

  resolveProductName(
    productName?: string,
    productId?: string | number,
  ): string {
    const rawName = String(productName ?? "").trim();
    const id = String(productId ?? "").trim();
    if (rawName && rawName !== "全部产品" && !/^\d+$/.test(rawName)) {
      if (id) this.rememberProduct(id, rawName);
      return rawName;
    }
    const fromId = id ? this.productNameById.get(id) : undefined;
    const fromNameAsId =
      rawName && /^\d+$/.test(rawName)
        ? this.productNameById.get(rawName)
        : undefined;
    return formatProductLabel(fromId || fromNameAsId || rawName, id || rawName);
  }

  get baseUrl(): string {
    return this.client.getBaseUrl();
  }

  get account(): string {
    return this.client.getAccount();
  }

  /** 当前登录用户显示名（真实姓名优先）。 */
  get selfName(): string {
    return this.client.getSelfLabel();
  }

  get devRole(): DevRole {
    const saved = this.context.globalState.get<string>(STATE_DEV_ROLE);
    return isDevRole(saved) ? saved : DEFAULT_DEV_ROLE;
  }

  get devRoleLabel(): string {
    return DEV_ROLE_LABELS[this.devRole];
  }

  async setDevRole(role: string): Promise<DevRole> {
    const next = isDevRole(role) ? role : DEFAULT_DEV_ROLE;
    await this.context.globalState.update(STATE_DEV_ROLE, next);
    return next;
  }

  get frontendPath(): string {
    return (
      this.context.workspaceState.get<string>(STATE_FRONTEND_PATH) ||
      this.context.globalState.get<string>(STATE_FRONTEND_PATH) ||
      ""
    ).trim();
  }

  get backendPath(): string {
    return (
      this.context.workspaceState.get<string>(STATE_BACKEND_PATH) ||
      this.context.globalState.get<string>(STATE_BACKEND_PATH) ||
      ""
    ).trim();
  }

  async setProjectPaths(input: {
    frontendPath?: string;
    backendPath?: string;
  }): Promise<{ frontendPath: string; backendPath: string }> {
    if (input.frontendPath !== undefined) {
      const value = input.frontendPath.trim();
      await this.context.workspaceState.update(STATE_FRONTEND_PATH, value);
      await this.context.globalState.update(STATE_FRONTEND_PATH, value);
    }
    if (input.backendPath !== undefined) {
      const value = input.backendPath.trim();
      await this.context.workspaceState.update(STATE_BACKEND_PATH, value);
      await this.context.globalState.update(STATE_BACKEND_PATH, value);
    }
    return {
      frontendPath: this.frontendPath,
      backendPath: this.backendPath,
    };
  }

  hasFullstackPaths(): boolean {
    return Boolean(this.frontendPath && this.backendPath);
  }

  isLoggedIn(): boolean {
    return this.ready && this.client.isLoggedIn();
  }

  async tryRestore(): Promise<boolean> {
    // 本窗口内已登录则不再打登录接口
    if (this.isLoggedIn()) return true;

    const account = await this.context.secrets.get(SECRET_ACCOUNT);
    const password = await this.context.secrets.get(SECRET_PASSWORD);
    const baseUrl =
      this.context.globalState.get<string>(STATE_BASE_URL) || DEFAULT_BASE_URL;
    this.client.setBaseUrl(baseUrl);
    if (!account || !password) {
      this.ready = false;
      return false;
    }
    try {
      await this.client.loginWithCredentials(account, password);
      this.ready = true;
      return true;
    } catch {
      this.ready = false;
      return false;
    }
  }

  async login(input: {
    baseUrl: string;
    account: string;
    password: string;
  }): Promise<void> {
    const baseUrl = (input.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    await this.context.globalState.update(STATE_BASE_URL, baseUrl);
    await this.context.secrets.store(SECRET_ACCOUNT, input.account.trim());
    await this.context.secrets.store(SECRET_PASSWORD, input.password);
    this.client.setBaseUrl(baseUrl);
    await this.client.loginWithCredentials(input.account.trim(), input.password);
    this.ready = true;
  }

  async logout(): Promise<void> {
    this.client.clearCredentials();
    this.ready = false;
    this.productsCache = null;
    this.productNameById.clear();
    await this.context.secrets.delete(SECRET_ACCOUNT);
    await this.context.secrets.delete(SECRET_PASSWORD);
  }

  private ensureReady(): void {
    if (!this.isLoggedIn()) {
      throw new Error("尚未登录禅道，请先在侧边栏登录");
    }
  }

  async listProducts(options?: { force?: boolean }): Promise<ProductItem[]> {
    this.ensureReady();
    if (!options?.force && this.productsCache) {
      return this.productsCache;
    }
    const result = await this.client.listProducts(1, 100);
    const products = (result.products ?? []).map((p) => {
      const item = {
        id: String(p.id),
        name: p.name,
        status: p.status,
      };
      this.rememberProduct(item.id, item.name);
      return item;
    });
    this.productsCache = products;
    return products;
  }

  async listBugs(input: {
    productId: string;
    productName?: string;
    page?: number;
    limit?: number;
    status?: string;
    assignee?: string;
    priority?: string;
  }): Promise<{
    page: number;
    total: number;
    limit: number;
    bugs: BugListItem[];
    assignees: string[];
    priorities: string[];
  }> {
    this.ensureReady();
    const page = input.page ?? 1;
    const limit = input.limit ?? 100;
    const status = input.status || "unclosed";
    const allProducts = !input.productId || input.productId === "all";

    let productTargets: ProductItem[];
    if (allProducts) {
      productTargets = await this.listProducts();
    } else {
      // 名称缺失或误传成数字 ID 时，用产品列表缓存解析成真实名称（如「先见AI」）
      if (!this.productNameById.has(String(input.productId))) {
        try {
          await this.listProducts();
        } catch {
          // 拉产品失败时仍用入参，避免整页不可用
        }
      }
      const resolvedName = this.resolveProductName(
        input.productName,
        input.productId,
      );
      productTargets = [
        {
          id: String(input.productId),
          name: resolvedName,
        },
      ];
    }

    const mergedUsers: Record<string, string> = {};
    const mergedBugs: BugListItem[] = [];
    let total = 0;

    const results = await Promise.allSettled(
      productTargets.map(async (product) => {
        const result = await this.client.listProductBugs(Number(product.id), {
          page,
          limit: allProducts ? Math.min(limit, 50) : limit,
          status,
        });
        return { product, result };
      }),
    );

    const fetchErrors: string[] = [];
    for (const item of results) {
      if (item.status !== "fulfilled") {
        fetchErrors.push(
          item.reason instanceof Error
            ? item.reason.message
            : String(item.reason),
        );
        continue;
      }
      const { product, result } = item.value;
      Object.assign(mergedUsers, result.users || {});
      total += Number(result.total || result.bugs.length);
      for (const bug of result.bugs) {
        const summary = summarizeBug(bug, this.client.getBaseUrl(), {
          ...mergedUsers,
          ...result.users,
        });
        this.rememberProduct(String(product.id), product.name);
        mergedBugs.push({
          id: String(summary.id),
          title: summary.title,
          status: summary.status,
          assignedTo: summary.assignedTo || "未指派",
          severity: String(summary.severity ?? ""),
          priority: String(summary.priority ?? ""),
          productId: String(product.id),
          productName: product.name,
        });
      }
    }

    // 全部产品都失败时，不要静默成「0 条」
    if (
      productTargets.length > 0 &&
      mergedBugs.length === 0 &&
      fetchErrors.length === productTargets.length
    ) {
      throw new Error(
        `拉取 Bug 列表失败：${fetchErrors[0] || "未知错误"}`,
      );
    }

    let bugs = mergedBugs;
    const assigneesFromBugs = bugs.map((b) => b.assignedTo).filter(Boolean);
    const assigneesFromUsers = Object.values(mergedUsers).filter(Boolean);
    const assignees = [
      ...new Set([...assigneesFromUsers, ...assigneesFromBugs]),
    ].sort((a, b) => {
      if (a === "未指派") return 1;
      if (b === "未指派") return -1;
      return a.localeCompare(b, "zh-CN");
    });

    const priorities = [
      ...new Set(
        bugs
          .map((b) => b.priority)
          .filter((p) => p !== "" && p !== "undefined" && p !== "null"),
      ),
    ].sort((a, b) => Number(a) - Number(b));

    if (input.assignee && input.assignee !== "all") {
      bugs = bugs.filter((b) => b.assignedTo === input.assignee);
    }
    if (input.priority && input.priority !== "all") {
      bugs = bugs.filter((b) => String(b.priority) === String(input.priority));
    }

    return {
      page,
      total: allProducts ? bugs.length : total,
      limit,
      bugs,
      assignees,
      priorities,
    };
  }

  async getBugDetail(
    bugId: string,
    productName = "",
  ): Promise<BugSummary> {
    this.ensureReady();
    const bug = await this.client.getBug(Number(bugId));
    const summary = summarizeBug(bug, this.client.getBaseUrl());
    summary.productName = this.resolveProductName(
      productName || summary.productName,
      summary.product,
    );
    return summary;
  }

  private buildPromptOptions(): FixPromptOptions {
    return {
      baseUrl: this.client.getBaseUrl(),
      role: this.devRole,
      roleLabel: this.devRoleLabel,
      frontendPath: this.frontendPath,
      backendPath: this.backendPath,
      fixLogAbsolutePath: path.join(
        this.context.globalStorageUri.fsPath,
        FIX_LOG_FILE_NAME,
      ),
      extensionRoot: this.context.extensionUri.fsPath,
    };
  }

  async buildBugFixPrompt(
    bugId: string,
    productName: string,
    role?: string,
  ): Promise<{ prompt: string; summary: BugSummary }> {
    if (role) {
      await this.setDevRole(role);
    }
    const summary = await this.getBugDetail(bugId, productName);
    const prompt = buildFixPrompt(summary, {
      ...this.buildPromptOptions(),
      productName: summary.productName,
    });
    return { prompt, summary };
  }

  async buildBatchBugFixPrompt(
    items: Array<{ bugId: string; productName?: string }>,
    role?: string,
  ): Promise<{ prompt: string; summaries: BugSummary[]; failed: string[] }> {
    if (role) {
      await this.setDevRole(role);
    }
    const summaries: BugSummary[] = [];
    const failed: string[] = [];
    for (const item of items) {
      try {
        const summary = await this.getBugDetail(
          item.bugId,
          item.productName || "",
        );
        summaries.push(summary);
      } catch (error) {
        failed.push(
          `#${item.bugId}（${error instanceof Error ? error.message : String(error)}）`,
        );
      }
    }
    const prompt = buildBatchFixPrompt(summaries, this.buildPromptOptions());
    return { prompt, summaries, failed };
  }
}
