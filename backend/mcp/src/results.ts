// What a tool answers (docs/design/MCP.md, "Tools"): text for the model, or a
// tool error whose text says what went wrong. API failures become human text,
// never the raw detail.
import { ApiError, NetworkError } from '#lib/api/core.js';

/** A tool's result, as MCP's `tools/call` returns it. */
export interface ToolResult {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  /** A tool error: the text says what went wrong, for the model to relay. */
  readonly isError?: true;
}

export const textResult = (text: string): ToolResult => ({ content: [{ type: 'text', text }] });

/** Compact JSON, the shape every tool answers with. */
export const jsonResult = (value: unknown): ToolResult => textResult(JSON.stringify(value));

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
export async function replaying(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError || error instanceof NetworkError) return replayErrorResult(error);
    throw error;
  }
}

/** A failure the model can act on: its message is the tool error's text. */
export class ToolFailure extends Error {}

/** Runs a tool, turning failures into tool errors with human text. */
export async function guarded(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await replaying(run);
  } catch (error) {
    if (error instanceof ToolFailure) return errorResult(error.message);
    throw error;
  }
}
