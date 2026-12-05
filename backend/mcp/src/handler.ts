// The HTTP side of the MCP endpoint (docs/design/MCP.md): an API Gateway HTTP
// API (payload format 2.0) event in, a response out. Streamable HTTP in
// stateless JSON mode: POST /mcp answers with JSON, GET gets 405, and no
// Mcp-Session-Id is ever issued.
import { AuthError, type Authenticate, type Caller } from './auth.js';
import { discoveryDocument, discoveryPath } from './discovery.js';
import {
  answer,
  ErrorCode,
  errorResponse,
  parseMessage,
  type JsonRpcResponse
} from './protocol.js';
import { secondsUntilNextUtcHour, type Quota } from './quota.js';
import type { Tool } from './tools.js';

/** The parts of an HTTP API payload 2.0 event the handler reads. */
export interface HttpEvent {
  readonly rawPath: string;
  /** API Gateway lower-cases header names in payload 2.0. */
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly body?: string;
  readonly isBase64Encoded?: boolean;
  readonly requestContext: { readonly http: { readonly method: string } };
}

export interface HttpResult {
  readonly statusCode: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

export interface HandlerOptions {
  /** The MCP endpoint URL (`MCP_RESOURCE`): the tokens' audience. */
  readonly resource: string;
  /** The Cognito user pool's issuer URL (`USER_POOL_ISSUER`). */
  readonly issuer: string;
  readonly authenticate: Authenticate;
  readonly quota: Quota;
  readonly tools: readonly Tool[];
  readonly now?: () => Date;
}

/** Request bodies over this many bytes get 413. */
export const maxBodyBytes = 64 * 1024;

const jsonHeaders = { 'content-type': 'application/json' } as const;

const jsonResult = (
  statusCode: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {}
): HttpResult => ({
  statusCode,
  headers: { ...jsonHeaders, ...headers },
  body: JSON.stringify(body)
});

const rpcError = (statusCode: number, code: number, message: string, headers = {}) =>
  jsonResult(statusCode, errorResponse(null, code, message), headers);

/** `Bearer <token>`, with the scheme in any case; `undefined` otherwise. */
function bearerToken(headers: HttpEvent['headers']): string | undefined {
  const match = /^Bearer +(\S+)\s*$/i.exec(headers?.authorization ?? '');
  return match?.[1];
}

function bodyText(event: HttpEvent): string {
  const body = event.body ?? '';
  return event.isBase64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
}

export function createHandler(options: HandlerOptions): (event: HttpEvent) => Promise<HttpResult> {
  const now = options.now ?? (() => new Date());
  const origin = new URL(options.resource).origin;
  const resourcePath = new URL(options.resource).pathname;
  const metadataUrl = `${origin}${discoveryPath}`;
  const discovery = jsonResult(200, discoveryDocument(options));
  // The challenge the MCP spec requires: the only way a client facing /mcp
  // finds discovery that lives at the origin root.
  const unauthorized = rpcError(401, ErrorCode.invalidRequest, 'Unauthorized', {
    'www-authenticate': `Bearer resource_metadata="${metadataUrl}"`
  });

  async function authenticate(event: HttpEvent): Promise<Caller | undefined> {
    const token = bearerToken(event.headers);
    if (!token) return undefined;
    try {
      return await options.authenticate(token);
    } catch (error) {
      if (error instanceof AuthError) return undefined;
      throw error;
    }
  }

  async function post(event: HttpEvent): Promise<HttpResult> {
    const body = bodyText(event);
    if (Buffer.byteLength(body, 'utf8') > maxBodyBytes) {
      return rpcError(413, ErrorCode.invalidRequest, 'Request body too large');
    }
    // Authentication, then the quota, before anything else: a stranger
    // never reaches DynamoDB or the API.
    const caller = await authenticate(event);
    if (!caller) return unauthorized;
    if (!(await options.quota.take())) {
      return rpcError(
        429,
        ErrorCode.quota,
        'The meal planner’s hourly limit of MCP calls has been reached. Try again at the top of the next hour (UTC).',
        { 'retry-after': String(secondsUntilNextUtcHour(now())) }
      );
    }

    const message = parseMessage(body);
    switch (message.kind) {
      case 'notification':
      case 'response':
        return { statusCode: 202, headers: {}, body: '' };
      case 'invalid':
        return jsonResult(400, message.error);
      case 'request': {
        const response: JsonRpcResponse = await answer(message, caller, options.tools);
        return jsonResult(200, response);
      }
    }
  }

  return async (event) => {
    const method = event.requestContext.http.method.toUpperCase();
    const path = event.rawPath.replace(/\/+$/, '') || '/';
    if (path === resourcePath) {
      if (method === 'POST') return post(event);
      return { statusCode: 405, headers: { allow: 'POST' }, body: '' };
    }
    if (path === discoveryPath) {
      if (method === 'GET') return discovery;
      return { statusCode: 405, headers: { allow: 'GET' }, body: '' };
    }
    return jsonResult(404, { error: 'Not found' });
  };
}
