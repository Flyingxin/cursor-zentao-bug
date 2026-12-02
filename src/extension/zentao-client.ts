import { buildRulesPathSection } from "./promptRules.js";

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

export function absolutizeUrl(url: string, baseUrl: string): string {
  const raw = url.trim();
  if (!raw || raw.startsWith("data:")) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return `https:${raw}`;
  const base = baseUrl.replace(/\/+$/, "");
  if (raw.startsWith("/")) return `${base}${raw}`;
  return `${base}/${raw}`;
}

/** 从 HTML 中提取图片 / 视频地址，并补全为绝对 URL。 */
export function extractMediaUrls(
  html: string | undefined,
  baseUrl: string,
): { images: string[]; videos: string[] } {
  if (!html) return { images: [], videos: [] };

  const images = new Set<string>();
  const videos = new Set<string>();

  const push = (bucket: Set<string>, value: string | undefined) => {
    if (!value) return;
    const abs = absolutizeUrl(value.replace(/&amp;/g, "&"), baseUrl);
    if (abs) bucket.add(abs);
  };

  for (const match of html.matchAll(
    /<img\b[^>]*?\b(?:src|data-src|data-original)=["']([^"']+)["'][^>]*>/gi,
  )) {
    push(images, match[1]);
  }

  for (const match of html.matchAll(
    /<(?:video|source)\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi,
  )) {
    push(videos, match[1]);
  }

  for (const match of html.matchAll(
    /href=["']([^"']+\.(?:png|jpe?g|gif|webp|bmp|svg)(?:\?[^"']*)?)["']/gi,
  )) {
    push(images, match[1]);
  }

  for (const match of html.matchAll(
    /href=["']([^"']+\.(?:mp4|webm|mov|m4v)(?:\?[^"']*)?)["']/gi,
  )) {
    push(videos, match[1]);
  }

  return { images: [...images], videos: [...videos] };
}

function collectAttachmentUrls(
  bug: ZenTaoBug,
  baseUrl: string,
): { images: string[]; videos: string[] } {
  const images = new Set<string>();
  const videos = new Set<string>();
  const raw = bug as Record<string, unknown>;
  const candidates = [raw.files, raw.images, raw.attachments, raw.fileList];

  const visit = (value: unknown) => {
    if (!value) return;
    if (typeof value === "string") {
      const lower = value.toLowerCase();
      const abs = absolutizeUrl(value, baseUrl);
      if (/\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(lower)) images.add(abs);
      else if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(lower)) videos.add(abs);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const obj = asRecord(value);
    if (!obj) return;
    const url =
      (typeof obj.url === "string" && obj.url) ||
      (typeof obj.webPath === "string" && obj.webPath) ||
      (typeof obj.pathname === "string" && obj.pathname) ||
      (typeof obj.path === "string" && obj.path) ||
      (typeof obj.src === "string" && obj.src) ||
      "";
    const title = String(obj.title ?? obj.name ?? obj.extension ?? "");
    if (url) {
      const abs = absolutizeUrl(url, baseUrl);
      const hint = `${url} ${title}`.toLowerCase();
      if (/\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(hint)) images.add(abs);
      else if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(hint)) videos.add(abs);
      else if (/image|img|png|jpg|jpeg|gif|webp/.test(hint)) images.add(abs);
      else if (/video|mp4|webm/.test(hint)) videos.add(abs);
    }
    Object.values(obj).forEach((child) => {
      if (child && typeof child === "object") visit(child);
    });
  };

  candidates.forEach(visit);
  return { images: [...images], videos: [...videos] };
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
    if (typeof nested.realname === "string" && nested.realname.trim()) {
      return nested.realname.trim();
    }
    if (typeof nested.account === "string" && nested.account.trim()) {
      return nested.account.trim();
    }
    if (nested.id != null && String(nested.id) !== "0") return String(nested.id);
  }
  return "";
}

/** 解析指派人；users 为 account→姓名 映射时优先显示姓名。 */
export function resolvePersonLabel(
  value: unknown,
  users?: Record<string, string>,
): string {
  if (value == null || value === "" || value === "closed" || value === "0") {
    return "未指派";
  }
  if (typeof value === "string" || typeof value === "number") {
    const key = String(value).trim();
    if (!key || key === "closed") return "未指派";
    return users?.[key] || key;
  }
  const nested = asRecord(value);
  if (!nested) return "未指派";
  const account = String(nested.account ?? "").trim();
  const realname = String(nested.realname ?? nested.name ?? "").trim();
  if (realname) return realname;
  if (account) return users?.[account] || account;
  if (nested.id != null && String(nested.id) !== "0") {
    const id = String(nested.id);
    return users?.[id] || id;
  }
  return "未指派";
}

