//@ts-check
(function () {
  const vscode = acquireVsCodeApi();
  const state = vscode.getState() || {
    openBugId: null,
    showForm: false,
    tab: "bugs",
    productId: "",
    productName: "",
    assignee: "all",
    priority: "all",
    status: "unclosed",
  };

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
    btnLoadBugs: $("btnLoadBugs"),
    btnLoadProducts: $("btnLoadProducts"),
    bugSearch: $("bugSearch"),
    bugList: $("bugList"),
    bugsEmpty: $("bugsEmpty"),
    bugsMeta: $("bugsMeta"),
    search: $("search"),
    list: $("list"),
    empty: $("empty"),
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

  function setTab(tab) {
    state.tab = tab;
    vscode.setState(state);
    els.tabs.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    els.panelBugs.classList.toggle("active", tab === "bugs");
    els.panelLog.classList.toggle("active", tab === "log");
  }

  function renderProducts() {
    const current = state.productId || "";
    els.productSelect.innerHTML =
      `<option value="">选择产品</option>` +
      products
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.id === current ? "selected" : ""}>${escapeHtml(p.name)}</option>`,
        )
        .join("");
  }

  function renderAssignees() {
    const current = state.assignee || "all";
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
      return `<div class="error">详情加载失败，可点「开窗口查看」重试。</div>`;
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
    vscode.setState(state);
    if (next && !bugDetails[next] && bugDetailStatus[next] !== "loading") {
      bugDetailStatus[next] = "loading";
      post("getBugDetail", {
        bugId: next,
        productName: state.productName,
      });
    }
    renderBugs();
  }

  function renderBugs() {
    const q = (els.bugSearch.value || "").trim().toLowerCase();
    const filtered = bugs.filter((b) => {
      if (!q) return true;
      return `${b.id} ${b.title} ${b.assignedTo} ${b.status} ${b.priority}`
        .toLowerCase()
        .includes(q);
    });

    els.bugList.innerHTML = "";
    els.bugsEmpty.style.display = filtered.length ? "none" : "block";
    els.bugsMeta.textContent = state.productName
      ? `${state.productName} · ${filtered.length} 张卡片 / 接口共 ${bugsMeta.total || bugs.length} 条`
      : "";

    for (const bug of filtered) {
      const open = state.openBugCardId === bug.id;
      const item = document.createElement("article");
      item.className = `bug-item${open ? " open" : ""}`;
      const pri = bug.priority ? `P${bug.priority}` : "P-";

      const main = document.createElement("div");
      main.className = "bug-item-main";
      main.innerHTML = `
        <div class="bug-meta">
          <span class="badge">#${escapeHtml(bug.id)}</span>
          <span class="badge">${escapeHtml(pri)}</span>
          <span class="badge">${escapeHtml(bug.status || "-")}</span>
          <span class="badge">${escapeHtml(bug.assignedTo || "未指派")}</span>
        </div>
        <div class="bug-title">${escapeHtml(bug.title || "（无标题）")}</div>
        <div class="bug-sub">${open ? "点击收起详情" : "点击展开详情"}</div>
      `;
      main.addEventListener("click", () => toggleBugCard(bug.id));

      const actions = document.createElement("div");
      actions.className = "bug-item-actions";

      const btnExpand = document.createElement("button");
      btnExpand.textContent = open ? "收起" : "展开详情";
      btnExpand.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleBugCard(bug.id);
      });

      const btnWindow = document.createElement("button");
      btnWindow.textContent = "开窗口查看";
      btnWindow.addEventListener("click", (e) => {
        e.stopPropagation();
        post("openBugWindow", {
          bugId: bug.id,
          productName: state.productName,
        });
      });

      const btnCopy = document.createElement("button");
      btnCopy.className = "primary";
      btnCopy.textContent = "复制提示词";
      btnCopy.addEventListener("click", (e) => {
        e.stopPropagation();
        post("copyBugPrompt", {
          bugId: bug.id,
          productName: state.productName,
        });
      });

      actions.append(btnExpand, btnWindow, btnCopy);

      const detail = document.createElement("div");
      detail.className = "bug-item-detail";
      detail.innerHTML = renderDetailBody(bug.id);

      item.append(main, actions, detail);
      els.bugList.appendChild(item);
    }
  }

  function waitingCount(bug) {
    return (bug.timeline || []).filter(
      (e) => e.kind === "pending_confirm" && e.status === "waiting",
    ).length;
  }

  function matchesSearch(bug, q) {
    if (!q) return true;
    return `${bug.product} ${bug.bugId} ${bug.bugTitle}`.toLowerCase().includes(q);
  }

  function renderLog() {
    const q = (els.search.value || "").trim().toLowerCase();
    const items = (logStore.bugs || []).filter((b) => matchesSearch(b, q));
    els.list.innerHTML = "";
    els.empty.style.display = items.length ? "none" : "block";

    for (const bug of items) {
      const open = state.openBugId === bug.id;
      const wait = waitingCount(bug);
      const root = document.createElement("article");
      root.className = `bug${open ? " open" : ""}`;

      const head = document.createElement("div");
      head.className = "bug-head";
      head.innerHTML = `
        <div class="bug-meta">
          <span class="badge">${escapeHtml(bug.product || "未命名产品")}</span>
          <span class="badge">Bug #${escapeHtml(String(bug.bugId))}</span>
          ${wait ? `<span class="badge wait">${wait} 项待确认</span>` : ""}
        </div>
        <div class="bug-title">${escapeHtml(bug.bugTitle || "（无标题）")}</div>
        <div class="bug-sub">更新于 ${formatTime(bug.updatedAt)}</div>
      `;
      head.addEventListener("click", () => {
        state.openBugId = open ? null : bug.id;
        vscode.setState(state);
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
      els.list.appendChild(root);
    }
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
    el.innerHTML = `
      <div class="entry-top">
        <span class="entry-time">${formatTime(entry.at)}</span>
        <span class="badge">${who}</span>
        <span class="badge">${escapeHtml(kind)}</span>
        <span class="badge">${escapeHtml(cat)}</span>
        <span class="badge">${escapeHtml(entry.status)}</span>
      </div>
      <div class="entry-title">${escapeHtml(entry.title)}</div>
      <div class="entry-detail">${escapeHtml(entry.detail)}</div>
    `;

    if (entry.kind === "pending_confirm" && entry.status === "waiting") {
      const actions = document.createElement("div");
      actions.className = "entry-actions";
      const confirmBtn = document.createElement("button");
      confirmBtn.className = "primary";
      confirmBtn.textContent = "确认思路";
      confirmBtn.addEventListener("click", () => {
        post("confirmEntry", { bugRecordId: bug.id, entryId: entry.id });
      });
      const fixedBtn = document.createElement("button");
      fixedBtn.textContent = "标记已修复";
      fixedBtn.addEventListener("click", () => {
        post("markFixed", { bugRecordId: bug.id, entryId: entry.id });
      });
      const cancelBtn = document.createElement("button");
      cancelBtn.className = "ghost";
      cancelBtn.textContent = "取消";
      cancelBtn.addEventListener("click", () => {
        post("cancelEntry", { bugRecordId: bug.id, entryId: entry.id });
      });
      actions.append(confirmBtn, fixedBtn, cancelBtn);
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

  function setFormVisible(show) {
    state.showForm = show;
    vscode.setState(state);
    els.formPanel.classList.toggle("show", show);
  }

  function requestBugs() {
    if (!state.productId) {
      post("toast", { message: "请先选择产品" });
      return;
    }
    post("loadBugs", {
      productId: state.productId,
      productName: state.productName,
      status: els.statusSelect.value || "unclosed",
      assignee: els.assigneeSelect.value || "all",
      priority: els.prioritySelect.value || "all",
      page: 1,
    });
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
  els.btnLoadProducts.addEventListener("click", () => post("loadProducts"));
  els.btnLoadBugs.addEventListener("click", requestBugs);

  els.productSelect.addEventListener("change", () => {
    const option = els.productSelect.selectedOptions[0];
    state.productId = els.productSelect.value;
    state.productName = option ? option.textContent || "" : "";
    vscode.setState(state);
    if (state.productId) requestBugs();
  });

  els.statusSelect.addEventListener("change", () => {
    state.status = els.statusSelect.value;
    vscode.setState(state);
    if (state.productId) requestBugs();
  });

  els.assigneeSelect.addEventListener("change", () => {
    state.assignee = els.assigneeSelect.value;
    vscode.setState(state);
    if (state.productId) requestBugs();
  });

  els.prioritySelect.addEventListener("change", () => {
    state.priority = els.prioritySelect.value;
    vscode.setState(state);
    if (state.productId) requestBugs();
  });

  els.bugSearch.addEventListener("input", renderBugs);

  els.btnAdd.addEventListener("click", () => setFormVisible(true));
  els.btnCancelForm.addEventListener("click", () => setFormVisible(false));
  els.btnRefresh.addEventListener("click", () => post("refreshLog"));
  els.btnOpenFile.addEventListener("click", () => post("openLogFile"));
  els.search.addEventListener("input", renderLog);

  els.btnSubmitForm.addEventListener("click", () => {
    const product = els.fProduct.value.trim();
    const bugId = els.fBugId.value.trim();
    const title = els.fTitle.value.trim();
    const detail = els.fDetail.value.trim();
    if (!product || !bugId || !title || !detail) {
      post("toast", { message: "请填写产品、Bug 号、标题与原因" });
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
    setFormVisible(false);
  });

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.type === "authState") {
      const loggedIn = !!msg.loggedIn;
      els.loginBox.classList.toggle("hidden", loggedIn);
      els.sessionBox.classList.toggle("hidden", !loggedIn);
      if (loggedIn) {
        els.sessionAccount.textContent = `已登录：${msg.account || ""}`;
        els.sessionBase.textContent = msg.baseUrl || "";
        if (msg.baseUrl) els.baseUrl.value = msg.baseUrl;
        if (msg.account) els.account.value = msg.account;
        els.password.value = "";
      }
    }
    if (msg.type === "setProducts") {
      products = msg.products || [];
      renderProducts();
    }
    if (msg.type === "setBugs") {
      bugs = msg.bugs || [];
      assignees = msg.assignees || [];
      priorities = msg.priorities || [];
      bugsMeta = { page: msg.page || 1, total: msg.total || bugs.length };
      bugDetails = {};
      bugDetailStatus = {};
      if (msg.productId) state.productId = msg.productId;
      if (msg.productName) state.productName = msg.productName;
      vscode.setState(state);
      renderAssignees();
      renderPriorities();
      renderBugs();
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
      if (state.showForm) els.formPanel.classList.add("show");
      renderLog();
    }
  });

  els.statusSelect.value = state.status || "unclosed";
  setTab(state.tab || "bugs");
  post("ready");
})();
