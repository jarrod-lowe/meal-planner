// The hourly call quota (docs/design/MCP.md, "Cost and abuse controls"): one
// conditional increment per authenticated request against the UTC hour's
// `mcpQuota` item (`MCP_QUOTA` / `HOUR#<YYYY-MM-DDTHH>`) in the app's data
// table. Past the limit the condition fails and the handler answers 429. Each
// item carries `expiresAt`, so DynamoDB's TTL deletes it two days after its
// hour ends.
import { ConditionalCheckFailedException, UpdateItemCommand } from '@aws-sdk/client-dynamodb';

export interface Quota {
  /** Takes one call from this hour's quota: `false` when it's spent. */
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

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

/** The end of the UTC hour `at` falls in, in epoch milliseconds. */
const endOfUtcHour = (at: Date): number => Math.floor(at.getTime() / hourMs) * hourMs + hourMs;

/** `YYYY-MM-DDTHH` in UTC: the counter's sort key. */
const utcHour = (at: Date): string => at.toISOString().slice(0, 13);

export function createQuota({ client, table, limit, now }: QuotaOptions): Quota {
  return {
    async take() {
      const at = now();
      // Two days after the hour ends: the item's TTL, in epoch seconds.
      const expiresAt = (endOfUtcHour(at) + 2 * dayMs) / 1000;
      try {
        await client.send(
          new UpdateItemCommand({
            TableName: table,
            Key: { PK: { S: 'MCP_QUOTA' }, SK: { S: `HOUR#${utcHour(at)}` } },
            UpdateExpression:
              'ADD calls :one SET expiresAt = if_not_exists(expiresAt, :expiresAt), #type = if_not_exists(#type, :type)',
            ConditionExpression: 'attribute_not_exists(calls) OR calls < :limit',
            ExpressionAttributeNames: { '#type': 'type' },
            ExpressionAttributeValues: {
              ':one': { N: '1' },
              ':limit': { N: String(limit) },
              ':expiresAt': { N: String(expiresAt) },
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

/** Whole seconds until the quota resets at the top of the next UTC hour (Retry-After). */
export function secondsUntilNextUtcHour(at: Date): number {
  return Math.ceil((endOfUtcHour(at) - at.getTime()) / 1000);
}