/** 从 bug-browse 等响应中提取人员字典（account → 显示名）。 */
export function extractUserMap(data: unknown): Record<string, string> {
  const root = asRecord(data);
  const nested = asRecord(root?.data);
  const buckets = [root?.users, root?.members, nested?.users, nested?.members];
  const map: Record<string, string> = {};

  for (const bucket of buckets) {
    if (!bucket) continue;
    if (Array.isArray(bucket)) {
      for (const item of bucket) {
        const row = asRecord(item);
        if (!row) continue;
        const account = String(row.account ?? row.id ?? "").trim();
        const name = String(row.realname ?? row.name ?? account).trim();
        if (account && name) map[account] = name;
      }
      continue;
    }
    const obj = asRecord(bucket);
    if (!obj) continue;
    for (const [account, value] of Object.entries(obj)) {
      if (typeof value === "string" || typeof value === "number") {
        map[account] = String(value);
        continue;
      }
      const row = asRecord(value);
      if (!row) continue;
      const key = String(row.account ?? account).trim();
      const name = String(row.realname ?? row.name ?? key).trim();
      if (key && name) map[key] = name;
    }
  }
  return map;
}

export type BugSummary = {
  id: number;
  title: string;
  status: string;
  severity: string | number;
  priority: string | number;
  type: string;
  product: string | number;
  productName?: string;
  project: string | number;
  execution: string | number;
  module: string | number;
  openedBy: string;
  openedDate: string;
  assignedTo: string;
  assignedDate: string;
  deadline: string | number | null | undefined;
  resolvedBy: string;
  resolvedDate: string | number | null | undefined;
  resolution: string;
  keywords: string;
  storyTitle: string;
  steps: string;
  imageUrls: string[];
  videoUrls: string[];
};

export function summarizeBug(
  bug: ZenTaoBug,
  baseUrl = "",
  users?: Record<string, string>,
): BugSummary {
  const raw = bug as Record<string, unknown>;
  const stepsHtml = typeof bug.steps === "string" ? bug.steps : undefined;
  const fromHtml = extractMediaUrls(stepsHtml, baseUrl);
  const fromFiles = baseUrl
    ? collectAttachmentUrls(bug, baseUrl)
    : { images: [], videos: [] };

  const imageUrls = [...new Set([...fromHtml.images, ...fromFiles.images])];
  const videoUrls = [...new Set([...fromHtml.videos, ...fromFiles.videos])];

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
    openedBy: resolvePersonLabel(raw.openedBy, users),
    openedDate: bug.openedDate ?? "",
    assignedTo: resolvePersonLabel(raw.assignedTo, users),
    assignedDate: bug.assignedDate ?? "",
    deadline: bug.deadline ?? "",
    resolvedBy: resolvePersonLabel(raw.resolvedBy, users),
    resolvedDate: bug.resolvedDate ?? "",
    resolution: bug.resolution ?? "",
    keywords: bug.keywords ?? "",
    storyTitle: bug.storyTitle ?? "",
    steps: stripHtml(stepsHtml),
    imageUrls,
    videoUrls,
  };
}

export type FixPromptOptions = {
  productName?: string;
  baseUrl?: string;
  role?: string;
  roleLabel?: string;
  frontendPath?: string;
  backendPath?: string;
  /** 扩展 globalStorage 下修复跟进 JSON 的本机绝对路径 */
  fixLogAbsolutePath?: string;
  /** 扩展安装根目录绝对路径；用于拼出 rules/*.md 本机路径 */
  extensionRoot?: string;
};

/** 产品展示名：优先名称，避免提示词里只出现数字产品 ID。 */
export function formatProductLabel(
  productName?: string | number | null,
  productId?: string | number | null,
): string {
  const name = String(productName ?? "").trim();
  const id = String(productId ?? "").trim();
  const nameIsNumeric = /^\d+$/.test(name);
  const usefulName =
    name && name !== "全部产品" && name !== "（未知）" && !nameIsNumeric
      ? name
      : "";
  if (usefulName) {
    return id && id !== usefulName ? `${usefulName}` : usefulName;
  }
  if (id) return `产品#${id}`;
  if (name) return name;
  return "（未知产品）";
}

