import { buildFixLogSpecSection } from "./fixLogSpec.js";
import { CATEGORY_LABELS, type BugFixRecord, type TimelineEntry } from "./types.js";

export function buildDoubtPrompt(input: {
  bug: BugFixRecord;
  entry: TimelineEntry;
  role: string;
  roleLabel: string;
  frontendPath?: string;
  backendPath?: string;
  workspaceRoot?: string;
}): string {
  const {
    bug,
    entry,
    role,
    roleLabel,
    frontendPath = "",
    backendPath = "",
    workspaceRoot,
  } = input;
  const categoryLabel =
    CATEGORY_LABELS[entry.category] || entry.category || "存疑";
  const waiting = (bug.timeline || []).filter(
    (e) => e.kind === "pending_confirm" && e.status === "waiting",
  );

  const lines: string[] = [
    "请继续处理下面这条禅道 Bug 的【存疑】项（先读日志结论，不要无视存疑直接大改）。",
    `- 当前开发角色：${roleLabel}${role ? `（${role}）` : ""}。`,
    "- 请先按【修复跟进日志】定位并读取对应 pending_confirm，再按我的确认意见行动。",
    "- 若我尚未给出确认意见：只可澄清问题、补充方案对比，仍不要改代码；并把关键补充写回日志 note（如有）。",
    "- 若我已确认思路：请追加 `user_confirm`（如侧边栏未点确认，可用我下方确认原文），再改代码；成功后追加 `fix_success`。",
    "- 凡仍有新的阻塞性存疑：继续写 pending_confirm 并跳过改代码。",
    "",
    buildFixLogSpecSection({ workspaceRoot }),
    "",
    `产品：${bug.product || "（未知）"}`,
    `Bug：#${bug.bugId} ${bug.bugTitle || ""}`,
    `开发角色：${roleLabel}`,
    `存疑类型：${categoryLabel}（${entry.category}）`,
    `存疑标题：${entry.title}`,
    `存疑详情：`,
    entry.detail || "（无）",
    `存疑条目 id：${entry.id}`,
    `日志记录 id：${bug.id}`,
  ];

  if (role === "fullstack") {
    lines.push(`前端项目路径：${frontendPath || "（未填写）"}`);
    lines.push(`后端项目路径：${backendPath || "（未填写）"}`);
    if (frontendPath && backendPath) {
      lines.push(
        "- 全栈路径已提供：确认后可在这两目录内联动修改，不要越界。",
      );
    } else if (entry.category === "cross_layer") {
      lines.push(
        "- 这是多端联动存疑，但路径未齐：请提示我在侧边栏补全前后端路径后再继续改代码。",
      );
    }
  }

  if (waiting.length > 1) {
    lines.push("", "【同 Bug 其它待确认存疑】");
    for (const item of waiting) {
      if (item.id === entry.id) continue;
      const label = CATEGORY_LABELS[item.category] || item.category;
      lines.push(`- [${label}] ${item.title}：${item.detail}`);
    }
  }

  lines.push(
    "",
    "【请我确认时可用的回复格式】",
    "我确认如下：",
    "1. …",
    "2. …",
    "请按确认意见继续，并更新 zentao-fix-log。",
  );

  return lines.join("\n");
}
