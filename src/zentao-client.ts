export type ZenTaoConfig = {
  baseUrl: string;
  account: string;
  password: string;
};

export type ZenTaoBug = {
  id: number | string;
  title: string;
  status?: string;
  severity?: number | string;
  pri?: number | string;
  type?: string;
  steps?: string;
  product?: number | string;
  project?: number | string;
  projectName?: string;
  execution?: number | string;
  executionName?: string;
  module?: number | string;
  openedBy?: string;
  openedDate?: string;
  assignedTo?: string;
  assignedDate?: string;
  deadline?: string | null;
  resolvedBy?: string;
  resolvedDate?: string | null;
  resolution?: string;
  keywords?: string;
  storyTitle?: string;
  [key: string]: unknown;
};

type ZenTaoEnvelope = {
  status?: string;
  data?: unknown;
  reason?: string;
  message?: string;
  locate?: string;
  md5?: string;
};

function stripHtml(html: string | undefined): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function pickString(obj: Record<string, unknown> | null, key: string): string {
  if (!obj) return "";
  const value = obj[key];
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  const nested = asRecord(value);
  if (nested) {
    if (typeof nested.realname === "string") return nested.realname;
    if (typeof nested.account === "string") return nested.account;
    if (nested.id != null) return String(nested.id);
  }
  return "";
}

