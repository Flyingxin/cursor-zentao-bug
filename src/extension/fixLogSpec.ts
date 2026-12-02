import * as path from "node:path";

/** 相对工作区根目录；提示词与跨机安装一律用正斜杠写法。 */
export const FIX_LOG_RELATIVE_POSIX = ".cursor/zentao-fix-log.json";

/** 字段与枚举以 schema 为准，提示词只作指针，避免重复贴长示例。 */
export const FIX_LOG_SCHEMA_RELATIVE_POSIX =
  ".cursor/zentao-fix-log.schema.json";

export function resolveFixLogAbsolutePath(
  workspaceRoot?: string,
): string | undefined {
  const root = workspaceRoot?.trim();
  if (!root) return undefined;
  return path.join(root, ...FIX_LOG_RELATIVE_POSIX.split("/"));
}

/**
 * 嵌入 AI 提示词：文件桥位置 + 写入铁律（指针化，细节见 schema）。
 */
export function buildFixLogSpecSection(options?: {
  workspaceRoot?: string;
}): string {
  const abs = resolveFixLogAbsolutePath(options?.workspaceRoot);
  const lines: string[] = [
    "【修复跟进日志（文件桥）】",
    `- 通用相对路径（跨人安装都正确）：工作区根下 \`${FIX_LOG_RELATIVE_POSIX}\`；勿写死盘符/用户目录。`,
    `- 字段/枚举以同目录 \`${FIX_LOG_SCHEMA_RELATIVE_POSIX}\` 为准；不存在则先建 \`{ "version": 1, "bugs": [] }\`，之后只追加。`,
    "- `bugs[].id` = `{产品名}#{bugId}`（产品名优先用名称，不要只用数字 ID）。",
    "- 存疑：`pending_confirm` + `status=waiting`；确认/成功再追加对应 kind；侧边栏监听此文件自动刷新。",
  ];

  if (abs) {
    lines.push(`- 本机绝对路径（仅定位）：\`${abs}\``);
  } else {
    lines.push("- 本机绝对路径：未打开工作区时请先打开项目根目录。");
  }

  return lines.join("\n");
}
