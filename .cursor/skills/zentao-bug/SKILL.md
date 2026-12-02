---
name: zentao-bug
description: >-
  修复禅道 Bug：用户通常从扩展侧边栏复制含详情与图片 URL 的提示词并粘贴到对话。
  凡存疑必须写入 .cursor/zentao-fix-log.json。禁止在禅道点「解决」。
  不要向用户索取禅道账号密码（登录只在扩展侧边栏完成）。
---

# 禅道 Bug 修复工作流

## 强制规则

1. **不要索取账号密码**：扩展侧边栏负责登录与拉列表；对话里只会收到用户粘贴的 Bug 详情/提示词。
2. **只读禅道状态**：**禁止**在页面或接口上解决 / 关闭 / 激活 Bug。
3. 代码改完后**向用户汇报**；由用户自行在禅道点「解决」。
4. **凡存疑必须写日志（强制）**：只要出现不确定、需用户拍板、跨端依赖、信息不足、方案有分歧等情况，**先写入**工作区 `.cursor/zentao-fix-log.json` 时间线（`kind=pending_confirm`），向用户说明并**停下等待确认**，确认前不要按未确认方案大改。
5. 用户确认后追加 `user_confirm`；修复成功追加 `fix_success`。不要只在聊天里说「有疑问」却不落盘。

## 必须记入日志的存疑场景（举例，不限于此）

| category | 场景 |
|----------|------|
| `approach_change` | 需要换修复思路 / 多种改法需用户选 |
| `backend_api_missing` | 前端排查发现后端接口缺失 |
| `backend_logic` | 后端接口有但逻辑/返回可能不足 |
| `frontend_field_missing` | 后端排查发现前端缺字段 |
| `frontend_field_wrong` | 前端字段名/类型/传参错误 |
| `other` | 复现不清、缺截图、权限不明、环境不一致、需求歧义等任何其他存疑 |

## 标准流程

用户粘贴侧边栏生成的提示词，或说「修复 Bug xxx」时：

1. 优先使用用户消息里已提供的标题、步骤、指派人、**图片/视频 URL**。
2. 若详情不足：请用户在侧边栏再复制一次或补截图；**同时**可写一条 `pending_confirm`（category=`other`）说明缺什么。
3. 图片 URL 可能需登录才能打开——打不开就请用户补图，并记日志。
4. 定位代码并修复；范围保持与该 Bug 相关。
5. **一旦存疑** → 写 `pending_confirm` → 停下等确认。
6. 用户确认 → 写 `user_confirm` → 再改代码 → 成功写 `fix_success` → 汇报。

## 修复跟进日志

路径：工作区 `.cursor/zentao-fix-log.json`（与扩展「修复跟进」Tab 同步）。

- `bugs[].id` = `{产品名}#{bugId}`
- 时间线字段：`id`（uuid）、`at`（ISO）、`by`（`ai`|`user`）、`kind`、`category`、`title`、`detail`、`status`
- `kind`：`pending_confirm` | `user_confirm` | `fix_success` | `note`
- 文件不存在时先建 `{ "version": 1, "bugs": [] }`，只追加、不删历史。

### 写入示例

```json
{
  "id": "订单中心#1234",
  "product": "订单中心",
  "bugId": "1234",
  "bugTitle": "提交订单失败",
  "createdAt": "2026-03-02T02:00:00.000Z",
  "updatedAt": "2026-03-02T02:00:00.000Z",
  "timeline": [
    {
      "id": "换成新的 uuid",
      "at": "2026-03-02T02:00:00.000Z",
      "by": "ai",
      "kind": "pending_confirm",
      "category": "backend_api_missing",
      "title": "缺少创建订单校验接口",
      "detail": "前端调用 /api/order/validate 404，需确认补接口还是改用现有接口",
      "status": "waiting"
    }
  ]
}
```

## 汇报模板

```markdown
## Bug #{id} {title}

**原因**：...
**改动**：...
**验证**：...
**跟进**：已更新 `.cursor/zentao-fix-log.json`（列出本次写入的 pending/confirm/success；若无存疑也写明「无待确认项」）

禅道状态未改动，请你在禅道中自行确认并点「解决」。
```
