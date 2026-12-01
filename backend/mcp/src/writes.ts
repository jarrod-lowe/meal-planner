// The write tools' plumbing (docs/design/MCP.md, "Tools"): client-made
// UUIDv7 IDs as the app's sheets make them, the create step that makes every
// create safe to retry, argument checks, and error text that keeps a 409's
// detail. Each write is one API operation; the Lambdas still validate.
import { v7 as uuidv7 } from 'uuid';
import { ApiError, isRetryable, NetworkError } from '#lib/api/core.js';
import {
  errorResult,
  jsonResult,
  replayErrorResult,
  ToolFailure,
  type ToolResult
} from './results.js';

type Args = Readonly<Record<string, unknown>>;

/** The API's `Uuid` pattern: lower-case hex. */
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A create: not read-only, and it changes nothing already there. */
export const creating = { readOnlyHint: false, destructiveHint: false } as const;

/** The optional `id` argument every create takes. */
export const idProperty = {
  type: 'string',
  description:
    'Optional. Leave it out to create a new record; to retry a call that may not have finished, pass the ID it returned, or one you generated, and nothing is written twice.'
} as const;

/** A new record's ID: a UUIDv7, as the app's sheets generate them. */
export const newId = (): string => uuidv7();

/** The argument as a UUID, or a failure naming it. */
export function uuidArg(args: Args, name: string, what: string): string {
  const value = args[name];
  if (typeof value !== 'string' || !uuidPattern.test(value)) {
    throw new ToolFailure(`${name} must be a UUID: ${what}.`);
  }
  return value;
}

/** The optional `id` to create with, as is; a new UUIDv7 when there's none. */
export function idArg(args: Args): string {
  if (args.id === undefined) return newId();
  return uuidArg(args, 'id', 'leave it out to create a new record, or pass the ID a call returned');
}

/** The argument as a finite number over 0, or a failure naming it. */
export function quantityArg(args: Args, name: string): number {
  const value = args[name];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ToolFailure(`${name} must be a number over 0.`);
  }
  return value;
}

/** The argument as a trimmed name of 1 to `max` characters, or a failure naming it. */
export function nameArg(args: Args, name: string, max = 100): string {
  const value = args[name];
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed === '' || trimmed.length > max) {
    throw new ToolFailure(`${name} must be a name of 1 to ${max} characters.`);
  }
  return trimmed;
}

/** The optional argument as text of at most `max` characters. */
export function textArg(args: Args, name: string, max: number): string | undefined {
  const value = args[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > max) {
    throw new ToolFailure(`${name} must be text of at most ${max} characters.`);
  }
  return value;
}

/** A stock change's optional note. */
export const noteArg = (args: Args): string | undefined => textArg(args, 'note', 10000);

/** What a create did: `created` is false when an earlier call with the ID already saved it. */
export interface Created {
  readonly id: string;
  readonly created: boolean;
}

/**
 * Runs a create of the record `id` (sent with version 0, the create
 * sentinel). The API's `409 already-exists` means an earlier call with this
 * ID saved it, so it's success: a retry passing the same ID never writes twice.
 */
export async function createOnce(id: string, write: () => Promise<unknown>): Promise<Created> {
  try {
    await write();
    return { id, created: true };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'already-exists') return { id, created: false };
    if (isRetryable(error)) {
      throw new ToolFailure(
        `The meal planner had a problem or didn’t answer, so this may not have been saved. Retry with id ${id}, so it can’t be saved twice.`
      );
    }
    throw error;
  }
}

/** A create's answer: the ID either way, and a note when it was already saved. */
export function createdResult({ id, created }: Created, extra: object = {}): ToolResult {
  return jsonResult(
    created
      ? { id, created, ...extra }
      : {
          id,
          created,
          ...extra,
          note: 'This ID was already saved by an earlier call, so nothing was written twice.'
        }
  );
}

/** Human text for a failed write: a 409 keeps its detail, and a 400 its reason. */
export function writeErrorResult(error: ApiError | NetworkError): ToolResult {
  if (error instanceof ApiError && error.status === 409) {
    if (error.code === 'version-conflict') {
      return errorResult(
        'Someone else changed this since you read it, so nothing was saved. Re-read it and retry.'
      );
    }
    return errorResult(
      `The change conflicts with what the meal planner has stored, so nothing was saved: ${error.message}`
    );
  }
  if (error instanceof ApiError && error.status === 400) {
    return errorResult(`The meal planner rejected the change: ${error.message}`);
  }
  return replayErrorResult(error);
}

/** Runs a write tool, turning argument and API failures into tool errors. */
export async function writing(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError || error instanceof NetworkError) return writeErrorResult(error);
    if (error instanceof ToolFailure) return errorResult(error.message);
    throw error;
  }
}
