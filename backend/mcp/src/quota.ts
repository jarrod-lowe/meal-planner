// The daily call quota (docs/design/MCP.md, "Cost and abuse controls"): one
// conditional increment per authenticated request against the UTC day's item
// in the `meal-planner-<env>-mcp-quota` table. Past the limit the condition fails and the
// handler answers 429.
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
  readonly table: string;
  readonly limit: number;
  readonly now: () => Date;
}

/** `YYYY-MM-DD` in UTC: the counter's key. */
const utcDate = (at: Date): string => at.toISOString().slice(0, 10);

export function createQuota({ client, table, limit, now }: QuotaOptions): Quota {
  return {
    async take() {
      try {
        await client.send(
          new UpdateItemCommand({
            TableName: table,
            Key: { day: { S: utcDate(now()) } },
            UpdateExpression: 'ADD calls :one',
            ConditionExpression: 'attribute_not_exists(calls) OR calls < :limit',
            ExpressionAttributeValues: { ':one': { N: '1' }, ':limit': { N: String(limit) } }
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

const dayMs = 24 * 60 * 60 * 1000;

/** Whole seconds until the quota resets at the next UTC midnight (Retry-After). */
export function secondsUntilUtcMidnight(at: Date): number {
  const ms = at.getTime();
  const midnight = Math.floor(ms / dayMs) * dayMs + dayMs;
  return Math.ceil((midnight - ms) / 1000);
}
