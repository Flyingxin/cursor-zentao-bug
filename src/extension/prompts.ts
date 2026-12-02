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
    description: "在「Bug 列表」登录后点卡片「复制提示词」，再到 Agent 里 Ctrl+V",
    prompt:
      "（请使用侧边栏「禅道 Bug → 修复跟进 → Bug 列表」卡片上的「复制提示词」；此处无需手动复制本条。）",
  },
  {
    id: "fix-bug",
    title: "按已粘贴的 Bug 详情修复",
    description: "当你已从侧边栏粘贴了完整 Bug 详情时用",
    prompt:
      "请根据我刚粘贴的禅道 Bug 详情修复问题。不要在禅道点解决。凡存疑必须先写入 .cursor/zentao-fix-log.json（pending_confirm）并等待确认。",
  },
  {
    id: "record-pending",
    title: "记录待确认项",
    description: "任何存疑都要落盘，不能只停在聊天里",
    prompt:
      "请把下面存疑事项写入工作区 .cursor/zentao-fix-log.json（by=ai，kind=pending_confirm，写清 category 与原因），等待我确认后再改代码：\n{原因描述}",
  },
  {
    id: "backend-missing",
    title: "前端 Bug → 后端接口缺失",
    description: "前端排障时发现后端没有对应接口",
    prompt:
      "当前 Bug 排查中我怀疑后端接口缺失。请核对调用链；若确认缺失或仍存疑，必须写入 zentao-fix-log（category=backend_api_missing）等待确认，不要擅自大改。",
  },
  {
    id: "backend-logic",
    title: "后端接口逻辑需完善",
    description: "接口存在但返回/逻辑不符合预期",
    prompt:
      "排查中发现后端接口已有但逻辑可能不足。请说明问题点，写入 zentao-fix-log（category=backend_logic）等待确认。",
  },
  {
    id: "frontend-field",
    title: "后端 Bug → 前端字段问题",
    description: "后端侧发现前端缺字段或字段传错",
    prompt:
      "若发现前端缺失字段或字段错误，请写入 zentao-fix-log（category=frontend_field_missing 或 frontend_field_wrong），列出正确字段名与示例，等待确认。",
  },
  {
    id: "confirm-and-fix",
    title: "确认思路并继续修复",
    description: "你给出方案后，让 AI 记确认并动手改",
    prompt:
      "我确认处理思路如下：\n{你的思路}\n请在 zentao-fix-log 追加 user_confirm，然后按该思路修复；成功后追加 fix_success。",
  },
  {
    id: "mark-fixed",
    title: "标记修复成功",
    description: "改完后补成功记录（仍不点禅道解决）",
    prompt:
      "已按确认思路改完。请在 .cursor/zentao-fix-log.json 追加 fix_success（写清改动要点）并向我汇报；不要在禅道点解决。",
  },
];
