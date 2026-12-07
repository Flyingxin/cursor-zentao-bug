import * as path from "node:path";

/** 全局存储目录下的修复跟进数据文件名（不跟项目走，本机离线统计）。 */
export const FIX_LOG_FILE_NAME = "zentao-fix-log.json";

/** 扩展包内 schema，供字段/枚举对照（非数据文件）。 */
export const FIX_LOG_SCHEMA_RELATIVE_POSIX =
  ".cursor/zentao-fix-log.schema.json";

export function resolveFixLogAbsolutePath(
  globalStorageRoot?: string,
): string | undefined {
  const root = globalStorageRoot?.trim();
  if (!root) return undefined;
  return path.join(root, FIX_LOG_FILE_NAME);
}

/**
 * 嵌入说明用（若仍被引用）：数据在扩展 globalStorage，跨项目共享。
 */
export function buildFixLogSpecSection(options?: {
  fixLogAbsolutePath?: string;
  extensionRoot?: string;
}): string {
  const abs = options?.fixLogAbsolutePath?.trim();
  const schemaAbs = options?.extensionRoot?.trim()
    ? path.join(
        options.extensionRoot.trim(),
        ...FIX_LOG_SCHEMA_RELATIVE_POSIX.split("/"),
      )
    : undefined;
  const lines: string[] = [
    "【修复跟进日志（文件桥 · 本机全局）】",
    `- 数据文件不在项目目录；写入提示词给出的**本机绝对路径**（扩展 globalStorage 下的 \`${FIX_LOG_FILE_NAME}\`）。`,
    "- 任意工作区打开均可读写同一份离线统计；不进 Git、不随项目走。",
    "- 文件不存在时先建 `{ \"version\": 1, \"bugs\": [] }`，之后只追加。",
    "- `bugs[].id` = `{产品名}#{bugId}`（产品名优先用名称，不要只用数字 ID）。",
    "- 存疑：`pending_confirm` + `status=waiting`；修复成功必须追加 `fix_success`。",
    "- `detail` 使用交接卡：现象 / 判定(HTTP 与 body.code) / 落点(路径+符号) / 根因 / 改动 / 待确认。",
  ];
  if (abs) lines.push(`- 本机数据文件绝对路径：\`${abs}\``);
  if (schemaAbs) lines.push(`- 字段 schema（扩展内）：\`${schemaAbs}\``);
  return lines.join("\n");
}
