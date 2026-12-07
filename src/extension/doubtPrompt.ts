import { buildRulesPathSection } from "./promptRules.js";
import { CATEGORY_LABELS, type BugFixRecord, type TimelineEntry } from "./types.js";

export function buildDoubtPrompt(input: {
  bug: BugFixRecord;
  entry: TimelineEntry;
  role: string;
  roleLabel: string;
  frontendPath?: string;
  backendPath?: string;
  fixLogAbsolutePath?: string;
  extensionRoot?: string;
}): string {
  const {
    bug,
    entry,
    role,
    roleLabel,
    frontendPath = "",
    backendPath = "",
    fixLogAbsolutePath,
    extensionRoot,
  } = input;
  const categoryLabel =
    CATEGORY_LABELS[entry.category] || entry.category || "存疑";
  const waiting = (bug.timeline || []).filter(
    (e) => e.kind === "pending_confirm" && e.status === "waiting",
  );

  const lines: string[] = [
    "请继续处理下面这条禅道 Bug 的【存疑】项（先按序阅读规范文件与日志结论，不要无视存疑直接大改）。",
    buildRulesPathSection({
      extensionRoot,
      fixLogAbsolutePath,
      role,
      roleLabel,
      frontendPath,
      backendPath,
    }),
    "- 若我尚未给出确认意见：只可澄清问题、补充方案对比，仍不要改代码；相关补充可写回日志 note。",
    "- 若我已确认思路：追加 `user_confirm`（侧边栏未点确认时可用下方确认原文），再改代码；成功后追加 `fix_success`。",
    "- 凡仍有新的阻塞性存疑：继续写 pending_confirm 并跳过改代码。",
    "- 无存疑直接修好时，也必须追加 `fix_success`。",
    "- 写入日志的 `detail` 必须用规范里的交接卡：现象、判定（HTTP 与 body.code 分开）、落点（路径+符号）、根因、改动、待确认。能对代码验证的不要放进待确认。",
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
    "请按确认意见继续，并更新修复跟进日志。",
  );

  return lines.join("\n");
}
