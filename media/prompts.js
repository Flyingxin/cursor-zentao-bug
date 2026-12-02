//@ts-check
(function () {
  const vscode = acquireVsCodeApi();
  let tips = [];

  const list = document.getElementById("list");
  const search = document.getElementById("search");
  const toast = document.getElementById("toast");

  function showToast(text) {
    toast.textContent = text;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 1400);
  }

  function escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function render() {
    const q = (search.value || "").trim().toLowerCase();
    list.innerHTML = "";
    const filtered = tips.filter((t) => {
      if (!q) return true;
      return `${t.title} ${t.description} ${t.prompt}`.toLowerCase().includes(q);
    });

    for (const tip of filtered) {
      const card = document.createElement("article");
      card.className = "card";
      card.innerHTML = `
        <h3>${escapeHtml(tip.title)}</h3>
        <p>${escapeHtml(tip.description)}</p>
        <pre class="prompt">${escapeHtml(tip.prompt)}</pre>
      `;
      const row = document.createElement("div");
      row.className = "row";

      const copyBtn = document.createElement("button");
      copyBtn.textContent = "复制提示词";
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(tip.prompt);
          showToast("已复制");
        } catch {
          vscode.postMessage({ type: "copy", text: tip.prompt });
        }
      });

      const insertBtn = document.createElement("button");
      insertBtn.className = "ghost";
      insertBtn.textContent = "复制到剪贴板（备用）";
      insertBtn.addEventListener("click", () => {
        vscode.postMessage({ type: "copy", text: tip.prompt });
      });

      row.append(copyBtn, insertBtn);
      card.appendChild(row);
      list.appendChild(card);
    }
  }

  search.addEventListener("input", render);

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.type === "setTips") {
      tips = msg.tips || [];
      render();
    }
    if (msg.type === "copied") {
      showToast("已复制到剪贴板");
    }
  });

  vscode.postMessage({ type: "ready" });
})();