/** 公共规范：只列扩展内规则文件绝对路径 + 角色/日志数据路径。 */
export function buildCommonFixPromptSection(options: FixPromptOptions): string {
  return buildRulesPathSection({
    extensionRoot: options.extensionRoot,
    fixLogAbsolutePath: options.fixLogAbsolutePath,
    role: options.role,
    roleLabel: options.roleLabel,
    frontendPath: options.frontendPath,
    backendPath: options.backendPath,
  });
}

/** 单个 Bug 的差异信息（不含公共规范）。 */
export function buildBugFactSection(
  summary: BugSummary,
  options: FixPromptOptions = {},
): string {
  const productLabel = formatProductLabel(
    options.productName || summary.productName,
    summary.product,
  );
  const roleLabel = options.roleLabel?.trim() || options.role?.trim() || "未指定";
  const lines: string[] = [
    `产品：${productLabel}`,
    `Bug：#${summary.id} ${summary.title}`,
    `状态：${summary.status || "（未知）"}`,
    `严重程度：${summary.severity || "-"} / 优先级：${summary.priority || "-"}`,
    `类型：${summary.type || "-"}`,
    `指派给：${summary.assignedTo || "-"}`,
    `由谁创建：${summary.openedBy || "-"}`,
    `项目/执行：${summary.project || "-"} / ${summary.execution || "-"}`,
    `开发角色：${roleLabel}`,
  ];

  if (options.baseUrl) {
    lines.push(
      `禅道地址：${options.baseUrl.replace(/\/+$/, "")}/bug-view-${summary.id}.html`,
    );
  }

  lines.push("", "【重现步骤 / 详情】", summary.steps || "（无文字步骤）");

  if (summary.imageUrls.length) {
    lines.push("", "【图片 URL】");
    summary.imageUrls.forEach((url, i) => lines.push(`${i + 1}. ${url}`));
    lines.push(
      "（说明：图片链接可能需登录才能打开；若你无法访问，请告诉我，我再补截图。）",
    );
  }

  if (summary.videoUrls.length) {
    lines.push("", "【视频 URL】");
    summary.videoUrls.forEach((url, i) => lines.push(`${i + 1}. ${url}`));
    lines.push("（说明：视频请以关键帧/文字为准；无法在线观看时我会补充说明。）");
  }

  return lines.join("\n");
}

/** 生成可粘贴到 Cursor Agent 的单 Bug 修复提示词（不含账号密码）。 */
export function buildFixPrompt(
  summary: BugSummary,
  options: FixPromptOptions = {},
): string {
  return [
    "请按禅道 Bug 工作流处理下面这个 Bug（先按序阅读规范文件，再分析；不要一上来就改代码）。",
    buildCommonFixPromptSection(options),
    "",
    "######## Bug ########",
    buildBugFactSection(summary, options),
  ].join("\n");
}

/**
 * 批量提示词：规范文件路径只列一次，其后按 Bug 列出差异信息。
 */
