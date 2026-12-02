---
name: zentao-bug
description: >-
  通过禅道 MCP 查询 Bug 并在代码仓库中修复。当用户提到禅道 Bug、Bug 号、修复/修改某个
  Bug、zentao bug 时使用。禁止在禅道上点击或调用「解决 Bug」。
---

# 禅道 Bug 修复工作流

## 强制规则

1. **只读禅道状态**：可用 MCP 工具查询 Bug；**禁止**解决、关闭、激活或以任何方式把禅道 Bug 标为已解决。
2. 代码改完后**向用户汇报**结果；由用户自行在禅道界面点「解决」。
3. 若用户要求「顺便在禅道点解决」，明确拒绝并说明当前策略不允许。
4. **账号密码由用户现场提供**：不要要求用户写进 `mcp.json` / `.env`；调用 `zentao_login`。不要在回复里回显完整密码。

## 标准流程

用户说「修改 / 修复 Bug xxx」时：

1. 若未登录：先 `zentao_auth_status`；未登录则请用户提供账号密码，再 `zentao_login`（可先无参尝试弹窗；失败则带 `account`、`password` 再调）。
2. 调用 `zentao_get_bug`，传入 Bug 编号，阅读标题、状态、重现步骤、指派人。
3. 若不知道产品 ID、需要浏览列表：先用 `zentao_list_products`，再用 `zentao_list_product_bugs`。
4. 在当前代码仓库定位并修复问题；保持改动范围与该 Bug 相关。
5. 修复完成后向用户汇报，建议包含：
   - Bug 编号与标题
   - 原因简述
   - 改动了哪些文件 / 要点
   - 如何验证
   - 提醒：**请用户自行在禅道点解决**（AI 不会操作）

## 可用 MCP 工具

| 工具 | 用途 |
|------|------|
| `zentao_login` | 用户输入账号密码登录（会话内存） |
| `zentao_logout` | 清除登录态 |
| `zentao_auth_status` | 查看是否已登录 |
| `zentao_get_bug` | 按 ID 拉详情 |
| `zentao_list_product_bugs` | 按产品列 Bug |
| `zentao_list_products` | 列产品，拿 productId |

## 汇报模板

```markdown
## Bug #{id} {title}

**原因**：...
**改动**：...
**验证**：...

禅道状态未改动，请你在禅道中自行确认并点「解决」。
```