export function summarizeBug(bug: ZenTaoBug) {
  const raw = bug as Record<string, unknown>;
  return {
    id: Number(bug.id),
    title: bug.title,
    status: bug.status ?? "",
    severity: bug.severity ?? "",
    priority: bug.pri ?? "",
    type: bug.type ?? "",
    product: bug.product ?? "",
    project: bug.projectName || bug.project || "",
    execution: bug.executionName || bug.execution || "",
    module: bug.module ?? "",
    openedBy: pickString(raw, "openedBy"),
    openedDate: bug.openedDate ?? "",
    assignedTo: pickString(raw, "assignedTo"),
    assignedDate: bug.assignedDate ?? "",
    deadline: bug.deadline ?? "",
    resolvedBy: pickString(raw, "resolvedBy"),
    resolvedDate: bug.resolvedDate ?? "",
    resolution: bug.resolution ?? "",
    keywords: bug.keywords ?? "",
    storyTitle: bug.storyTitle ?? "",
    steps: stripHtml(typeof bug.steps === "string" ? bug.steps : undefined),
  };
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (
    !(trimmed.startsWith("{") || trimmed.startsWith("[") || trimmed.startsWith('"'))
  ) {
    return value;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

export class ZenTaoClient {
  private baseUrl: string;
  private account: string;
  private password: string;
  private sessionId: string | null = null;
  private loggedIn = false;

  constructor(config: Partial<ZenTaoConfig> & { baseUrl: string }) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.account = config.account?.trim() ?? "";
    this.password = config.password ?? "";
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  hasCredentials(): boolean {
    return Boolean(this.account && this.password);
  }

  isLoggedIn(): boolean {
    return this.loggedIn && this.hasCredentials();
  }

  getAccount(): string {
    return this.account;
  }

  setBaseUrl(baseUrl: string): void {
    const next = baseUrl.replace(/\/+$/, "");
    if (next !== this.baseUrl) {
      this.baseUrl = next;
      this.sessionId = null;
      this.loggedIn = false;
    }
  }

  setCredentials(account: string, password: string): void {
    this.account = account.trim();
    this.password = password;
    this.sessionId = null;
    this.loggedIn = false;
  }

  clearCredentials(): void {
    this.account = "";
    this.password = "";
    this.sessionId = null;
    this.loggedIn = false;
  }

  async loginWithCredentials(account: string, password: string): Promise<void> {
    this.setCredentials(account, password);
    await this.login();
  }

  private cookieHeader(): string {
    if (!this.sessionId) return "";
    return `zentaosid=${this.sessionId}`;
  }

  private async fetchRaw(
    path: string,
    init: RequestInit = {},
  ): Promise<{ status: number; text: string; setCookies: string[] }> {
    const url = path.startsWith("http")
      ? path
      : `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

    const headers = new Headers(init.headers);
    const cookie = this.cookieHeader();
    if (cookie) headers.set("Cookie", cookie);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/x-www-form-urlencoded");
    }

    const response = await fetch(url, { ...init, headers });
    const text = await response.text();

    const headerAny = response.headers as Headers & {
      getSetCookie?: () => string[];
    };
    const setCookies =
      typeof headerAny.getSetCookie === "function"
        ? headerAny.getSetCookie()
        : [response.headers.get("set-cookie")].filter(
            (v): v is string => typeof v === "string" && v.length > 0,
          );

    return {
      status: response.status,
      text,
      setCookies,
    };
  }

  private extractSessionFromSetCookies(setCookies: string[]): string | null {
    for (const line of setCookies) {
      const match = /zentaosid=([^;]+)/i.exec(line);
      if (match?.[1]) return match[1];
    }
    return null;
  }

  private async ensureSession(): Promise<void> {
    if (this.sessionId) return;

    const { status, text } = await this.fetchRaw("/?mode=getconfig");
    if (status >= 400) {
      throw new Error(`获取禅道 session 失败（HTTP ${status}）: ${text.slice(0, 300)}`);
    }

    let config: { sessionID?: string; sessionName?: string };
    try {
      config = JSON.parse(text);
    } catch {
      throw new Error(`获取禅道 session 失败：响应不是 JSON。原文: ${text.slice(0, 300)}`);
    }

    if (!config.sessionID) {
      throw new Error("获取禅道 session 失败：响应缺少 sessionID");
    }
    this.sessionId = config.sessionID;
  }

  private async login(): Promise<void> {
    if (!this.hasCredentials()) {
      throw new Error(
        "尚未登录禅道。请先调用 zentao_login，向用户索取账号和密码后再查询。",
      );
    }

    await this.ensureSession();
    if (this.loggedIn) return;

    const body = new URLSearchParams({
      account: this.account,
      password: this.password,
    });

    const { status, text, setCookies } = await this.fetchRaw("/user-login.json", {
      method: "POST",
      body: body.toString(),
    });

    const newSid = this.extractSessionFromSetCookies(setCookies);
    if (newSid) this.sessionId = newSid;

    let envelope: ZenTaoEnvelope;
    try {
      envelope = JSON.parse(text);
    } catch {
      throw new Error(
        `禅道登录失败：响应不是 JSON（HTTP ${status}）。原文: ${text.slice(0, 300)}`,
      );
    }

    if (envelope.status === "failed") {
      throw new Error(
        `禅道登录失败: ${envelope.reason || envelope.message || text}`,
      );
    }

    // 登录接口偶发仍返回登录表单 JSON；用账号字段或后续受保护请求再判定。
    const data = parseMaybeJson(envelope.data);
    const dataObj = asRecord(data);
    if (dataObj?.title && String(dataObj.title).includes("登录") && !dataObj.user) {
      throw new Error("禅道登录失败：仍停留在登录页，请检查账号密码");
    }

    this.loggedIn = true;
  }

  private async requestJson(path: string): Promise<unknown> {
    await this.login();

    const { status, text } = await this.fetchRaw(path);
    if (status >= 400) {
      throw new Error(`禅道接口错误（HTTP ${status} ${path}）: ${text.slice(0, 300)}`);
    }

    let envelope: ZenTaoEnvelope;
    try {
      envelope = JSON.parse(text);
    } catch {
      throw new Error(`禅道接口返回非 JSON（${path}）: ${text.slice(0, 300)}`);
    }

    if (envelope.status === "failed") {
      throw new Error(envelope.reason || envelope.message || `请求失败: ${path}`);
    }

    const data = parseMaybeJson(envelope.data ?? envelope);

    // 未登录时常见返回 locate 到登录页
    const locateObj = asRecord(data);
    if (locateObj?.locate && String(locateObj.locate).includes("user-login")) {
      this.loggedIn = false;
      this.sessionId = null;
      await this.login();
      return this.requestJson(path);
    }

    return data;
  }

  async getBug(bugId: number): Promise<ZenTaoBug> {
    const data = await this.requestJson(`/bug-view-${bugId}.json`);
    const record = asRecord(data);
    const bug =
      asRecord(record?.bug) ||
      asRecord(record?.data) ||
      record;

    if (!bug || bug.id == null) {
      throw new Error(`未找到 Bug #${bugId}，或当前账号无权查看`);
    }

    return bug as ZenTaoBug;
  }

  async listProductBugs(
    productId: number,
    options: {
      page?: number;
      limit?: number;
      status?: string;
    } = {},
  ): Promise<{
    page: number;
    total: number;
    limit: number;
    bugs: ZenTaoBug[];
  }> {
    const page = options.page ?? 1;
    const limit = options.limit ?? 20;
    const status = options.status || "all";

    // PATH_INFO: bug-browse-{productID}-0-{orderBy}-{recTotal}-{recPerPage}-{pageID}-{browseType}
    // 不同小版本参数位略有差异，优先常用 browse 入口，再兜底。
    const candidates = [
      `/bug-browse-${productId}-0-status,id_desc-0-${limit}-${page}-${status}.json`,
      `/bug-browse-${productId}.json`,
      `/bug-browse-${productId}-0-${status}.json`,
    ];

    let lastError: unknown;
    for (const path of candidates) {
      try {
        const data = await this.requestJson(path);
        const record = asRecord(data);
        const bugsRaw =
          (record?.bugs as unknown) ??
          (record?.bugList as unknown) ??
          (asRecord(record?.data)?.bugs as unknown) ??
          [];

        const bugsList = Array.isArray(bugsRaw)
          ? bugsRaw
          : Object.values(asRecord(bugsRaw) ?? {});

        const bugs = bugsList
          .map((item) => asRecord(item))
          .filter((item): item is Record<string, unknown> => !!item && item.id != null)
          .map((item) => item as ZenTaoBug);

        const pager = asRecord(record?.pager);
        return {
          page: Number(pager?.pageID ?? page),
          total: Number(pager?.recTotal ?? bugs.length),
          limit: Number(pager?.recPerPage ?? limit),
          bugs,
        };
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`获取产品 ${productId} 的 Bug 列表失败`);
  }

  async listProducts(page = 1, limit = 50): Promise<{
    page?: number;
    total?: number;
    limit?: number;
    products?: Array<{ id: number | string; name: string; status?: string }>;
  }> {
    const candidates = [
      `/product-all-${page}-${limit}-all.json`,
      `/product-all.json`,
      `/product-index.json`,
      `/product-browse.json`,
    ];

    let lastError: unknown;
    for (const path of candidates) {
      try {
        const data = await this.requestJson(path);
        const record = asRecord(data);
        const productsRaw =
          (record?.products as unknown) ??
          (asRecord(record?.data)?.products as unknown) ??
          [];

        const list = Array.isArray(productsRaw)
          ? productsRaw
          : Object.values(asRecord(productsRaw) ?? {});

        const products = list
          .map((item) => asRecord(item))
          .filter((item): item is Record<string, unknown> => !!item && item.id != null)
          .map((item) => ({
            id: item.id as number | string,
            name: String(item.name ?? item.title ?? item.id),
            status: item.status ? String(item.status) : "",
          }));

        const pager = asRecord(record?.pager);
        return {
          page: Number(pager?.pageID ?? page),
          total: Number(pager?.recTotal ?? products.length),
          limit: Number(pager?.recPerPage ?? limit),
          products,
        };
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError instanceof Error ? lastError : new Error("获取产品列表失败");
  }
}

export function loadBaseUrlFromEnv(): string {
  const baseUrl =
    process.env.ZENTAO_URL?.trim() || "https://zentao.shlongyi.cn";
  return baseUrl.replace(/\/+$/, "");
}

/** 可选：若环境变量里已有账号密码，启动时预填（仍推荐运行时登录）。 */
export function loadOptionalCredentialsFromEnv(): {
  account?: string;
  password?: string;
} {
  const account = process.env.ZENTAO_ACCOUNT?.trim();
  const password = process.env.ZENTAO_PASSWORD;
  return {
    account: account || undefined,
    password: password || undefined,
  };
}
