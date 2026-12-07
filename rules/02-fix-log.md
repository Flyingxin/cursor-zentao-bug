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
- 存疑：`kind=pending_confirm`，`status=waiting`；**`detail` 必须用下方交接卡**
- 用户确认：原 pending → `confirmed`，并追加 `user_confirm`
- **修复成功（必记，便于追溯）**：无论是否经过存疑，AI/用户修好后都必须追加 `fix_success`（`status=fixed`）；**`detail` 必须用同一交接卡**（「改动」写已改内容）。禁止只改代码不写日志。
- 侧边栏「修复跟进」可按 **存疑 / 完成** 筛选：存疑 = 仍有 `waiting` 的 `pending_confirm`；完成 = 已有 `fix_success` 且无等待中存疑。
- `title` 保持一句话，方便列表扫读；定位细节全部放在 `detail`。

## AI 写入 detail 的交接卡（必用）

`pending_confirm`、`note`、`fix_success` 的 `detail` 都用这一张卡，方便开发直接打开文件。不要把生成项目的目录规范抄进来；契约以**当前仓库真实返回**为准。只写本次最小改动。

```text
【现象】一句话
【判定】HTTP …；body.code …；msg …；关键字段有无
【落点】
- 前端：路径 / 符号 — 为何相关（纯后端问题时可写「无」）
- 后端：路径 / 符号 — 为何相关（含库表/数据；纯前端问题时可写「无」）
【根因】一句话
【改动】只列本次要改或已改的端与文件
【待确认】无，或仅手动改库 / 需人授权 / 产品拍板
```

- 【判定】必须分开写 HTTP 与 `body.code`。HTTP 200 且 `body.code` 非 200 时，按业务码下结论，不要再请人核对 Network。
- 【落点】写仓库内真实路径和函数/类名（如 `AuthController.userLogin`），不写泛泛的「后端接口」。
- 【待确认】边界见 `04-doubt-rules.md`。能对代码得出的契约、状态码、文案，写进【判定】或【根因】，不要写进【待确认】。
