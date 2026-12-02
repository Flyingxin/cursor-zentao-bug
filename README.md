# cursor-zentao-bug

禅道企业版 Bug **查询** MCP Server，供 Cursor Agent 拉取 Bug 信息并在本地改代码。

**明确不做**：解决 / 关闭禅道 Bug。改完后由 Agent 向用户汇报，用户自行在禅道点解决。

## 功能

| MCP 工具 | 说明 |
|----------|------|
| `zentao_get_bug` | 按 Bug ID 获取详情 |
| `zentao_list_product_bugs` | 按产品分页列 Bug |
| `zentao_list_products` | 列出产品 |

认证：运行时由用户输入账号密码（`zentao_login`），再走会话接口（`/?mode=getconfig` → `POST /user-login.json` → `bug-view-{id}.json`）。

- 凭证**只存在当前 MCP 进程内存**，不要写进 `mcp.json` / 仓库。
- 客户端若支持 MCP 表单弹窗，`zentao_login` 无参即可弹出输入框；否则 Agent 在对话里向你要账号密码再传入工具。
- 站点 `https://zentao.shlongyi.cn`（约 15.2）标准 REST `/api.php/v1/tokens` 不可用；`/qa/` 只是测试模块页。

## 准备

```bash
npm install
npm run build
```

## 接入 Cursor

只需配置地址（可选）与启动命令，**不必**写账号密码：

```json
{
  "mcpServers": {
    "zentao-bug": {
      "command": "node",
      "args": ["C:/userData/me/cursor-zentao-bug/dist/index.js"],
      "env": {
        "ZENTAO_URL": "https://zentao.shlongyi.cn"
      }
    }
  }
}
```

配置后重启 MCP，对话里说「登录禅道」或「查 Bug 1234」——未登录时会请你输入账号密码。

## 项目 Skill

仓库内已带 `.cursor/skills/zentao-bug/SKILL.md`：在对应业务项目中复制该 skill，或把本仓库作为规则来源，Agent 会按「查询 → 改代码 → 汇报用户、不点解决」执行。

## 本地运行

```bash
npm run build
npm start
```

stdio MCP，需由 Cursor 拉起；直接跑起来后会等待标准输入。
