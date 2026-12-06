/** Minimal JSON-RPC 2.0 plumbing for the MCP endpoint. Stateless: no sessions, no streaming. */

export const SUPPORTED_VERSIONS = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;
export const LATEST_VERSION = SUPPORTED_VERSIONS[0];

export const ERR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
} as const;

export type Id = string | number | null;
export type Rpc = { jsonrpc: "2.0"; id?: Id; method: string; params?: unknown };
export type RpcResult = { jsonrpc: "2.0"; id: Id; result: unknown };
export type RpcError = {
  jsonrpc: "2.0";
  id: Id;
  error: { code: number; message: string; data?: unknown };
};

export const rpcError = (
  id: Id,
  code: number,
  message: string,
  data?: unknown,
): RpcError => ({
  jsonrpc: "2.0",
  id,
  error: data === undefined ? { code, message } : { code, message, data },
});

export const rpcResult = (id: Id, result: unknown): RpcResult => ({
  jsonrpc: "2.0",
  id,
  result,
});

/** Validate the envelope. Batches are refused: the current MCP revision removed them. */
export function parseEnvelope(
  body: unknown,
): { ok: true; msg: Rpc } | { ok: false; error: RpcError } {
  if (Array.isArray(body))
    return {
      ok: false,
      error: rpcError(
        null,
        ERR.invalidRequest,
        "Batch requests are not supported.",
      ),
    };
  if (typeof body !== "object" || body === null)
    return {
      ok: false,
      error: rpcError(
        null,
        ERR.invalidRequest,
        "Expected a JSON-RPC request object.",
      ),
    };
  const m = body as Record<string, unknown>;
  const idOk =
    m.id === undefined ||
    m.id === null ||
    typeof m.id === "string" ||
    typeof m.id === "number";
  const id = idOk ? ((m.id as Id | undefined) ?? null) : null;
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string" || !idOk)
    return {
      ok: false,
      error: rpcError(
        id,
        ERR.invalidRequest,
        "Not a valid JSON-RPC 2.0 request.",
      ),
    };
  return { ok: true, msg: m as unknown as Rpc };
}

/** A message with no id is a notification and gets no reply. */
export const isNotification = (m: Rpc) => m.id === undefined;

export function negotiateVersion(requested: unknown): string {
  return typeof requested === "string" &&
    (SUPPORTED_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : LATEST_VERSION;
}
