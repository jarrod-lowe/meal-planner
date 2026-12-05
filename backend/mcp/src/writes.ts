// The write tools' plumbing (docs/design/MCP.md, "Tools"): client-made
// UUIDv7 IDs as the app's sheets make them, the create step that makes every
// create safe to retry, argument checks, and error text that keeps a 409's
// detail. Each write is one API operation; the Lambdas still validate.
import { createHash } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { ApiError, isRetryable, NetworkError } from '#lib/api/core.js';
import { EPSILON } from '#lib/engine/index.js';
import { noSuchHoliday } from './reads.js';
import {
  errorResult,
  jsonResult,
  replayErrorResult,
  ToolFailure,
  type ToolResult
} from './results.js';

type Args = Readonly<Record<string, unknown>>;

/** The API's `Uuid` pattern: lower-case hex. */
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

/**
 * A child record's ID, the same every time for the same parent ID and parts,
 * so overlapping retries of one create make the same children: a UUIDv7 with
 * the parent's 48 timestamp bits, and the rest from a SHA-256 of the parent
 * and parts, version 7 and variant 10.
 */
export function derivedId(parent: string, ...parts: readonly string[]): string {
  const hash = createHash('sha256')
    .update(JSON.stringify([parent, ...parts]))
    .digest('hex');
  const variant = ((parseInt(hash.charAt(15), 16) & 0x3) | 0x8).toString(16);
  const time = parent.replaceAll('-', '').slice(0, 12);
  return [
    time.slice(0, 8),
    time.slice(8, 12),
    `7${hash.slice(12, 15)}`,
    `${variant}${hash.slice(16, 19)}`,
    hash.slice(19, 31)
  ].join('-');
}

/** The argument as a UUID, or a failure naming it. */
export function uuidArg(args: Args, name: string, what: string): string {
  const value = args[name];
  if (typeof value !== 'string' || !uuidPattern.test(value)) {
    throw new ToolFailure(`${name} must be a UUID: ${what}.`);
  }
  return value;
}

/** An ingredient ID the catalogue doesn't have. */
export const noSuchIngredient = (ingredientId: string) =>
  `No ingredient has the ID ${ingredientId}; search_catalogue finds ingredients.`;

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

/** The optional `hidden` argument of a catalogue item's update. */
export function hiddenArg(args: Args): boolean | undefined {
  const { hidden } = args;
  if (hidden !== undefined && typeof hidden !== 'boolean') {
    throw new ToolFailure('hidden must be true or false.');
  }
  return hidden;
}

/** The `hidden` input of a catalogue item's update; `what` is "recipe" or "ingredient". */
export const hiddenProperty = (what: string) =>
  ({
    type: 'boolean',
    description: `true hides the ${what}: it leaves the pickers and search, and stays wherever it’s already used. false shows it again.`
  }) as const;

/** A stock change's optional note. */
export const noteArg = (args: Args): string | undefined => textArg(args, 'note', 10000);

/** What a create did: `created` is false when an earlier call with the ID already saved it. */
export interface Created {
  readonly id: string;
  readonly created: boolean;
}

/** Numbers equal within the engine's EPSILON, as stored quantities compare. */
export const near = (a: number, b: number): boolean => Math.abs(a - b) <= EPSILON;

/**
 * Runs a create of the record `id` (sent with version 0, the create
 * sentinel). The API's `409 already-exists` means the ID is taken: by an
 * earlier call with this ID, if what's stored matches what was sent
 * (`matches`), which is success, so a retry never writes twice; otherwise by
 * a different record, which is a failure naming the ID (DESIGN §5.3). Other
 * failures, an unanswered write included, propagate as they are.
 */
export async function createOrMatch(
  id: string,
  write: () => Promise<unknown>,
  matches: () => Promise<boolean>
): Promise<Created> {
  try {
    await write();
    return { id, created: true };
  } catch (error) {
    if (!(error instanceof ApiError && error.code === 'already-exists')) throw error;
  }
  if (!(await matches())) {
    throw new ToolFailure(
      `The ID ${id} already holds a different record, so nothing was saved. Leave id out to create a new one.`
    );
  }
  return { id, created: false };
}

/**
 * `createOrMatch`, for a tool's own create: when the outcome is unknown (the
 * API had a problem or didn't answer, on the write or the comparison's read),
 * the failure names the ID to retry with, and any values in `alsoRetryWith`
 * (such as a defaulted time) that a retry would otherwise resolve afresh.
 */
export const createOnce = (
  id: string,
  write: () => Promise<unknown>,
  matches: () => Promise<boolean>,
  alsoRetryWith: Readonly<Record<string, string>> = {}
): Promise<Created> => retryingAs(id, () => createOrMatch(id, write, matches), alsoRetryWith);

/**
 * Runs `write`, which creates the record `id`: when the outcome is unknown
 * (the API had a problem or didn't answer), the failure names the ID to retry
 * with, and any values in `alsoRetryWith`. For a create that isn't a create
 * of its own record, such as a mealtime added to its meal under the meal's
 * version, so a retry finds it by ID.
 */
export async function retryingAs<T>(
  id: string,
  write: () => Promise<T>,
  alsoRetryWith: Readonly<Record<string, string>> = {}
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isRetryable(error)) {
      const values = [`id ${id}`, ...Object.entries(alsoRetryWith).map(([k, v]) => `${k} ${v}`)];
      throw new ToolFailure(
        `The meal planner had a problem or didn’t answer, so this may not have been saved. Retry with ${values.join(' and ')}, so it can’t be saved twice.`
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

/**
 * Runs `run` against the holiday `holidayId`, saying a holiday the API won't
 * show (missing, or not a member) is no such holiday. A 400 passes
 * through: it's a write's validation failure, as the tools check the ID is
 * a UUID first.
 */
export async function onHoliday<T>(holidayId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) {
      throw new ToolFailure(noSuchHoliday(holidayId));
    }
    throw error;
  }
}

/**
 * Runs an update's versioned write of a `record` (such as "meal"), saying a
 * version conflict saved nothing and that calling `tool` again applies the
 * changes to the latest version. The tools never retry it themselves.
 */
export async function updating<T>(
  record: string,
  tool: string,
  write: () => Promise<T>
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'version-conflict') {
      throw new ToolFailure(
        `Someone else changed this ${record} while it was being updated, so nothing was saved: re-read it and retry. Calling ${tool} again applies your changes to the latest version.`
      );
    }
    throw error;
  }
}
