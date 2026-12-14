//@ts-check
(function () {
  const vscode = acquireVsCodeApi();
  const state = Object.assign(
    {
      openBugId: null,
      openBugCardId: null,
      /** @type {Record<string, boolean>} 产品节点展开状态；未记录时按是否有待确认默认展开 */
      productOpen: {},
      /** 筛选区是否展开 */
      filtersOpen: true,
      /** 修复跟进：all | doubt | done */
      logFilter: "all",
      showForm: false,
      tab: "bugs",
      productId: "all",
      productName: "全部产品",
      assignee: "all",
      assigneeManual: false,
      priority: "all",
      status: "unclosed",
      role: "frontend",
      frontendPath: "",
      backendPath: "",
    },
    vscode.getState() || {},
  );
  if (!state.productId) {
    state.productId = "all";
    state.productName = "全部产品";
  }
  if (!state.status) state.status = "unclosed";
  if (!state.priority) state.priority = "all";
  if (state.assignee == null || state.assignee === "") {
    state.assignee = "all";
  }
  if (!state.role) state.role = "frontend";

  /** 当前登录用户：真实姓名 / 账号，用于默认选中「自己」 */
  let selfName = "";
  let selfAccount = "";

  let logStore = { version: 1, bugs: [] };
  let labels = { category: {}, kind: {} };
  let products = [];
  let bugs = [];
  let assignees = [];
  let priorities = [];
  let bugsMeta = { page: 1, total: 0 };
  /** @type {Record<string, any>} */
  let bugDetails = {};
  /** @type {Record<string, string>} */
  let bugDetailStatus = {};

  const $ = (id) => document.getElementById(id);

  const els = {
    tabs: [...document.querySelectorAll(".tab")],
    panelBugs: $("panel-bugs"),
    panelLog: $("panel-log"),
    loginBox: $("loginBox"),
    sessionBox: $("sessionBox"),
    baseUrl: $("baseUrl"),
    account: $("account"),
    password: $("password"),
    btnLogin: $("btnLogin"),
    btnLogout: $("btnLogout"),
    sessionAccount: $("sessionAccount"),
    sessionBase: $("sessionBase"),
    productSelect: $("productSelect"),
    statusSelect: $("statusSelect"),
    assigneeSelect: $("assigneeSelect"),
    prioritySelect: $("prioritySelect"),
    roleSelect: $("roleSelect"),
    fullstackPaths: $("fullstackPaths"),
    frontendPath: $("frontendPath"),
    backendPath: $("backendPath"),
    btnPickFrontend: $("btnPickFrontend"),
    btnPickBackend: $("btnPickBackend"),
    btnLoadBugs: $("btnLoadBugs"),
    bugSearch: $("bugSearch"),
    btnCopyAllPrompts: $("btnCopyAllPrompts"),
    btnToggleFilters: $("btnToggleFilters"),
    filtersWrap: $("filtersWrap"),
    filtersSummary: $("filtersSummary"),
    bugList: $("bugList"),
    bugsEmpty: $("bugsEmpty"),
    bugsMeta: $("bugsMeta"),
    search: $("search"),
    list: $("list"),
    empty: $("empty"),
    logFilterMeta: $("logFilterMeta"),
    logFilterChips: [...document.querySelectorAll("[data-log-filter]")],
    formPanel: $("formPanel"),
    btnAdd: $("btnAdd"),
    btnRefresh: $("btnRefresh"),
    btnOpenFile: $("btnOpenFile"),
    btnCancelForm: $("btnCancelForm"),
    btnSubmitForm: $("btnSubmitForm"),
    fProduct: $("fProduct"),
    fBugId: $("fBugId"),
    fBugTitle: $("fBugTitle"),
    fCategory: $("fCategory"),
    fTitle: $("fTitle"),
    fDetail: $("fDetail"),
    fBy: $("fBy"),
  };

  function post(type, payload = {}) {
    vscode.postMessage({ type, ...payload });
  }

  const TOAST_MS = 3000;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let toastTimer = null;

  /** 侧边栏 toast，默认 3 秒自动关闭 */
  function showToast(message, kind = "info") {
    const host = $("toastHost");
    if (!host) return;
    const text = String(message ?? "").trim();
    if (!text) return;
    const level =
      kind === "warn" || kind === "error" || kind === "info" ? kind : "info";
    host.innerHTML = "";
    const el = document.createElement("div");
    el.className = `toast ${level}`;
    el.textContent = text;
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add("hide");
      el.classList.remove("show");
      setTimeout(() => {
        if (el.parentNode === host) host.removeChild(el);
      }, 200);
      toastTimer = null;
    }, TOAST_MS);
  }

  /** 持久化 UI 状态；tab 固定存 bugs，打开扩展始终进 Bug 列表 */
  function saveState() {
    vscode.setState({ ...state, tab: "bugs" });
  }

  function escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      const p = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    } catch {
      return iso;
    }
  }

  function setTab(tab, persist = true) {
    state.tab = tab;
    // 进入修复跟进时不默认弹出「登记待确认」
    if (tab === "log" && state.showForm) {
      state.showForm = false;
      els.formPanel?.classList.remove("show");
    }
    // Tab 不持久化：下次打开扩展始终回到 Bug 列表
    if (persist) saveState();
    els.tabs.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    els.panelBugs.classList.toggle("active", tab === "bugs");
    els.panelLog.classList.toggle("active", tab === "log");
    // 切到修复跟进时重绘，避免 ready 前推送丢失后界面一直空
    if (tab === "log") renderLog();
  }

  function renderProducts() {
    const current = state.productId || "all";
    els.productSelect.innerHTML =
      `<option value="all">全部产品</option>` +
      products
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${String(p.id) === String(current) ? "selected" : ""}>${escapeHtml(p.name)}</option>`,
        )
        .join("");
  }

  function findSelfInAssignees(list) {
    const candidates = [selfName, selfAccount].filter(Boolean);
    for (const name of candidates) {
      if (list.includes(name)) return name;
    }
    return "";
  }

  function resolveAssigneeDefault(list) {
    if (state.assigneeManual) {
      if (state.assignee === "all" || list.includes(state.assignee)) {
        return state.assignee;
      }
      return "all";
    }
    return findSelfInAssignees(list) || "all";
  }

  function renderAssignees() {
    const current = resolveAssigneeDefault(assignees);
    state.assignee = current;
    saveState();
    els.assigneeSelect.innerHTML =
      `<option value="all">全部人员</option>` +
      assignees
        .map(
          (name) =>
            `<option value="${escapeHtml(name)}" ${name === current ? "selected" : ""}>${escapeHtml(name)}</option>`,
        )
        .join("");
  }

  function renderPriorities() {
    const current = state.priority || "all";
    const options =
      priorities.length > 0
        ? priorities
        : ["1", "2", "3", "4"];
    els.prioritySelect.innerHTML =
      `<option value="all">全部优先级</option>` +
      options
        .map(
          (p) =>
            `<option value="${escapeHtml(p)}" ${String(p) === String(current) ? "selected" : ""}>P${escapeHtml(p)}</option>`,
        )
        .join("");
  }

  function renderDetailBody(bugId) {
    const status = bugDetailStatus[bugId];
    const detail = bugDetails[bugId];
    if (status === "loading") {
      return `<div class="loading">正在加载详情…</div>`;
    }
    if (status === "error") {
      return `<div class="error">详情加载失败，请收起后再点开卡片重试。</div>`;
    }
    if (!detail) {
      return `<div class="loading">展开后加载详情…</div>`;
    }

    const images = (detail.imageUrls || [])
      .map((url, i) => `<li>图片 ${i + 1}: ${escapeHtml(url)}</li>`)
      .join("");
    const videos = (detail.videoUrls || [])
      .map((url, i) => `<li>视频 ${i + 1}: ${escapeHtml(url)}</li>`)
      .join("");

    return `
      <h4>重现步骤 / 详情</h4>
      <pre>${escapeHtml(detail.steps || "（无文字步骤）")}</pre>
      <h4>图片 URL</h4>
      ${images ? `<ul class="media-list">${images}</ul>` : `<div class="loading">（无）</div>`}
      <h4>视频 URL</h4>
      ${videos ? `<ul class="media-list">${videos}</ul>` : `<div class="loading">（无）</div>`}
    `;
  }

  function toggleBugCard(bugId) {
    const next = state.openBugCardId === bugId ? null : bugId;
    state.openBugCardId = next;
    saveState();
    if (next && !bugDetails[next] && bugDetailStatus[next] !== "loading") {
      bugDetailStatus[next] = "loading";
      post("getBugDetail", {
        bugId: next,
        productName: state.productName,
      });
    }
    renderBugs();
  }

  /** 规范化 Bug 号：去掉 # 与空白 */
  function normalizeBugId(value) {
    return String(value ?? "")
      .trim()
      .replace(/^#/, "")
      .trim();
  }

  /**
   * 解析搜索框：
   * - 含逗号（中/英文）→ 按多个 Bug 号精确筛选
   * - 否则按 Bug 号 / 标题 / 状态 / 优先级关键词（不含指派人，人员用下拉）
   */
  function parseBugSearch(raw) {
    const text = String(raw ?? "").trim();
    if (!text) return { mode: "all" };
    if (/[,，]/.test(text)) {
      const ids = text
        .split(/[,，]/)
        .map((part) => normalizeBugId(part))
        .filter(Boolean);
      return { mode: "ids", ids: new Set(ids) };
    }
    return { mode: "text", q: text.toLowerCase() };
  }

  function getFilteredBugs() {
    const filter = parseBugSearch(els.bugSearch?.value || "");
    if (filter.mode === "all") return bugs.slice();
    if (filter.mode === "ids") {
      const idSet = filter.ids || new Set();
      return bugs.filter((b) => idSet.has(normalizeBugId(b.id)));
    }
    const q = filter.q || "";
    return bugs.filter((b) =>
      `${b.id} ${b.title} ${b.status} ${b.priority}`.toLowerCase().includes(q),
    );
  }

  const BUG_STATUS_LABELS = {
    active: "激活",
    resolved: "已解决",
    closed: "已关闭",
    verifying: "验收中",
    postponed: "延期",
    blocked: "阻塞",
    unclosed: "未关闭",
  };

  function formatBugStatus(status) {
    const raw = String(status ?? "").trim();
    if (!raw) return "-";
    const key = raw.toLowerCase();
    return BUG_STATUS_LABELS[key] || BUG_STATUS_LABELS[raw] || raw;
  }

  function renderBugs() {
    const filtered = getFilteredBugs();
    const filter = parseBugSearch(els.bugSearch?.value || "");

    els.bugList.innerHTML = "";
    els.bugsEmpty.style.display = filtered.length ? "none" : "block";
    const total = bugsMeta.total || bugs.length || 0;
    els.bugsMeta.textContent =
      filter.mode === "ids"
        ? `${filtered.length} / ${total} 条（Bug 号筛选）`
        : `${filtered.length} / ${total} 条`;
    if (els.btnCopyAllPrompts) {
      els.btnCopyAllPrompts.disabled = filtered.length === 0;
      els.btnCopyAllPrompts.textContent = "复制全部提示词";
      els.btnCopyAllPrompts.title =
        filtered.length > 0
          ? `按当前筛选结果复制 ${filtered.length} 个 Bug 的提示词`
          : "当前没有可复制的 Bug";
    }
    updateFiltersSummary();

    for (const bug of filtered) {
      const open = state.openBugCardId === bug.id;
      const item = document.createElement("article");
      item.className = `bug-item${open ? " open" : ""}`;
      const priNum = String(bug.priority ?? "").trim();
      const pri = priNum ? `P${priNum}` : "P-";
      const priClass =
        priNum === "1" ? "pri-1" : priNum === "2" ? "pri-2" : priNum === "3" ? "pri-3" : "pri-other";
      const productLabel = bugListProductName(bug);
      const statusLabel = formatBugStatus(bug.status);

      const main = document.createElement("div");
      main.className = "bug-item-main";
      main.innerHTML = `
        <div class="bug-meta">
          <span class="badge">#${escapeHtml(bug.id)}</span>
          <span class="badge badge-pri ${priClass}">${escapeHtml(pri)}</span>
          <span class="badge">${escapeHtml(statusLabel)}</span>
          <span class="badge">${escapeHtml(bug.assignedTo || "未指派")}</span>
          ${productLabel ? `<span class="badge">${escapeHtml(productLabel)}</span>` : ""}
        </div>
        <div class="bug-title">${escapeHtml(bug.title || "（无标题）")}</div>
      `;

      const foot = document.createElement("div");
      foot.className = "bug-item-foot";
      const hint = document.createElement("span");
      hint.className = "bug-item-hint";
      hint.textContent = open ? "点击收起详情" : "点击展开详情";

      const btnCopy = document.createElement("button");
      btnCopy.type = "button";
      btnCopy.className = "primary btn-sm";
      btnCopy.textContent = "复制提示词";
      btnCopy.addEventListener("click", (e) => {
        e.stopPropagation();
        post("copyBugPrompt", {
          bugId: bug.id,
          productName: bug.productName || state.productName || "",
          role: els.roleSelect?.value || state.role || "frontend",
        });
      });

      foot.append(hint, btnCopy);

      const detail = document.createElement("div");
      detail.className = "bug-item-detail";
      detail.innerHTML = renderDetailBody(bug.id);

      item.addEventListener("click", () => toggleBugCard(bug.id));
      item.append(main, foot, detail);
      els.bugList.appendChild(item);
    }
  }

  function waitingCount(bug) {
    return (bug.timeline || []).filter(
      (e) => e.kind === "pending_confirm" && e.status === "waiting",
    ).length;
  }

  function hasFixSuccess(bug) {
    return (bug.timeline || []).some((e) => e.kind === "fix_success");
  }

  /** @returns {"doubt"|"done"|"other"} */
  function bugTrackStatus(bug) {
    if (waitingCount(bug) > 0) return "doubt";
    if (hasFixSuccess(bug)) return "done";
    return "other";
  }

  function matchesLogFilter(bug) {
    const filter = state.logFilter || "all";
    if (filter === "all") return true;
    if (filter === "doubt") return bugTrackStatus(bug) === "doubt";
    if (filter === "done") return bugTrackStatus(bug) === "done";
    return true;
  }

  function matchesSearch(bug, q) {
    if (!q) return true;
    return `${bug.product} ${bug.bugId} ${bug.bugTitle}`.toLowerCase().includes(q);
  }

  function syncLogFilterChips() {
    const current = state.logFilter || "all";
    (els.logFilterChips || []).forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.logFilter === current);
    });
  }

  function setLogFilter(filter) {
    state.logFilter = filter === "doubt" || filter === "done" ? filter : "all";
    saveState();
    syncLogFilterChips();
    renderLog();
  }

  function productLabel(bug) {
    return (bug.product || "").trim() || "未命名产品";
  }

  function groupBugsByProduct(items) {
    /** @type {Map<string, any[]>} */
    const map = new Map();
    for (const bug of items) {
      const key = productLabel(bug);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(bug);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          new Date(b.updatedAt || 0).getTime() -
          new Date(a.updatedAt || 0).getTime(),
      );
    }
    return [...map.entries()].sort((a, b) =>
      a[0].localeCompare(b[0], "zh-CN"),
    );
  }

  function isProductExpanded(product, waitTotal, hasSearch) {
    if (!state.productOpen) state.productOpen = {};
    if (Object.prototype.hasOwnProperty.call(state.productOpen, product)) {
      return !!state.productOpen[product];
    }
    // 默认：有待确认，或正在搜索时展开
    return waitTotal > 0 || hasSearch;
  }

  function toggleProduct(product, nextOpen) {
    if (!state.productOpen) state.productOpen = {};
    state.productOpen[product] = nextOpen;
    saveState();
    renderLog();
  }

  function renderLogBugNode(bug) {
    const open = state.openBugId === bug.id;
    const wait = waitingCount(bug);
    const track = bugTrackStatus(bug);
    const statusBadge =
      track === "doubt"
        ? `<span class="badge wait">存疑${wait ? ` · ${wait}` : ""}</span>`
        : track === "done"
          ? `<span class="badge done">完成</span>`
          : "";
    const root = document.createElement("article");
    root.className = `bug tree-bug${open ? " open" : ""}`;

    const head = document.createElement("div");
    head.className = "bug-head";

    const row = document.createElement("div");
    row.className = "tree-row";
    row.innerHTML = `
      <span class="tree-twistie" aria-hidden="true">${open ? "▼" : "▶"}</span>
      <div class="tree-main">
        <div class="bug-meta">
          <span class="badge">Bug #${escapeHtml(String(bug.bugId))}</span>
          ${statusBadge}
        </div>
        <div class="bug-title">${escapeHtml(bug.bugTitle || "（无标题）")}</div>
        <div class="bug-sub">更新于 ${formatTime(bug.updatedAt)}</div>
      </div>
    `;

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "ghost btn-sm btn-danger tree-action";
    delBtn.textContent = "删除";
    delBtn.title = "删除本条登记（仅本机跟进，不影响禅道）";
    delBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      post("deleteBug", { bugRecordId: bug.id });
    });

    row.appendChild(delBtn);
    head.appendChild(row);
    head.addEventListener("click", () => {
      state.openBugId = open ? null : bug.id;
      saveState();
      renderLog();
    });

    const timeline = document.createElement("div");
    timeline.className = "timeline";
    const entries = [...(bug.timeline || [])].sort(
      (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
    );
    if (!entries.length) {
      timeline.innerHTML = `<div class="empty">暂无时间线。</div>`;
    } else {
      for (const entry of entries) timeline.appendChild(renderEntry(bug, entry));
    }

    root.append(head, timeline);
    return root;
  }

  function renderLog() {
    syncLogFilterChips();
    const q = (els.search.value || "").trim().toLowerCase();
    const allBugs = logStore.bugs || [];
    const searched = allBugs.filter((b) => matchesSearch(b, q));
    const items = searched.filter((b) => matchesLogFilter(b));
    const doubtCount = searched.filter((b) => bugTrackStatus(b) === "doubt").length;
    const doneCount = searched.filter((b) => bugTrackStatus(b) === "done").length;
    if (els.logFilterMeta) {
      els.logFilterMeta.textContent = `显示 ${items.length} · 存疑 ${doubtCount} · 完成 ${doneCount}`;
    }
    els.list.innerHTML = "";
    const filter = state.logFilter || "all";
    if (!allBugs.length) {
      els.empty.textContent =
        "暂无记录。存疑与修复成功（含理由）都会写入本机全局日志，可按「存疑 / 完成」筛选追溯。";
      els.empty.style.display = "block";
      return;
    }
    if (!items.length) {
      els.empty.textContent =
        filter === "doubt"
          ? "当前没有存疑中的 Bug。"
          : filter === "done"
            ? "当前没有已完成的 Bug。修好后请写入 fix_success（含修复理由）。"
            : "没有匹配搜索条件的记录。";
      els.empty.style.display = "block";
      return;
    }
    els.empty.style.display = "none";

    const groups = groupBugsByProduct(items);
    const tree = document.createElement("div");
    tree.className = "log-tree";

    for (const [product, bugsInProduct] of groups) {
      const waitTotal = bugsInProduct.reduce(
        (sum, b) => sum + waitingCount(b),
        0,
      );
      const doneTotal = bugsInProduct.filter(
        (b) => bugTrackStatus(b) === "done",
      ).length;
      const expanded = isProductExpanded(
        product,
        waitTotal,
        Boolean(q) || filter !== "all",
      );

      const productNode = document.createElement("section");
      productNode.className = `tree-product${expanded ? " open" : ""}`;

      const head = document.createElement("div");
      head.className = "tree-product-head";
      head.innerHTML = `
        <span class="tree-twistie" aria-hidden="true">${expanded ? "▼" : "▶"}</span>
        <div class="tree-main">
          <div class="bug-meta">
            <span class="badge product">${escapeHtml(product)}</span>
            <span class="badge">${bugsInProduct.length} 个 Bug</span>
            ${waitTotal ? `<span class="badge wait">存疑 ${waitTotal}</span>` : ""}
            ${doneTotal ? `<span class="badge done">完成 ${doneTotal}</span>` : ""}
          </div>
        </div>
      `;
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "ghost btn-sm btn-danger tree-action";
      clearBtn.textContent = "一键删除";
      clearBtn.title = `删除「${product}」下全部登记 Bug（仅本机跟进，不影响禅道）`;
      clearBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        post("deleteProductBugs", { product });
      });
      head.appendChild(clearBtn);
      head.addEventListener("click", () => {
        toggleProduct(product, !expanded);
      });

      const children = document.createElement("div");
      children.className = "tree-product-children";
      if (expanded) {
        for (const bug of bugsInProduct) {
          children.appendChild(renderLogBugNode(bug));
        }
      }

      productNode.append(head, children);
      tree.appendChild(productNode);
    }

    els.list.appendChild(tree);
  }

  function renderEntry(bug, entry) {
    const el = document.createElement("div");
    const byClass = entry.by === "user" ? "user" : "ai";
    const fixedClass =
      entry.kind === "fix_success" || entry.status === "fixed" ? " fixed" : "";
    el.className = `entry ${byClass}${fixedClass}`;
    const cat = labels.category[entry.category] || entry.category;
    const kind = labels.kind[entry.kind] || entry.kind;
    const who = entry.by === "user" ? "用户" : "AI";
    const reasonLabel =
      entry.kind === "pending_confirm"
        ? "存疑理由"
        : entry.kind === "fix_success"
          ? "修复理由"
          : entry.kind === "user_confirm"
            ? "确认说明"
            : "详情";
    el.innerHTML = `
      <div class="entry-top">
        <span class="entry-time">${formatTime(entry.at)}</span>
        <span class="badge">${who}</span>
        <span class="badge">${escapeHtml(kind)}</span>
        <span class="badge">${escapeHtml(cat)}</span>
        <span class="badge">${escapeHtml(entry.status)}</span>
      </div>
      <div class="entry-title">${escapeHtml(entry.title)}</div>
      <div class="entry-reason-label">${reasonLabel}</div>
      <div class="entry-detail">${escapeHtml(entry.detail || "（未填写）")}</div>
    `;

    if (entry.kind === "pending_confirm" && entry.status === "waiting") {
      const actions = document.createElement("div");
      actions.className = "entry-actions";

      const copyBtn = document.createElement("button");
      copyBtn.className = "primary btn-sm";
      copyBtn.textContent = "复制提示词";
      copyBtn.title = "复制为 AI 提示词，粘贴到对话继续处理该存疑";
      copyBtn.addEventListener("click", () => {
        post("copyDoubtPrompt", {
          bugRecordId: bug.id,
          entryId: entry.id,
          role: els.roleSelect?.value || state.role || "frontend",
        });
      });

      const confirmBtn = document.createElement("button");
      confirmBtn.className = "btn-sm";
      confirmBtn.textContent = "确认思路";
      confirmBtn.addEventListener("click", () => {
        post("confirmEntry", { bugRecordId: bug.id, entryId: entry.id });
      });
      const fixedBtn = document.createElement("button");
      fixedBtn.className = "btn-sm";
      fixedBtn.textContent = "标记已修复";
      fixedBtn.addEventListener("click", () => {
        post("markFixed", { bugRecordId: bug.id, entryId: entry.id });
      });
      const cancelBtn = document.createElement("button");
      cancelBtn.className = "ghost btn-sm";
      cancelBtn.textContent = "取消";
      cancelBtn.addEventListener("click", () => {
        post("cancelEntry", { bugRecordId: bug.id, entryId: entry.id });
      });
      actions.append(copyBtn, confirmBtn, fixedBtn, cancelBtn);
      el.appendChild(actions);
    }

    if (entry.kind === "user_confirm" && entry.status === "confirmed") {
      const actions = document.createElement("div");
      actions.className = "entry-actions";
      const fixedBtn = document.createElement("button");
      fixedBtn.className = "primary";
      fixedBtn.textContent = "记录修复成功";
      fixedBtn.addEventListener("click", () => {
        post("markFixed", {
          bugRecordId: bug.id,
          entryId: entry.relatedEntryId || entry.id,
        });
      });
      actions.appendChild(fixedBtn);
      el.appendChild(actions);
    }

    return el;
  }

  /** 是否像禅道产品数字 ID（避免卡片上显示「25」而非「先见AI」） */
  function looksLikeProductId(value) {
    return /^\d+$/.test(String(value ?? "").trim());
  }

  /** 按产品 ID 从已加载产品列表 / 下拉选项解析名称 */
  function lookupProductNameById(productId) {
    const id = String(productId ?? "").trim();
    if (!id || id === "all") return "";
    const fromList = products.find((p) => String(p.id) === id);
    const listName = String(fromList?.name || "").trim();
    if (listName && !looksLikeProductId(listName)) return listName;
    if (els.productSelect) {
      for (const opt of els.productSelect.options) {
        if (String(opt.value) !== id) continue;
        const label = String(opt.textContent || "").trim();
        if (label && !looksLikeProductId(label)) return label;
      }
    }
    return listName || "";
  }

  /** 与 Bug 列表展示一致：优先真实产品名，数字 ID 再查表 */
  function bugListProductName(bug) {
    const fromBug = String(bug?.productName || "").trim();
    if (fromBug && fromBug !== "全部产品" && !looksLikeProductId(fromBug)) {
      return fromBug;
    }
    const id =
      String(bug?.productId || "").trim() ||
      (looksLikeProductId(fromBug) ? fromBug : "") ||
      (state.productId && state.productId !== "all" ? state.productId : "");
    const lookedUp = lookupProductNameById(id);
    if (lookedUp) return lookedUp;

    const fromState = String(state.productName || "").trim();
    if (fromState && fromState !== "全部产品" && !looksLikeProductId(fromState)) {
      return fromState;
    }
    return "";
  }

  function collectPendingProductNames() {
    /** @type {Set<string>} */
    const names = new Set();

    // 与 Bug 列表同一套产品下拉
    if (els.productSelect) {
      for (const opt of els.productSelect.options) {
        if (!opt.value || opt.value === "all") continue;
        const label = String(opt.textContent || "").trim();
        if (label) names.add(label);
      }
    }
    for (const p of products) {
      const name = String(p.name || "").trim();
      if (name) names.add(name);
    }
    for (const b of bugs) {
      const name = bugListProductName(b);
      if (name) names.add(name);
    }
    for (const b of logStore.bugs || []) {
      const name = String(b.product || "").trim();
      if (name) names.add(name);
    }
    // 当前已加载 Bug 但产品名仍空时，保底给一个可选名
    if (names.size === 0 && bugs.length > 0) {
      names.add("当前筛选列表");
    }
    return [...names].sort((a, b) => a.localeCompare(b, "zh-CN"));
  }

  function collectPendingBugs(productName) {
    const product = String(productName || "").trim();
    /** @type {Map<string, { id: string, title: string }>} */
    const map = new Map();
    if (!product) return [];

    const takeBug = (id, title) => {
      const key = String(id);
      if (!key || map.has(key)) return;
      map.set(key, { id: key, title: String(title || "") });
    };

    for (const b of bugs) {
      const name = bugListProductName(b);
      const match =
        name === product ||
        product === "当前筛选列表" ||
        // 当前筛的就是该产品时，列表里的 Bug 全部可选（与 Bug 列表同源）
        (state.productName === product &&
          state.productId !== "all" &&
          bugs.length > 0);
      if (!match) continue;
      takeBug(b.id, b.title);
    }

    // 若按产品名没匹配到，但 Bug 列表已有数据且选的是当前筛选产品 → 直接用当前列表
    if (
      map.size === 0 &&
      bugs.length > 0 &&
      (product === state.productName ||
        product === "当前筛选列表" ||
        (state.productId !== "all" && product === state.productName))
    ) {
      for (const b of bugs) takeBug(b.id, b.title);
    }

    for (const b of logStore.bugs || []) {
      if (String(b.product || "").trim() !== product) continue;
      takeBug(b.bugId, b.bugTitle);
    }

    return [...map.values()].sort((a, b) => Number(a.id) - Number(b.id));
  }

  function fillPendingProductSelect(preferredName) {
    const names = collectPendingProductNames();
    let preferred =
      preferredName ||
      (state.productName && state.productName !== "全部产品"
        ? state.productName
        : "") ||
      els.fProduct.value ||
      "";
    if (preferred && !names.includes(preferred)) preferred = "";
    if (!preferred && names.length === 1) preferred = names[0];
    if (!preferred && names.includes("当前筛选列表")) {
      preferred = "当前筛选列表";
    }

    els.fProduct.innerHTML =
      `<option value="">请选择产品</option>` +
      names
        .map(
          (name) =>
            `<option value="${escapeHtml(name)}" ${name === preferred ? "selected" : ""}>${escapeHtml(name)}</option>`,
        )
        .join("");
    if (preferred && names.includes(preferred)) {
      els.fProduct.value = preferred;
    }
  }

  function fillPendingBugSelect(keepBugId) {
    const product = els.fProduct.value.trim();
    const list = collectPendingBugs(product);
    const preferred = keepBugId || els.fBugId.value || "";
    if (!product) {
      els.fBugId.innerHTML = `<option value="">请先选择产品</option>`;
      els.fBugId.disabled = true;
      return;
    }
    els.fBugId.disabled = false;
    if (!list.length) {
      els.fBugId.innerHTML = `<option value="">暂无可选 Bug（当前列表 ${bugs.length} 条，请确认已加载）</option>`;
      return;
    }
    els.fBugId.innerHTML =
      `<option value="">请选择 Bug</option>` +
      list
        .map((b) => {
          const label = b.title ? `#${b.id} ${b.title}` : `#${b.id}`;
          return `<option value="${escapeHtml(b.id)}" data-title="${escapeHtml(b.title)}" ${b.id === preferred ? "selected" : ""}>${escapeHtml(label)}</option>`;
        })
        .join("");
    if (preferred && list.some((b) => b.id === preferred)) {
      els.fBugId.value = preferred;
      syncPendingBugTitle();
    } else {
      els.fBugTitle.value = "";
    }
  }

  function syncPendingBugTitle() {
    const option = els.fBugId.selectedOptions[0];
    const title = option?.dataset?.title || "";
    if (title) els.fBugTitle.value = title;
  }

  function updatePendingFormHint() {
    const hint = $("pendingFormHint");
    if (!hint) return;
    const productCount = collectPendingProductNames().length;
    const bugCount = els.fProduct.value
      ? collectPendingBugs(els.fProduct.value).length
      : 0;
    hint.textContent = productCount
      ? `可选产品 ${productCount} 个` +
        (els.fProduct.value
          ? `；当前产品下 Bug ${bugCount} 个`
          : "。先选产品再选 Bug 号。")
      : "暂无产品可选：请先登录并在「Bug 列表」加载产品/Bug，或使用已有修复跟进记录中的产品。";
  }

  function preparePendingForm() {
    fillPendingProductSelect();
    fillPendingBugSelect(els.fBugId.value || "");
    updatePendingFormHint();
  }

  function setFormVisible(show) {
    state.showForm = show;
    saveState();
    if (show) preparePendingForm();
    els.formPanel.classList.toggle("show", show);
  }

  function requestBugs() {
    const productId = state.productId || "all";
    let productName = "全部产品";
    if (productId !== "all") {
      const lookedUp = lookupProductNameById(productId);
      const fromState = String(state.productName || "").trim();
      const fromOption = String(
        els.productSelect.selectedOptions[0]?.textContent || "",
      ).trim();
      productName =
        lookedUp ||
        (!looksLikeProductId(fromState) ? fromState : "") ||
        (!looksLikeProductId(fromOption) ? fromOption : "") ||
        productId;
      state.productName = productName;
      saveState();
    }
    // 人员列表尚未返回时先不过滤，回来后再按登录用户本人本地筛选
    const assignee =
      state.assigneeManual || assignees.length > 0
        ? resolveAssigneeDefault(assignees)
        : "all";
    post("loadBugs", {
      productId,
      productName,
      status: els.statusSelect.value || "unclosed",
      assignee,
      priority: els.prioritySelect.value || "all",
      page: 1,
    });
  }

  function updateFiltersSummary() {
    if (!els.filtersSummary) return;
    if (state.filtersOpen !== false) {
      els.filtersSummary.textContent = "";
      return;
    }
    const product =
      state.productId === "all"
        ? "全部产品"
        : state.productName || "产品";
    const statusText =
      els.statusSelect?.selectedOptions[0]?.textContent || state.status || "";
    const assigneeText =
      els.assigneeSelect?.selectedOptions[0]?.textContent || state.assignee || "";
    const priorityText =
      state.priority && state.priority !== "all" ? `P${state.priority}` : "全部优先级";
    const roleText =
      els.roleSelect?.selectedOptions[0]?.textContent || state.role || "";
    els.filtersSummary.textContent = [
      product,
      statusText,
      assigneeText,
      priorityText,
      roleText,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function syncFiltersOpenUi() {
    const open = state.filtersOpen !== false;
    if (els.filtersWrap) {
      els.filtersWrap.classList.toggle("collapsed", !open);
    }
    if (els.btnToggleFilters) {
      els.btnToggleFilters.textContent = open ? "收起筛选" : "展开筛选";
    }
    updateFiltersSummary();
  }

  els.tabs.forEach((btn) => {
    btn.addEventListener("click", () => setTab(btn.dataset.tab || "bugs"));
  });

  els.btnLogin.addEventListener("click", () => {
    post("login", {
      baseUrl: els.baseUrl.value.trim(),
      account: els.account.value.trim(),
      password: els.password.value,
    });
  });

  els.btnLogout.addEventListener("click", () => post("logout"));
  // 「刷新」：强制重拉产品 + Bug 列表（进入侧边栏默认用缓存，不打接口）
  els.btnLoadBugs.addEventListener("click", () => post("refreshZenTao"));

  if (typeof state.filtersOpen !== "boolean") state.filtersOpen = true;
  syncFiltersOpenUi();
  els.btnToggleFilters?.addEventListener("click", () => {
    state.filtersOpen = !(state.filtersOpen !== false);
    saveState();
    syncFiltersOpenUi();
  });

  els.productSelect.addEventListener("change", () => {
    const option = els.productSelect.selectedOptions[0];
    state.productId = els.productSelect.value || "all";
    if (state.productId === "all") {
      state.productName = "全部产品";
    } else {
      const lookedUp = lookupProductNameById(state.productId);
      const fromOption = String(option?.textContent || "").trim();
      state.productName =
        lookedUp ||
        (!looksLikeProductId(fromOption) ? fromOption : "") ||
        state.productId;
    }
    saveState();
    requestBugs();
  });

  els.statusSelect.addEventListener("change", () => {
    state.status = els.statusSelect.value || "unclosed";
    saveState();
    requestBugs();
  });

  els.assigneeSelect.addEventListener("change", () => {
    state.assignee = els.assigneeSelect.value || "all";
    state.assigneeManual = true;
    saveState();
    requestBugs();
  });

  els.prioritySelect.addEventListener("change", () => {
    state.priority = els.prioritySelect.value || "all";
    saveState();
    requestBugs();
  });

  function syncFullstackPathsUi(requirePaths) {
    const isFullstack = (els.roleSelect?.value || state.role) === "fullstack";
    if (els.fullstackPaths) {
      els.fullstackPaths.classList.toggle("hidden", !isFullstack);
      els.fullstackPaths.classList.toggle("highlight", !!requirePaths && isFullstack);
    }
    if (els.frontendPath && state.frontendPath != null) {
      els.frontendPath.value = state.frontendPath || "";
    }
    if (els.backendPath && state.backendPath != null) {
      els.backendPath.value = state.backendPath || "";
    }
  }

  function saveProjectPaths() {
    state.frontendPath = (els.frontendPath?.value || "").trim();
    state.backendPath = (els.backendPath?.value || "").trim();
    saveState();
    post("setProjectPaths", {
      frontendPath: state.frontendPath,
      backendPath: state.backendPath,
    });
  }

  if (els.roleSelect) {
    els.roleSelect.value = state.role || "frontend";
    syncFullstackPathsUi(false);
    els.roleSelect.addEventListener("change", () => {
      state.role = els.roleSelect.value || "frontend";
      saveState();
      syncFullstackPathsUi(false);
      post("setDevRole", { role: state.role });
    });
  }

  if (els.frontendPath) {
    els.frontendPath.value = state.frontendPath || "";
    els.frontendPath.addEventListener("change", saveProjectPaths);
    els.frontendPath.addEventListener("blur", saveProjectPaths);
  }
  if (els.backendPath) {
    els.backendPath.value = state.backendPath || "";
    els.backendPath.addEventListener("change", saveProjectPaths);
    els.backendPath.addEventListener("blur", saveProjectPaths);
  }
  els.btnPickFrontend?.addEventListener("click", () => post("pickFrontendPath"));
  els.btnPickBackend?.addEventListener("click", () => post("pickBackendPath"));

  els.bugSearch.addEventListener("input", renderBugs);

  els.btnCopyAllPrompts?.addEventListener("click", () => {
    const filtered = getFilteredBugs();
    if (!filtered.length) {
      showToast("当前没有可复制的 Bug，请先加载列表或调整筛选", "warn");
      return;
    }
    post("copyAllBugPrompts", {
      role: els.roleSelect?.value || state.role || "frontend",
      items: filtered.map((bug) => ({
        bugId: bug.id,
        productName: bug.productName || state.productName || "",
      })),
    });
  });

  els.btnAdd.addEventListener("click", () => setFormVisible(true));
  els.btnCancelForm.addEventListener("click", () => setFormVisible(false));
  els.btnRefresh.addEventListener("click", () => post("refreshLog"));
  els.btnOpenFile.addEventListener("click", () => post("openLogFile"));
  els.search.addEventListener("input", renderLog);
  (els.logFilterChips || []).forEach((btn) => {
    btn.addEventListener("click", () => {
      setLogFilter(btn.dataset.logFilter || "all");
    });
  });
  if (!["all", "doubt", "done"].includes(state.logFilter)) {
    state.logFilter = "all";
  }
  syncLogFilterChips();

  els.fProduct.addEventListener("change", () => {
    fillPendingBugSelect("");
    updatePendingFormHint();
  });
  els.fBugId.addEventListener("change", () => {
    syncPendingBugTitle();
  });

  els.btnSubmitForm.addEventListener("click", () => {
    let product = els.fProduct.value.trim();
    if (product === "当前筛选列表") {
      product =
        state.productName && state.productName !== "全部产品"
          ? state.productName
          : bugListProductName(bugs[0]) || product;
    }
    const bugId = els.fBugId.value.trim();
    const title = els.fTitle.value.trim();
    const detail = els.fDetail.value.trim();
    if (!product || !bugId || !title || !detail) {
      showToast("请选择产品、Bug 号，并填写短标题与存疑理由", "warn");
      return;
    }
    post("addPending", {
      product,
      bugId,
      bugTitle: els.fBugTitle.value.trim(),
      category: els.fCategory.value,
      title,
      detail,
      by: els.fBy.value,
    });
    els.fTitle.value = "";
    els.fDetail.value = "";
    els.fBugId.value = "";
    els.fBugTitle.value = "";
    setFormVisible(false);
  });

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.type === "authState") {
      const loggedIn = !!msg.loggedIn;
      els.loginBox.classList.toggle("hidden", loggedIn);
      els.sessionBox.classList.toggle("hidden", !loggedIn);
      if (loggedIn) {
        selfAccount = String(msg.account || "").trim();
        selfName = String(msg.selfName || msg.account || "").trim();
        const showName =
          selfName && selfName !== selfAccount
            ? `${selfName}（${selfAccount}）`
            : selfName || selfAccount;
        els.sessionAccount.textContent = showName;
        els.sessionBase.textContent = msg.baseUrl || "";
        if (msg.baseUrl) els.baseUrl.value = msg.baseUrl;
        if (msg.account) els.account.value = msg.account;
        els.password.value = "";
        // 重新登录后恢复「默认选自己」
        if (!state.assigneeManual) {
          state.assignee = selfName || selfAccount || "all";
        }
        if (msg.role && els.roleSelect) {
          state.role = msg.role;
          els.roleSelect.value = msg.role;
        }
        if (msg.frontendPath != null) state.frontendPath = msg.frontendPath;
        if (msg.backendPath != null) state.backendPath = msg.backendPath;
        saveState();
        syncFullstackPathsUi(false);
      } else {
        selfName = "";
        selfAccount = "";
      }
    }
    if (msg.type === "roleState" && els.roleSelect) {
      state.role = msg.role || state.role || "frontend";
      els.roleSelect.value = state.role;
      if (msg.frontendPath != null) state.frontendPath = msg.frontendPath;
      if (msg.backendPath != null) state.backendPath = msg.backendPath;
      saveState();
      syncFullstackPathsUi(!!msg.requirePaths);
    }
    if (msg.type === "projectPaths") {
      if (msg.frontendPath != null) state.frontendPath = msg.frontendPath;
      if (msg.backendPath != null) state.backendPath = msg.backendPath;
      saveState();
      syncFullstackPathsUi(false);
    }
    if (msg.type === "setProducts") {
      products = msg.products || [];
      renderProducts();
    }
    if (msg.type === "setBugs") {
      bugs = (msg.bugs || []).map((b) => {
        const productId = String(b.productId || "").trim();
        const rawName = String(b.productName || "").trim();
        const resolved =
          (rawName && !looksLikeProductId(rawName) ? rawName : "") ||
          lookupProductNameById(productId) ||
          rawName;
        return resolved && resolved !== b.productName
          ? { ...b, productName: resolved }
          : b;
      });
      assignees = msg.assignees || [];
      priorities = msg.priorities || [];
      bugsMeta = { page: msg.page || 1, total: msg.total || bugs.length };
      bugDetails = {};
      bugDetailStatus = {};
      if (msg.productId) state.productId = msg.productId;
      if (msg.productName) {
        const incoming = String(msg.productName).trim();
        state.productName =
          (!looksLikeProductId(incoming) ? incoming : "") ||
          lookupProductNameById(msg.productId) ||
          incoming;
      }
      renderAssignees();
      renderPriorities();
      // 首次拉全量后，若默认选中「自己」，在本地再筛一层
      if (!state.assigneeManual && state.assignee !== "all") {
        bugs = bugs.filter((b) => b.assignedTo === state.assignee);
      }
      saveState();
      renderBugs();
    }
    if (msg.type === "autoLoadBugs") {
      requestBugs();
    }
    if (msg.type === "bugDetail") {
      const id = String(msg.bugId || "");
      if (id) {
        bugDetails[id] = msg.summary || null;
        bugDetailStatus[id] = msg.summary ? "ready" : "error";
        renderBugs();
      }
    }
    if (msg.type === "setLogData") {
      logStore = msg.store || { version: 1, bugs: [] };
      labels = msg.labels || labels;
      renderLog();
    }
    if (msg.type === "showToast") {
      showToast(msg.message, msg.kind || "info");
    }
  });

  els.statusSelect.value = state.status || "unclosed";
  state.priority = state.priority || "all";
  // 不恢复「登记待确认」展开态，避免打开修复跟进就弹出表单
  state.showForm = false;
  els.formPanel?.classList.remove("show");
  // 打开扩展始终进入 Bug 列表，不使用缓存的 tab
  state.tab = "bugs";
  renderPriorities();
  setTab("bugs", false);
  saveState();
  post("ready");
})();
