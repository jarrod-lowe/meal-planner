// The tool registry (docs/design/MCP.md, "Tools"). Each tool validates its
// arguments, replays the REST API with the caller's token, and renders
// compact text.
import { ApiError, NetworkError } from '#lib/api/core.js';
import type { Replay } from './api.js';
import type { Caller } from './auth.js';

/** A tool's result, as MCP's `tools/call` returns it. */
export interface ToolResult {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  /** A tool error: the text says what went wrong, for the model to relay. */
  readonly isError?: true;
}

/** The JSON Schema of a tool's arguments: always an object. */
export interface InputSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
}

export interface Tool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: InputSchema;
  /** MCP tool annotations, such as `readOnlyHint`. */
  readonly annotations?: Readonly<Record<string, unknown>>;
  run(args: Readonly<Record<string, unknown>>, caller: Caller): Promise<ToolResult>;
}

export const textResult = (text: string): ToolResult => ({ content: [{ type: 'text', text }] });

export const errorResult = (text: string): ToolResult => ({
  content: [{ type: 'text', text }],
  isError: true
});

/** Human text for a failed replay, for the model to relay; never the raw detail. */
export function replayErrorResult(error: ApiError | NetworkError): ToolResult {
  if (error instanceof NetworkError) {
    return errorResult('Couldn’t reach the meal planner. Try again shortly.');
  }
  const { status } = error;
  if (status === 401) {
    return errorResult('The meal planner didn’t accept your sign-in. Try signing in again.');
  }
  if (status === 403) return errorResult('You don’t have access to that in the meal planner.');
  if (status === 404) return errorResult('That wasn’t found in the meal planner.');
  if (status >= 500) {
    return errorResult('The meal planner had a problem answering. Try again shortly.');
  }
  return errorResult(`The meal planner refused the request (status ${status}).`);
}

/** Runs a tool's replay, turning API failures into tool errors. */
async function replaying(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError || error instanceof NetworkError) return replayErrorResult(error);
    throw error;
  }
}

/** `list_holidays`: the holidays the caller is a member of. */
export function listHolidays(replay: Replay): Tool {
  return {
    name: 'list_holidays',
    description:
      'List the holidays you are a member of: each one’s ID, name, start and end dates, and time zone. Use a holiday’s ID with the other tools.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: (_, caller) =>
      replaying(async () => {
        const { holidays } = await replay(caller.token).get('/holidays');
        const rows = holidays
          .map(({ id, name, startDate, endDate, timeZone }) => ({
            id,
            name,
            startDate,
            endDate,
            timeZone
          }))
          .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
        return textResult(JSON.stringify({ holidays: rows }));
      })
  };
}

/** Every tool the server offers, replaying the API through `replay`. */
export function createTools(replay: Replay): readonly Tool[] {
  return [listHolidays(replay)];
}
