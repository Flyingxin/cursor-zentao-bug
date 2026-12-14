# 禅道 Bug 修复跟进（Cursor / VS Code 扩展）

侧边栏登录禅道、筛选产品/人员/优先级、以卡片查看 Bug，并一键复制含详情与图片 URL 的修复提示词。存疑写入本机扩展 globalStorage（跨项目离线统计，不进 Git）。

对接禅道 **22.x**（REST API v1：`/api.php/v1` + Header `Token`）。需禅道 ≥16.5；已在 22.7 验证。

**明确不做**：在禅道点解决 / 关闭 Bug；不提供 MCP Server。

## 功能

活动栏 **禅道 Bug**：登录禅道 → 筛产品/状态/人员/优先级 → Bug 卡片（展开详情 / 复制提示词）；内含「修复跟进」日志 Tab。

- 账号密码仅存本机 `SecretStorage`，不会写入提示词。
- 全局日志：扩展 `globalStorage/zentao-fix-log.json`（AI 与侧边栏共用；**凡存疑必须写入提示词中的绝对路径**）。

## 安装 / 更新

```bash
npm install
npm run ext:update
```

然后在 Cursor：`Ctrl+Shift+P` → **Developer: Reload Window**。

| 命令 | 作用 |
|------|------|
| `npm run ext:update` | 编译 + 打 VSIX + 安装到 Cursor（推荐） |
| `npm run build` | 只编译扩展 |
| `npm run watch:extension` | 监听编译（可配合 F5） |

也可打开本仓库按 `F5` 启动扩展开发主机。

## 使用流程

1. 活动栏打开 **禅道 Bug**
2. 登录 → 选择产品 → 刷新列表
3. 在 Bug 卡片上：**展开详情** / **开窗口查看** / **复制提示词**
4. 到 Agent 对话 `Ctrl+V`，按 skill 修复
5. 有存疑时 AI 写入修复跟进日志，确认后再继续

## 项目 Skill

`.cursor/skills/zentao-bug/SKILL.md`：粘贴提示词修 Bug 时，强制「存疑落盘、不点解决」。
