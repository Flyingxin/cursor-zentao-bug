# 修复跟进日志（文件桥 · 本机全局）

侧边栏监听**本机全局**日志文件；AI 写入后自动刷新。数据不跟项目走、不进 Git，任意工作区打开扩展都能看到同一份离线统计。

## 数据文件位置

- **不要**再写到项目根目录的 `.cursor/zentao-fix-log.json`
- 写入提示词中给出的 **本机绝对路径**（扩展 `globalStorage` 下的 `zentao-fix-log.json`）
- Windows 上路径形态类似：  
  `%APPDATA%\Cursor\User\globalStorage\<publisher>.<extension-id>\zentao-fix-log.json`
- **字段 schema**：扩展安装目录内 `.cursor/zentao-fix-log.schema.json`（只读对照，非数据文件）

## 写入规则

- 文件不存在时创建：`{ "version": 1, "bugs": [] }`，之后**只追加**
- `bugs[].id` = `{产品名}#{bugId}`（**产品名优先用名称**，不要只用数字 ID）
- 时间线字段见 schema：`id, at, by, kind, category, title, detail, status`，可选 `relatedEntryId`
- `kind`：`pending_confirm` | `user_confirm` | `fix_success` | `note`
- 存疑：`kind=pending_confirm`，`status=waiting`；**`detail` 必填存疑理由**（现象、为何卡住、等用户确认什么）
- 用户确认：原 pending → `confirmed`，并追加 `user_confirm`
- **修复成功（必记，便于追溯）**：无论是否经过存疑，AI/用户修好后都必须追加 `fix_success`（`status=fixed`）；**`detail` 必填修复理由**（根因、改了哪些端/文件要点、为何这样改）。禁止只改代码不写日志。
- 侧边栏「修复跟进」可按 **存疑 / 完成** 筛选：存疑 = 仍有 `waiting` 的 `pending_confirm`；完成 = 已有 `fix_success` 且无等待中存疑。
