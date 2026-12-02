export interface PromptTip {
  id: string;
  title: string;
  description: string;
  prompt: string;
}

export const PROMPT_TIPS: PromptTip[] = [
  {
    id: "from-sidebar",
    title: "侧边栏一键复制（推荐）",
    description: "先选开发角色，再在 Bug 卡片点「复制提示词」，到 Agent 里 Ctrl+V",
    prompt:
      "（请使用侧边栏：选择开发角色 → Bug 卡片「复制提示词」。提示词已含角色与存疑/分层分析规范。）",
  },
  {
    id: "fix-bug",
    title: "按已粘贴的 Bug 详情处理",
    description: "已粘贴侧边栏提示词时用",
    prompt:
      "请根据我刚粘贴的禅道 Bug 详情处理：先做需求合理性与前端/后端/数据库分层分析；再按提示词中的开发角色判断能否直接改。凡存疑按提示词【修复跟进日志】写入当前工作区 `.cursor/zentao-fix-log.json` 并等待确认。",
  },
  {
    id: "record-pending",
    title: "记录待确认项",
    description: "任何存疑都要落盘",
    prompt:
      "请把下面存疑写入当前工作区根目录下的 `.cursor/zentao-fix-log.json`（by=ai，kind=pending_confirm，写清 category 与分层判断；文件不存在则先建 version=1 空 bugs），等待我确认后再改代码：\n{原因描述}",
  },
  {
    id: "requirement-doubt",
    title: "需求合理性存疑",
    description: "先别改代码，确认需求是否合理",
    prompt:
      "请先只做需求合理性评估，不要改代码。若不合理或缺验收标准，写入 zentao-fix-log（category=requirement_doubt）并列出需我确认的问题。",
  },
  {
    id: "role-mismatch",
    title: "角色不匹配存疑",
    description: "根因在其它端时登记并跳过",
    prompt:
      "当前角色与优先修改层可能不匹配。请写入 zentao-fix-log（category=role_mismatch），说明建议优先改哪一层及本角色边界，然后跳过改代码，等待确认。",
  },
  {
    id: "cross-layer",
    title: "前后端联动存疑",
    description: "必须多端一起改时登记并跳过",
    prompt:
      "该 Bug 需前端+后端（或再加数据库）联动修改。请写入 zentao-fix-log（category=cross_layer），写清各端改动点与建议顺序，然后跳过改代码，等待我确认协作方式或是否授权一并修改。",
  },
  {
    id: "from-doubt-log",
    title: "从存疑日志继续（推荐点侧边栏按钮）",
    description: "在「修复跟进」时间线的存疑条目上点「复制提示词」",
    prompt:
      "（请到侧边栏「修复跟进」展开对应 Bug，在待确认存疑条目上点「复制提示词」，再粘贴到对话。）",
  },
  {
    id: "confirm-and-fix",
    title: "确认思路并继续修复",
    description: "确认后让 AI 落盘并动手",
    prompt:
      "我确认处理思路如下：\n{你的思路}\n请在 zentao-fix-log 追加 user_confirm，然后按该思路修复；成功后追加 fix_success。",
  },
  {
    id: "mark-fixed",
    title: "标记修复成功",
    description: "改完后补成功记录",
    prompt:
      "已按确认思路改完。请在当前工作区 `.cursor/zentao-fix-log.json` 追加 fix_success（写清改动要点）并向我汇报。",
  },
];
