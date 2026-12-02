export type DevRole = "frontend" | "backend" | "fullstack";

export const DEV_ROLE_LABELS: Record<DevRole, string> = {
  frontend: "前端",
  backend: "后端",
  fullstack: "全栈",
};

export const DEV_ROLE_OPTIONS: Array<{ value: DevRole; label: string }> = [
  { value: "frontend", label: "前端" },
  { value: "backend", label: "后端" },
  { value: "fullstack", label: "全栈" },
];

export function isDevRole(value: unknown): value is DevRole {
  return value === "frontend" || value === "backend" || value === "fullstack";
}
