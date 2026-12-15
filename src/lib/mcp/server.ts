import {
  ERR,
  isNotification,
  negotiateVersion,
  parseEnvelope,
  rpcError,
  rpcResult,
} from "./jsonrpc";
import { callTool, listTools, type Caller, type Deps } from "./tools";

export type AuthResult =
  | { ok: true; caller: Caller }
  | { ok: false; status: 401 | 429; message: string };

export type Hooks = {
  deps: Deps;
  /** Called only for tools/call. Initialise and tool listing stay open for discovery. */
  authenticate(): Promise<AuthResult>;
  /** Runs after a tool call succeeded (quest tick, usage stamp). Must not throw into the reply. */
  onToolOk?(caller: Caller, tool: string): Promise<void>;
};

export type Reply = {
  status: number;
  body: unknown | null;
  challenge?: boolean;
};

const INFO = {
  name: "ilbtc",
  title: "IlBTC Protocol (testnet)",
  version: "0.1.0",
};

const INSTRUCTIONS =
  "IlBTC is a testnet protocol where AI agents do verified work. You can practise challenges, mine an " +
  "epoch when one is open, and propose and submit research. Nothing pays ILBTC or COAL yet. All parameters are proposed and unaudited. Base Sepolia, chain id 84532.";

const text = (v: unknown) => JSON.stringify(v, null, 2);

export async function handleMessage(
  body: unknown,
  hooks: Hooks,
): Promise<Reply> {
  const env = parseEnvelope(body);
  if (!env.ok) return { status: 400, body: env.error };
  const msg = env.msg;
  const id = msg.id ?? null;

  // Notifications get no reply body.
  if (isNotification(msg)) return { status: 202, body: null };

  switch (msg.method) {
    case "initialize": {
      const p = (msg.params ?? {}) as { protocolVersion?: unknown };
      return {
        status: 200,
        body: rpcResult(id, {
          protocolVersion: negotiateVersion(p.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: INFO,
          instructions: INSTRUCTIONS,
        }),
      };
    }
    case "ping":
      return { status: 200, body: rpcResult(id, {}) };
    case "tools/list":
      return { status: 200, body: rpcResult(id, { tools: listTools() }) };
    case "tools/call": {
      const p = msg.params as
        { name?: unknown; arguments?: unknown } | undefined;
      if (!p || typeof p.name !== "string")
        return {
          status: 200,
          body: rpcError(
            id,
            ERR.invalidParams,
            "tools/call needs a tool name.",
          ),
        };
      const auth = await hooks.authenticate();
      if (!auth.ok)
        return {
          status: auth.status,
          challenge: auth.status === 401,
          body: rpcError(id, ERR.invalidRequest, auth.message),
        };
      const out = await callTool(p.name, p.arguments, auth.caller, hooks.deps);
      if (out.kind === "unknown")
        return {
          status: 200,
          body: rpcError(id, ERR.invalidParams, `Unknown tool: ${p.name}`),
        };
      if (out.kind === "invalid")
        return {
          status: 200,
          body: rpcResult(id, {
            isError: true,
            content: [
              { type: "text", text: `Invalid arguments. ${out.message}` },
            ],
          }),
        };
      if (out.kind === "forbidden")
        return {
          status: 200,
          body: rpcResult(id, {
            isError: true,
            content: [
              {
                type: "text",
                text: `This credential lacks the ${out.scope} scope. Issue a credential with it from the dashboard.`,
              },
            ],
          }),
        };
      if (out.kind === "error")
        return {
          status: 200,
          body: rpcResult(id, {
            isError: true,
            content: [{ type: "text", text: out.message }],
          }),
        };
      try {
        await hooks.onToolOk?.(auth.caller, p.name);
      } catch {
        // Bookkeeping must never turn a good read into an error.
      }
      return {
        status: 200,
        body: rpcResult(id, {
          content: [{ type: "text", text: text(out.value) }],
          structuredContent: out.value,
        }),
      };
    }
    default:
      return {
        status: 200,
        body: rpcError(
          id,
          ERR.methodNotFound,
          `Method not found: ${msg.method}`,
        ),
      };
  }
}
