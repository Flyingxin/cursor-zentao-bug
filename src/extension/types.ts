export type TimelineAuthor = "ai" | "user";

export type TimelineKind =
  | "pending_confirm"
  | "user_confirm"
  | "fix_success"
  | "note";

export type IssueCategory =
  | "approach_change"
  | "backend_api_missing"
  | "backend_logic"
  | "frontend_field_missing"
  | "frontend_field_wrong"
  | "other";

export type EntryStatus = "waiting" | "confirmed" | "fixed" | "cancelled";

export interface TimelineEntry {
  id: string;
  at: string;
  by: TimelineAuthor;
  kind: TimelineKind;
  category: IssueCategory;
  title: string;
  detail: string;
  status: EntryStatus;
  /** 关联的待确认条目 id（确认/修复成功时指向原 pending） */
  relatedEntryId?: string;
}

export interface BugFixRecord {
  id: string;
  product: string;
  bugId: string;
  bugTitle: string;
  createdAt: string;
  updatedAt: string;
  timeline: TimelineEntry[];
}

export interface FixLogStoreFile {
  version: 1;
  bugs: BugFixRecord[];
}

export const CATEGORY_LABELS: Record<IssueCategory, string> = {
  approach_change: "思路待确认 / 需更换方案",
  backend_api_missing: "后端接口缺失",
  backend_logic: "后端接口逻辑需完善",
  frontend_field_missing: "前端缺失传入字段",
  frontend_field_wrong: "前端字段错误",
  other: "其他待完善",
};

export const KIND_LABELS: Record<TimelineKind, string> = {
  pending_confirm: "待确认",
  user_confirm: "用户确认",
  fix_success: "修复成功",
  note: "备注",
};
