#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod/v4";
import {
  ZenTaoClient,
  loadBaseUrlFromEnv,
  loadOptionalCredentialsFromEnv,
  summarizeBug,
} from "./zentao-client.js";

const POLICY =
  "策略：本 MCP 仅提供禅道 Bug 查询。禁止调用任何「解决 / 关闭 / 激活」类禅道操作；代码改完后向用户汇报，由用户自行在禅道点解决。";

const AUTH_HINT =
  "若未登录：先向用户索取禅道账号和密码，再调用 zentao_login（不要把密码写进项目配置文件）。";

function textResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text:
          typeof payload === "string" ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

const server = new McpServer({
  name: "zentao-bug",
  version: "1.1.0",
});

const client = new ZenTaoClient({
  baseUrl: loadBaseUrlFromEnv(),
  ...loadOptionalCredentialsFromEnv(),
});

function requireLoginMessage(): string {
  return `尚未登录禅道。${AUTH_HINT}`;
}

async function elicitCredentials(): Promise<
  | { ok: true; account: string; password: string }
  | { ok: false; message: string }
> {
  try {
    const result = await server.server.elicitInput({
      mode: "form",
      message: "请输入禅道登录账号和密码（仅保存在本次 MCP 会话内存中，不会写入配置文件）：",
      requestedSchema: {
        type: "object",
        properties: {
          account: {
            type: "string",
            title: "账号",
            description: "禅道登录名",
            minLength: 1,
          },
          password: {
            type: "string",
            title: "密码",
            description: "禅道登录密码",
            minLength: 1,
          },
        },
        required: ["account", "password"],
      },
    });

    if (result.action === "accept" && result.content) {
      const account = String(result.content.account ?? "").trim();
      const password = String(result.content.password ?? "");
      if (!account || !password) {
        return { ok: false, message: "账号或密码为空，已取消登录。" };
      }
      return { ok: true, account, password };
    }

    if (result.action === "decline") {
      return { ok: false, message: "用户拒绝提供账号密码。" };
    }
    return { ok: false, message: "用户取消了登录。" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      message: `当前客户端不支持弹窗输入（${message}）。请在对话里向用户索取账号密码后，再次调用 zentao_login 并传入 account、password。`,
    };
  }
}

