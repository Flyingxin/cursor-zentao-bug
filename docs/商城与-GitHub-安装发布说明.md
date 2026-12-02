# 禅道 Bug 修复跟进 · 商城上架、商城安装与 GitHub 安装

本文分三块：

1. **如何上架扩展商城**（VS Code Marketplace / Open VSX）  
2. **用户如何从商城安装**  
3. **如何通过 GitHub 安装 / 分发**  

本地源码与 VSIX 安装见 [本地安装说明](./本地安装说明.md)。  
产品流程见 [插件流程产品说明](./插件流程产品说明.md)。

> 说明：Cursor 常用 **Open VSX** 与本地 VSIX；也可安装兼容的 VS Code 扩展。以下按「可上架公开商城」的完整路径写；若仅公司内部使用，用 VSIX / 私有 GitHub Release 即可。

---

## 一、上架前准备（仓库侧）

### 1.1 `package.json` 建议补齐

上架前请确认（示例字段，按你们实际情况改）：

```json
{
  "name": "cursor-zentao-bug",
  "displayName": "禅道 Bug 修复跟进",
  "version": "1.2.1",
  "publisher": "你的PublisherId",
  "description": "…",
  "icon": "media/logo.jpg",
  "repository": {
    "type": "git",
    "url": "https://github.com/你的组织/cursor-zentao-bug"
  },
  "bugs": {
    "url": "https://github.com/你的组织/cursor-zentao-bug/issues"
  },
  "license": "MIT",
  "engines": {
    "vscode": "^1.85.0"
  }
}
```

注意：

- **`publisher` 必须与商城账号下的 Publisher 一致**（当前仓库若为 `local-zentao-bug`，上架前需改成已注册 ID）  
- **`icon`**：建议正方形 PNG（≥128×128）；JPG 多数情况可用，PNG 更稳妥  
- 增加 `repository` 后，打包可去掉临时的 `--allow-missing-repository`（视你们脚本而定）  
- 确认 VSIX 内包含 `rules/`、`media/`、`out/`、`package.json`

### 1.2 本地先打通打包

```bash
npm install
npm run build
npx vsce package --skip-license -o cursor-zentao-bug.vsix
```

用 [本地安装说明](./本地安装说明.md) 验证安装与功能。

### 1.3 个人访问令牌（Marketplace）

