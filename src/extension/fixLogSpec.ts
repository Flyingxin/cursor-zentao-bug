import * as path from "node:path";

/** 相对工作区根目录；提示词与跨机安装一律用正斜杠写法。 */
export const FIX_LOG_RELATIVE_POSIX = ".cursor/zentao-fix-log.json";

export function resolveFixLogAbsolutePath(
  workspaceRoot?: string,
): string | undefined {
  const root = workspaceRoot?.trim();
  if (!root) return undefined;
  return path.join(root, ...FIX_LOG_RELATIVE_POSIX.split("/"));
}

/**
 * 嵌入 AI 提示词：说明「修复跟进」文件桥的位置与写入规范。
 * 以工作区相对路径为准，保证他人安装扩展后路径仍正确；绝对路径仅作本机定位辅助。
 */
export function buildFixLogSpecSection(options?: {
  workspaceRoot?: string;
}): string {
  const abs = resolveFixLogAbsolutePath(options?.workspaceRoot);
  const lines: string[] = [
    "【修复跟进日志（文件桥 · 必读）】",
    "- 侧边栏「修复跟进」只读此文件；AI 写入后扩展会自动刷新，无需与扩展直连。",
    `- **存放位置（通用，任何人安装都正确）**：当前 Cursor/VS Code **工作区根目录** 下的 \`${FIX_LOG_RELATIVE_POSIX}\`。`,
    "- 不要写死某台电脑的盘符/用户目录；换机器、换同事只要打开对应工作区，相对路径即生效。",
  ];

  if (abs) {
    lines.push(
      `- 本机当前工作区绝对路径（仅便于你定位文件）：\`${abs}\``,
    );
  } else {
    lines.push(
      "- 本机绝对路径：当前未检测到已打开的工作区；请先打开项目根文件夹，再读写上述相对路径。",
    );
  }

  lines.push(
    "- 文件不存在时先创建：`{ \"version\": 1, \"bugs\": [] }`，之后**只追加**，勿清空或覆盖其它 Bug 记录。",
    "- `bugs[].id` 固定为 `{产品名}#{bugId}`（例：`CRM#12345`），与侧边栏展示键一致。",
    "- 每条时间线字段：`id`(新 UUID)、`at`(ISO8601)、`by`(`ai`|`user`)、`kind`、`category`、`title`、`detail`、`status`；确认/成功时可带 `relatedEntryId` 指向原 pending。",
    "- `kind`：`pending_confirm` | `user_confirm` | `fix_success` | `note`",
    "- `status`：存疑写 `waiting`；用户确认后把原 pending 改为 `confirmed` 并追加 `user_confirm`；修复成功追加 `fix_success`（`status=fixed`）。",
    "- `category` 取值见【存疑规范】。",
    "- 追加存疑示例（写入对应 `bugs[].timeline`）：",
    "```json",
    [
      "{",
      '  "id": "<uuid>",',
      '  "at": "<ISO8601>",',
      '  "by": "ai",',
      '  "kind": "pending_confirm",',
      '  "category": "cross_layer",',
      '  "title": "需前后端联动",',
      '  "detail": "分层判断与待确认问题…",',
      '  "status": "waiting"',
      "}",
    ].join("\n"),
    "```",
  );

  return lines.join("\n");
}
