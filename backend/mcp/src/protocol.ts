// JSON-RPC 2.0 and the MCP methods this server answers (docs/design/MCP.md,
// "The MCP server"): stateless, single messages only, no sessions.
import type { Caller } from './auth.js';
import { instructions } from './instructions.js';
import type { Tool } from './tools.js';

export type Id = string | number;

/** JSON-RPC's error codes, as MCP uses them. */
export const ErrorCode = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  /** Server-defined: the hourly quota is spent. */
  quota: -32000
} as const;

export interface JsonRpcResponse {
  readonly jsonrpc: '2.0';
  readonly id: Id | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

/** What one parsed HTTP body holds. */
export type Message =
  | {
      readonly kind: 'request';
      readonly id: Id;
      readonly method: string;
      readonly params: unknown;
    }
  | { readonly kind: 'notification' }
  | { readonly kind: 'response' }
  | { readonly kind: 'invalid'; readonly error: JsonRpcResponse };

export const errorResponse = (id: Id | null, code: number, message: string): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id,
  error: { code, message }
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is Id =>
  typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));

/** Parses a body into one JSON-RPC message. Batches are refused (`-32600`). */
export function parseMessage(body: string): Message {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { kind: 'invalid', error: errorResponse(null, ErrorCode.parse, 'Parse error') };
  }
  const invalid = (id: Id | null, message: string): Message => ({
    kind: 'invalid',
    error: errorResponse(id, ErrorCode.invalidRequest, message)
  });
  if (Array.isArray(value)) return invalid(null, 'Batches are not supported');
  if (!isObject(value)) return invalid(null, 'Invalid request');
  const id = isId(value.id) ? value.id : null;
  if (value.jsonrpc !== '2.0') return invalid(id, 'Invalid request: jsonrpc must be "2.0"');
  if ('id' in value && !isId(value.id)) return invalid(null, 'Invalid request: bad id');

  if (typeof value.method === 'string') {
    if (!('id' in value)) return { kind: 'notification' };
    return { kind: 'request', id: id as Id, method: value.method, params: value.params };
  }
  if ('method' in value) return invalid(id, 'Invalid request: method must be a string');
  if (id !== null && ('result' in value || 'error' in value)) return { kind: 'response' };
  return invalid(id, 'Invalid request');
}

/** The protocol version when the client asks for one we don't support. */
export const fallbackVersion = '2025-06-18';
const newestVersion = '2026-07-28';

/** Echo the client's version if it's in our range, else the fallback. */
export function negotiateVersion(requested: unknown): string {
  return typeof requested === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(requested) &&
    requested >= fallbackVersion &&
    requested <= newestVersion
    ? requested
    : fallbackVersion;
}

export const serverInfo = { name: 'meal-planner', version: '1.0.0' } as const;

/** Answers one request for an authenticated caller. */
export async function answer(
  request: Extract<Message, { kind: 'request' }>,
  caller: Caller,
  tools: readonly Tool[]
): Promise<JsonRpcResponse> {
  const { id, method } = request;
  const ok = (result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });
  if (request.params !== undefined && !isObject(request.params)) {
    return errorResponse(id, ErrorCode.invalidParams, 'Invalid params: expected an object');
  }
  const params = request.params ?? {};

  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: negotiateVersion(params.protocolVersion),
        capabilities: { tools: {} },
        serverInfo,
        instructions
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({
        tools: tools.map(({ name, description, inputSchema, annotations }) => ({
          name,
          description,
          inputSchema,
          ...(annotations ? { annotations } : {})
        }))
      });
    case 'tools/call': {
      const tool = tools.find((candidate) => candidate.name === params.name);
      if (!tool) {
        return errorResponse(id, ErrorCode.invalidParams, `Unknown tool: ${String(params.name)}`);
      }
      const args = params.arguments ?? {};
      if (!isObject(args)) {
        return errorResponse(
          id,
          ErrorCode.invalidParams,
          'Invalid params: arguments must be an object'
        );
      }
      try {
        return ok(await tool.run(args, caller));
      } catch (error) {
        console.error(`Tool ${tool.name} failed`, error);
        return errorResponse(id, ErrorCode.internal, 'Internal error');
      }
    }
    default:
      return errorResponse(id, ErrorCode.methodNotFound, `Method not found: ${method}`);
  }
}
