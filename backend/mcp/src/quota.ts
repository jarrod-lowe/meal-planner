// The daily call quota (docs/design/MCP.md, "Cost and abuse controls"): one
// conditional increment per authenticated request against the UTC day's
// `mcpQuota` item (`MCP_QUOTA` / `DAY#<date>`) in the app's data table. Past
// the limit the condition fails and the handler answers 429. Each item
// carries `expiresAt`, so DynamoDB's TTL deletes it two days after its day ends.
import { ConditionalCheckFailedException, UpdateItemCommand } from '@aws-sdk/client-dynamodb';

export interface Quota {
  /** Takes one call from today's quota: `false` when it's spent. */
  readonly take: () => Promise<boolean>;
}

/** The one DynamoDB call the quota makes; the SDK client, or a fake. */
export interface QuotaClient {
  send(command: UpdateItemCommand): Promise<unknown>;
}

export interface QuotaOptions {
  readonly client: QuotaClient;
  /** The app's data table. */
  readonly table: string;
  readonly limit: number;
  readonly now: () => Date;
}

const dayMs = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` in UTC: the counter's sort key. */
const utcDate = (at: Date): string => at.toISOString().slice(0, 10);

/** Epoch seconds two days after the UTC day of `at` ends: the item's TTL. */
const expiresAt = (at: Date): number =>
  (Math.floor(at.getTime() / dayMs) * dayMs + 3 * dayMs) / 1000;

export function createQuota({ client, table, limit, now }: QuotaOptions): Quota {
  return {
    async take() {
      const at = now();
      try {
        await client.send(
          new UpdateItemCommand({
            TableName: table,
            Key: { PK: { S: 'MCP_QUOTA' }, SK: { S: `DAY#${utcDate(at)}` } },
            UpdateExpression:
              'ADD calls :one SET expiresAt = if_not_exists(expiresAt, :expiresAt), #type = if_not_exists(#type, :type)',
            ConditionExpression: 'attribute_not_exists(calls) OR calls < :limit',
            ExpressionAttributeNames: { '#type': 'type' },
            ExpressionAttributeValues: {
              ':one': { N: '1' },
              ':limit': { N: String(limit) },
              ':expiresAt': { N: String(expiresAt(at)) },
              ':type': { S: 'mcpQuota' }
            }
          })
        );
        return true;
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) return false;
        throw error;
      }
    }
  };
}

/** Whole seconds until the quota resets at the next UTC midnight (Retry-After). */
export function secondsUntilUtcMidnight(at: Date): number {
  const ms = at.getTime();
  const midnight = Math.floor(ms / dayMs) * dayMs + dayMs;
  return Math.ceil((midnight - ms) / 1000);
}