export function buildBatchFixPrompt(
  summaries: BugSummary[],
  options: FixPromptOptions = {},
): string {
  if (summaries.length === 0) return "";
  if (summaries.length === 1) {
    return buildFixPrompt(summaries[0]!, options);
  }

  const lines: string[] = [
    `请按禅道 Bug 工作流处理下面 ${summaries.length} 个 Bug（先按序阅读规范文件，再分析；不要一上来就改代码）。`,
    "- 请按出现顺序逐个处理；每个先分析，有存疑先写日志再处理下一个；未确认前不要改代码。",
    "- 下方规范文件路径只列一次；各 Bug 段落仅含差异信息。",
    "",
    buildCommonFixPromptSection(options),
    "",
    "######## Bug 清单 ########",
  ];

  for (const summary of summaries) {
    const productLabel = formatProductLabel(
      options.productName || summary.productName,
      summary.product,
    );
    const factOptions: FixPromptOptions = {
      ...options,
      productName: summary.productName || options.productName,
    };
    lines.push(
      "",
      `========== Bug #${summary.id} ${summary.title || ""}（${productLabel}） ==========`,
      buildBugFactSection(summary, factOptions),
    );
  }

  return lines.join("\n");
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
  private realname = "";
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

  /** 优先真实姓名，没有则退回账号。用于人员筛选项默认选中「自己」。 */
  getSelfLabel(): string {
    return (this.realname || this.account || "").trim();
  }

  getRealname(): string {
    return this.realname;
  }

  setBaseUrl(baseUrl: string): void {
    const next = baseUrl.replace(/\/+$/, "");
    if (next !== this.baseUrl) {
      this.baseUrl = next;
      this.sessionId = null;
      this.loggedIn = false;
      this.realname = "";
    }
  }

  setCredentials(account: string, password: string): void {
    this.account = account.trim();
    this.password = password;
    this.sessionId = null;
    this.loggedIn = false;
    this.realname = "";
  }

  clearCredentials(): void {
    this.account = "";
    this.password = "";
    this.sessionId = null;
    this.loggedIn = false;
    this.realname = "";
  }

  async loginWithCredentials(account: string, password: string): Promise<void> {
    this.setCredentials(account, password);
    await this.login();
  }

  private cookieHeader(): string {
    if (!this.sessionId) return "";
    return `zentaosid=${this.sessionId}`;
  }

  private withSessionQuery(pathOrUrl: string): string {
    if (!this.sessionId) return pathOrUrl;
    if (/[?&]zentaosid=/i.test(pathOrUrl)) return pathOrUrl;
    const join = pathOrUrl.includes("?") ? "&" : "?";
    return `${pathOrUrl}${join}zentaosid=${encodeURIComponent(this.sessionId)}`;
  }

  private async fetchRaw(
    path: string,
    init: RequestInit = {},
  ): Promise<{ status: number; text: string; setCookies: string[] }> {
    const absolute = path.startsWith("http")
      ? path
      : `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const url = this.withSessionQuery(absolute);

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
        "尚未登录禅道。请先在扩展侧边栏登录后再查询。",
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
    this.applyUserIdentity(dataObj);
    if (!this.realname) {
      await this.fetchSelfProfile();
    }
  }

  private applyUserIdentity(source: Record<string, unknown> | null): void {
    if (!source) return;
    const user =
      asRecord(source.user) ||
      asRecord(source.profile) ||
      asRecord(asRecord(source.data)?.user) ||
      source;
    const realname = String(
      user.realname ?? user.name ?? user.account ?? "",
    ).trim();
    const account = String(user.account ?? "").trim();
    if (account) this.account = account;
    if (realname && realname !== account) {
      this.realname = realname;
    } else if (realname) {
      this.realname = realname;
    }
  }

  private async fetchSelfProfile(): Promise<void> {
    // 不走 requestJson，避免登录过程中再次进入 login 递归
    const candidates = [
      `/my-profile.json`,
      `/user-profile.json`,
      `/user-view-${encodeURIComponent(this.account)}.json`,
      `/my-index.json`,
    ];
    for (const path of candidates) {
      try {
        const { status, text } = await this.fetchRaw(path);
        if (status >= 400) continue;
        let envelope: ZenTaoEnvelope;
        try {
          envelope = JSON.parse(text);
        } catch {
          continue;
        }
        if (envelope.status === "failed") continue;
        const data = parseMaybeJson(envelope.data ?? envelope);
        const record = asRecord(data);
        const user =
          asRecord(record?.user) ||
          asRecord(record?.profile) ||
          asRecord(asRecord(record?.data)?.user) ||
          record;
        const realname = String(user?.realname ?? user?.name ?? "").trim();
        if (realname) {
          this.realname = realname;
          const account = String(user?.account ?? "").trim();
          if (account) this.account = account;
          return;
        }
      } catch {
        // try next
      }
    }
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
    users: Record<string, string>;
  }> {
    const page = options.page ?? 1;
    const limit = options.limit ?? 100;
    const status = options.status || "all";

    // PATH_INFO: bug-browse-{productID}-0-{orderBy}-{recTotal}-{recPerPage}-{pageID}-{browseType}
    const candidates = [
      `/bug-browse-${productId}-0-id_desc-0-${limit}-${page}-${status}.json`,
      `/bug-browse-${productId}-0-status,id_desc-0-${limit}-${page}-${status}.json`,
      `/bug-browse-${productId}-0-${status}-0-${limit}-${page}.json`,
      `/bug-browse-${productId}-${status}.json`,
      `/bug-browse-${productId}.json`,
      `/bug-browse-${productId}-0-${status}.json`,
    ];

    let lastError: unknown;
    let best: {
      page: number;
      total: number;
      limit: number;
      bugs: ZenTaoBug[];
      users: Record<string, string>;
    } | null = null;

    for (const path of candidates) {
      try {
        const data = await this.requestJson(path);
        const record = asRecord(data);
        const nested = asRecord(record?.data);
        const bugsRaw =
          (record?.bugs as unknown) ??
          (record?.bugList as unknown) ??
          (nested?.bugs as unknown) ??
          (nested?.bugList as unknown) ??
          [];

        const bugsList = Array.isArray(bugsRaw)
          ? bugsRaw
          : Object.values(asRecord(bugsRaw) ?? {});

        const bugs = bugsList
          .map((item) => asRecord(item))
          .filter((item): item is Record<string, unknown> => !!item && item.id != null)
          .map((item) => item as ZenTaoBug);

        const users = extractUserMap(data);
        const pager = asRecord(record?.pager) ?? asRecord(nested?.pager);
        const current = {
          page: Number(pager?.pageID ?? page),
          total: Number(pager?.recTotal ?? bugs.length),
          limit: Number(pager?.recPerPage ?? limit),
          bugs,
          users,
        };

        if (
          !best ||
          current.bugs.length > best.bugs.length ||
          Object.keys(current.users).length > Object.keys(best.users).length
        ) {
          best = current;
        }
        // 已有 bug 且人员字典较全时可提前结束
        if (current.bugs.length > 0 && Object.keys(current.users).length > 0) {
          return current;
        }
      } catch (error) {
        lastError = error;
      }
    }

    if (best && (best.bugs.length > 0 || Object.keys(best.users).length > 0)) {
      return best;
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
    // 不同版本路径差异大；且 products 可能是 id→名称 映射，不能按空结果提前成功返回。
    const candidates = [
      `/product-index-no.json`,
      `/product-index.json`,
      `/product-all-noclosed.json`,
      `/product-all-all.json`,
      `/product-all-noclosed-order_asc-0-0-${limit}-${page}.json`,
      `/product-all-${page}-${limit}-all.json`,
      `/product-all.json`,
      `/product-browse.json`,
      `/product-all-noclosed-id_asc.json`,
      `/my-index.json`,
    ];

    let lastError: unknown;
    let best: {
      page?: number;
      total?: number;
      limit?: number;
      products: Array<{ id: number | string; name: string; status?: string }>;
    } | null = null;

    for (const path of candidates) {
      try {
        const data = await this.requestJson(path);
        const products = normalizeProductList(data);
        if (!products.length) continue;

        const record = asRecord(data);
        const pager = asRecord(record?.pager);
        const current = {
          page: Number(pager?.pageID ?? page),
          total: Number(pager?.recTotal ?? products.length),
          limit: Number(pager?.recPerPage ?? limit),
          products,
        };
        if (!best || current.products.length > best.products.length) {
          best = current;
        }
      } catch (error) {
        lastError = error;
      }
    }

    if (best) return best;

    throw lastError instanceof Error
      ? lastError
      : new Error(
        "获取产品列表失败：接口有响应但未能解析出产品。请确认账号有产品权限，或把禅道版本/接口返回发我排查。",
      );
  }
}

/** 兼容 products 为对象映射 / 数组，以及 productStats 详情列表。 */
export function normalizeProductList(
  data: unknown,
): Array<{ id: number | string; name: string; status?: string }> {
  const root = asRecord(data);
  const nested = asRecord(root?.data);
  const buckets: unknown[] = [
    root?.products,
    root?.productStats,
    root?.productList,
    nested?.products,
    nested?.productStats,
    nested?.productList,
  ];

  const byId = new Map<string, { id: number | string; name: string; status?: string }>();

  const add = (id: number | string, name: string, status = "") => {
    const key = String(id).trim();
    const title = name.trim();
    if (!key || !title) return;
    if (!byId.has(key)) {
      byId.set(key, { id: key, name: title, status });
    }
  };

  for (const bucket of buckets) {
    if (bucket == null) continue;

    if (Array.isArray(bucket)) {
      for (const item of bucket) {
        if (typeof item === "string" || typeof item === "number") continue;
        const obj = asRecord(item);
        if (!obj || obj.id == null) continue;
        add(
          obj.id as number | string,
          String(obj.name ?? obj.title ?? obj.id),
          obj.status ? String(obj.status) : "",
        );
      }
      continue;
    }

    const obj = asRecord(bucket);
    if (!obj) continue;

    for (const [id, value] of Object.entries(obj)) {
      if (typeof value === "string" || typeof value === "number") {
        // 常见：{ "1": "产品名称" }
        add(id, String(value));
        continue;
      }
      const row = asRecord(value);
      if (!row) continue;
      const rowId = row.id != null ? (row.id as number | string) : id;
      add(
        rowId,
        String(row.name ?? row.title ?? rowId),
        row.status ? String(row.status) : "",
      );
    }
  }

  return [...byId.values()].sort((a, b) =>
    String(a.name).localeCompare(String(b.name), "zh-CN"),
  );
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