1. 打开 [Azure DevOps](https://dev.azure.com) / Microsoft 账号体系下的 Marketplace 发布流程  
2. 在 [Visual Studio Marketplace 管理](https://marketplace.visualstudio.com/manage) 创建 **Publisher**  
3. 创建用于发布的 Personal Access Token（PAT），权限需包含 Marketplace 发布（按微软当前文档勾选）  
4. 本地登录：

```bash
npx vsce login 你的PublisherId
# 粘贴 PAT
```

---

## 二、上架 Visual Studio Marketplace

适用于：希望在 **VS Code 扩展市场** 公开搜索安装（Cursor 用户有时也可装兼容扩展，以实际客户端为准）。

### 2.1 发布

```bash
npm run build
npx vsce publish
# 或指定版本
npx vsce publish 1.2.2
```

首次发布后，扩展页形态类似：

```text
https://marketplace.visualstudio.com/items?itemName=你的PublisherId.cursor-zentao-bug
```

### 2.2 后续更新

1. 修改代码与 `package.json` 的 `version`（遵循 semver）  
2. `npx vsce publish`  
3. 用户侧扩展会提示更新（或手动更新）

### 2.3 注意事项

- 发布内容会公开；不要打进含密钥的文件  
- README / 变更说明会被市场展示；可保持根 `README.md` 精简，详细能力链到 `docs/`  
- 审核与生效可能有延迟  

官方参考：[Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)

---

## 三、上架 Open VSX（Cursor 常用）

许多 Cursor 用户从 **Open VSX** 获取扩展。

### 3.1 账号与命名空间

1. 打开 [Open VSX](https://open-vsx.org/)  
2. 注册并创建 **namespace**（对应 publisher）  
3. 按站点说明创建 access token  

### 3.2 发布（o vsx）

```bash
npm install -g ovsx
ovsx create-namespace 你的Namespace   # 若尚未创建
ovsx publish cursor-zentao-bug.vsix -p 你的_OpenVSX_Token
```

或：

```bash
npx ovsx publish -p 你的_OpenVSX_Token
```

扩展页类似：

```text
https://open-vsx.org/extension/你的Namespace/cursor-zentao-bug
```

官方参考：[Open VSX Publishing](https://github.com/eclipse/openvsx/wiki/Publishing-Extensions)

---

## 四、用户如何从商城安装

### 4.1 在 Cursor / VS Code 扩展视图搜索（上架成功后）

1. 打开扩展视图（`Ctrl+Shift+X`）  
2. 搜索：**禅道 Bug 修复跟进** 或 `cursor-zentao-bug`  
3. 点击 **安装** → Reload（如提示）  
4. 活动栏打开 **禅道 Bug**

若搜不到：可能尚未上架、命名空间不同，或当前客户端市场源未包含该仓库（Cursor 可检查是否启用 Open VSX）。

### 4.2 用商品页一键协议安装（VS Code）

浏览器打开 Marketplace 扩展页后，可用：

```text
vscode:extension/你的PublisherId.cursor-zentao-bug
```

或在文档中写：

```bash
code --install-extension 你的PublisherId.cursor-zentao-bug
cursor --install-extension 你的PublisherId.cursor-zentao-bug
```

（以实际上架后的 `publisher.name` 为准。）

---

## 五、通过 GitHub 安装与分发

适合：未上架、内测、或希望版本与源码同源可控。

### 5.1 方式 A：Clone 源码后本地安装（推荐给开发者）

```bash
git clone https://github.com/你的组织/cursor-zentao-bug.git
cd cursor-zentao-bug
npm install
npm run ext:update
```

然后 **Developer: Reload Window**。细节见 [本地安装说明](./本地安装说明.md)。

### 5.2 方式 B：GitHub Release 附带 VSIX（推荐给同事）

**维护者：**

1. `npm run ext:pack` 得到 `cursor-zentao-bug.vsix`  
2. GitHub → **Releases** → Draft a new release  
3. Tag 例如 `v1.2.1`，上传 `cursor-zentao-bug.vsix`  
4. 在 Release 说明里写清安装命令与 Reload 步骤  

**使用者：**

1. 打开仓库 Release 页，下载 `cursor-zentao-bug.vsix`  
2. 执行：

```bash
cursor --install-extension ./cursor-zentao-bug.vsix --force
```

或「从 VSIX 安装…」  

3. Reload Window  

### 5.3 方式 C：GitHub Action 自动发版（可选）

可在 `.github/workflows` 中：

- `npm ci && npm run build`  
- `npx vsce package`  
- 上传 Artifact / 创建 Release  
- （可选）`vsce publish` / `ovsx publish` 用 Secrets 中的 Token  

此处不强制绑定某一流水线模板；按团队 CI 习惯配置即可。

### 5.4 方式 D：文档中的「GitHub 安装」段落模板（可贴到仓库首页）

```markdown
## 从 GitHub 安装

**开发者（源码）：**
```bash
git clone <本仓库 URL>
cd cursor-zentao-bug
npm install
npm run ext:update
```
然后 Ctrl+Shift+P → Developer: Reload Window。

**普通用户（VSIX）：**
1. 打开 Releases，下载最新 `cursor-zentao-bug.vsix`
2. `cursor --install-extension ./cursor-zentao-bug.vsix --force`
3. Reload Window
```

---

## 六、三种分发路径怎么选

| 场景 | 建议 |
|------|------|
| 自己改代码、联调 | 源码 `npm run ext:update` |
| 公司内部快速分享 | GitHub Release + VSIX，或共享盘 VSIX |
| 希望 Cursor 用户搜索安装 | 上架 **Open VSX** |
| 希望 VS Code 市场曝光 | 上架 **Visual Studio Marketplace** |
| 两者都要 | Marketplace + Open VSX 都发同一版本 |

---

## 七、上架检查清单

- [ ] `publisher` 已在目标商城注册且与 `package.json` 一致  
- [ ] `version` 已 bump，且未与已发布版本冲突  
- [ ] `icon` / `README` / `repository` 已就绪  
- [ ] VSIX 内含 `rules/*.md`、`media/`、`out/`  
- [ ] 本地 VSIX 安装回归：登录、列表、复制提示词、写日志、树状跟进  
- [ ] 未打包进 `.env`、账号、内网密码  
- [ ] （可选）GitHub Release 已挂 VSIX 与更新说明  

---

## 八、安全与合规

- PAT / Open VSX Token 只放 CI Secrets 或本机，勿提交仓库  
- 扩展描述中勿承诺「自动在禅道点解决」——本产品明确不做  
- 若禅道地址为内网，文档中注明「需能访问公司禅道」即可，不必公开具体域名（可按需）  