server.registerTool(
  "zentao_login",
  {
    title: "登录禅道",
    description:
      "登录禅道。优先由用户现场输入账号密码：可先不传参尝试弹窗收集；若不支持弹窗，向用户索取后传入 account、password。" +
      "凭证仅保存在本次 MCP 进程内存，不要写入仓库或 mcp.json。" +
      AUTH_HINT,
    inputSchema: {
      account: z
        .string()
        .min(1)
        .optional()
        .describe("禅道账号；省略时尝试向用户弹窗索取"),
      password: z
        .string()
        .min(1)
        .optional()
        .describe("禅道密码；省略时尝试向用户弹窗索取"),
      baseUrl: z
        .string()
        .url()
        .optional()
        .describe("可选，覆盖禅道根地址，默认用环境变量或 https://zentao.shlongyi.cn"),
    },
  },
  async ({ account, password, baseUrl }) => {
    try {
      if (baseUrl) {
        client.setBaseUrl(baseUrl);
      }

      let nextAccount = account?.trim();
      let nextPassword = password;

      if (!nextAccount || !nextPassword) {
        const elicited = await elicitCredentials();
        if (!elicited.ok) {
          return errorResult(
            `${elicited.message} 也可以直接把 account、password 作为参数传入 zentao_login。`,
          );
        }
        nextAccount = elicited.account;
        nextPassword = elicited.password;
      }

      await client.loginWithCredentials(nextAccount, nextPassword);
      return textResult({
        ok: true,
        message: "禅道登录成功。凭证仅保存在当前 MCP 会话内存中。",
        account: client.getAccount(),
        baseUrl: client.getBaseUrl(),
        policy: POLICY,
      });
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "zentao_logout",
  {
    title: "退出禅道登录",
    description: "清除本次会话中的禅道账号、密码与登录态。",
    inputSchema: {},
  },
  async () => {
    client.clearCredentials();
    return textResult({
      ok: true,
      message: "已清除禅道登录凭证与会话。",
    });
  },
);

server.registerTool(
  "zentao_auth_status",
  {
    title: "查看禅道登录状态",
    description: "查看当前 MCP 会话是否已登录禅道（不返回密码）。",
    inputSchema: {},
  },
  async () => {
    return textResult({
      loggedIn: client.isLoggedIn(),
      hasCredentials: client.hasCredentials(),
      account: client.hasCredentials() ? client.getAccount() : "",
      baseUrl: client.getBaseUrl(),
      hint: client.isLoggedIn() ? "已登录，可直接查询 Bug。" : requireLoginMessage(),
    });
  },
);

server.registerTool(
  "zentao_get_bug",
  {
    title: "获取禅道 Bug 详情",
    description:
      "按 Bug ID 获取禅道 Bug 详情。使用前需已 zentao_login。" +
      POLICY +
      AUTH_HINT,
    inputSchema: {
      bugId: z.number().int().positive().describe("禅道 Bug 编号，例如 1234"),
    },
  },
  async ({ bugId }) => {
    try {
      if (!client.hasCredentials()) {
        return errorResult(requireLoginMessage());
      }
      const bug = await client.getBug(bugId);
      return textResult({
        policy: POLICY,
        bug: summarizeBug(bug),
      });
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "zentao_list_product_bugs",
  {
    title: "列出产品下的 Bug",
    description:
      "按产品 ID 分页列出禅道 Bug。使用前需已 zentao_login。" +
      POLICY +
      AUTH_HINT,
    inputSchema: {
      productId: z.number().int().positive().describe("禅道产品 ID"),
      page: z.number().int().positive().optional().describe("页码，默认 1"),
      limit: z
        .number()
        .int()
        .positive()
        .max(100)
        .optional()
        .describe("每页数量，默认 20，最大 100"),
      status: z
        .string()
        .optional()
        .describe("状态过滤：active | resolved | closed | all（可选）"),
    },
  },
  async ({ productId, page, limit, status }) => {
    try {
      if (!client.hasCredentials()) {
        return errorResult(requireLoginMessage());
      }
      const result = await client.listProductBugs(productId, {
        page: page ?? 1,
        limit: limit ?? 20,
        status,
      });
      return textResult({
        policy: POLICY,
        page: result.page,
        total: result.total,
        limit: result.limit,
        bugs: (result.bugs ?? []).map(summarizeBug),
      });
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "zentao_list_products",
  {
    title: "列出禅道产品",
    description:
      "列出可访问的禅道产品。使用前需已 zentao_login。" + POLICY + AUTH_HINT,
    inputSchema: {
      page: z.number().int().positive().optional().describe("页码，默认 1"),
      limit: z
        .number()
        .int()
        .positive()
        .max(100)
        .optional()
        .describe("每页数量，默认 50"),
    },
  },
  async ({ page, limit }) => {
    try {
      if (!client.hasCredentials()) {
        return errorResult(requireLoginMessage());
      }
      const result = await client.listProducts(page ?? 1, limit ?? 50);
      const products = (result.products ?? []).map((p) => ({
        id: Number(p.id),
        name: p.name,
        status: p.status ?? "",
      }));
      return textResult({
        policy: POLICY,
        page: result.page ?? page ?? 1,
        total: result.total ?? products.length,
        limit: result.limit ?? limit ?? 50,
        products,
      });
    } catch (error) {
      return errorResult(error);
    }
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    "zentao-bug MCP started (interactive login, query-only, resolve disabled)",
  );
}

main().catch((error) => {
  console.error("MCP server failed:", error);
  process.exit(1);
});
