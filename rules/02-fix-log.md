# 修复跟进日志（文件桥）

侧边栏「修复跟进」只读工作区日志文件；AI 写入后扩展自动刷新，无需与扩展 IPC 直连。

## 数据文件位置

- **通用相对路径（跨人安装都正确）**：当前工作区根目录下的 `.cursor/zentao-fix-log.json`
- **字段/枚举 schema**：工作区或扩展内的 `.cursor/zentao-fix-log.schema.json`（以能读到的为准）
- 不要写死盘符/用户目录；换机器只要打开对应工作区即可
- 提示词中若附带「本机绝对路径」，仅用于定位当前工作区日志文件

## 写入规则

- 文件不存在时创建：`{ "version": 1, "bugs": [] }`，之后**只追加**，勿清空他人记录
- `bugs[].id` = `{产品名}#{bugId}`（**产品名优先用名称**，不要只用数字 ID）
- 时间线字段见 schema：`id, at, by, kind, category, title, detail, status`，可选 `relatedEntryId`
- `kind`：`pending_confirm` | `user_confirm` | `fix_success` | `note`
- 存疑：`kind=pending_confirm`，`status=waiting`
- 用户确认：原 pending → `confirmed`，并追加 `user_confirm`
- 修复成功：追加 `fix_success`（`status=fixed`）
