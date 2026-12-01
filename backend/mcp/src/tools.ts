// The tool registry (docs/design/MCP.md, "Tools"). Each tool validates its
// arguments, replays the REST API with the caller's token, and renders
// compact text.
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
