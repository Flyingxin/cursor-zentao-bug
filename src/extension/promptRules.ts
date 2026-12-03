import * as path from "node:path";
import { FIX_LOG_FILE_NAME } from "./fixLogSpec.js";

/** 相对扩展安装根目录；复制提示词时拼成本机绝对路径，按此顺序阅读。 */
export const PROMPT_RULE_FILES = [
  { id: "common", relative: "rules/01-common.md", title: "公共规范" },
  { id: "fix-log", relative: "rules/02-fix-log.md", title: "修复跟进日志" },
  {
    id: "analysis-order",
    relative: "rules/03-analysis-order.md",
    title: "分析顺序",
  },
  { id: "doubt-rules", relative: "rules/04-doubt-rules.md", title: "存疑规范" },
  {
    id: "layer-positioning",
    relative: "rules/05-layer-positioning.md",
    title: "两层定位细则",
  },
] as const;

export function resolveRuleFileAbsolutePath(
  extensionRoot: string,
  relativePosix: string,
): string {
  return path.join(extensionRoot, ...relativePosix.split("/"));
}

/**
 * 浓缩提示词头部：规范文件绝对路径 + 本机全局修复跟进数据文件路径。
 */
export function buildRulesPathSection(options: {
  extensionRoot?: string;
  /** 扩展 globalStorage 下 zentao-fix-log.json 的本机绝对路径 */
  fixLogAbsolutePath?: string;
  role?: string;
  roleLabel?: string;
  frontendPath?: string;
  backendPath?: string;
}): string {
  const extensionRoot = options.extensionRoot?.trim() || "";
  const roleLabel =
    options.roleLabel?.trim() || options.role?.trim() || "未指定";
  const role = options.role?.trim() || "";
  const frontendPath = options.frontendPath?.trim() || "";
  const backendPath = options.backendPath?.trim() || "";
  const lines: string[] = [
    "请先【按下列顺序】阅读规范文件（均为本机绝对路径），再处理下方 Bug；细则以文件为准。",
    "若你在本对话中已经读过下列规范文件且内容未变，可跳过重复阅读、直接按已掌握的规范执行；若尚未读过（或不确定是否读过/是否为最新），请务必按顺序打开并读完后再分析与改代码。",
  ];

  if (!extensionRoot) {
    lines.push(
      "- （未解析到扩展安装目录；请打开侧边栏重新复制提示词，或手动打开扩展内 `rules/` 目录。）",
    );
  } else {
    PROMPT_RULE_FILES.forEach((file, index) => {
      const abs = resolveRuleFileAbsolutePath(extensionRoot, file.relative);
      lines.push(`${index + 1}. 【${file.title}】\`${abs}\``);
    });
  }

  const logAbs = options.fixLogAbsolutePath?.trim();
  lines.push(
    "",
    `- 当前开发角色：${roleLabel}${role ? `（${role}）` : ""}。`,
    logAbs
      ? `- 修复跟进**数据**文件（本机全局、跨项目共享，不在仓库内）：\`${logAbs}\``
      : `- 修复跟进**数据**文件：扩展 globalStorage 下的 \`${FIX_LOG_FILE_NAME}\`（请以侧边栏重新复制提示词获取绝对路径）。`,
  );

  if (role === "fullstack") {
    lines.push(`- 前端项目路径：${frontendPath || "（未填写）"}`);
    lines.push(`- 后端项目路径：${backendPath || "（未填写）"}`);
    if (frontendPath && backendPath) {
      lines.push("- 全栈授权：可在上述两个路径内联动修改，不要越界。");
    } else {
      lines.push(
        "- 全栈限制：路径未齐时不可开改；按存疑规范记 `cross_layer`/`info_insufficient`。",
      );
    }
  }

  return lines.join("\n");
}
