import { ConditionalCheckFailedException, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { describe, expect, it, vi } from 'vitest';
import { createQuota, secondsUntilNextUtcHour } from './quota.js';

function fakeClient(send: (command: UpdateItemCommand) => Promise<unknown>) {
  return { send: vi.fn(send) };
}

describe('createQuota', () => {
  it('increments the UTC hour’s counter item in the data table, conditional on it being under the limit', async () => {
    const client = fakeClient(() => Promise.resolve({}));
    // 23:30 on the 1st in New Zealand is still the 1st in UTC (11:30).
    const quota = createQuota({
      client,
      table: 'meal-planner-test-data',
      limit: 500,
      now: () => new Date('2026-12-01T11:30:00Z')
    });

    await expect(quota.take()).resolves.toBe(true);

    expect(client.send).toHaveBeenCalledTimes(1);
    const command = client.send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(UpdateItemCommand);
    expect(command?.input).toEqual({
      TableName: 'meal-planner-test-data',
      Key: { PK: { S: 'MCP_QUOTA' }, SK: { S: 'HOUR#2026-12-01T11' } },
      UpdateExpression:
        'ADD calls :one SET expiresAt = if_not_exists(expiresAt, :expiresAt), #type = if_not_exists(#type, :type)',
      ConditionExpression: 'attribute_not_exists(calls) OR calls < :limit',
      ExpressionAttributeNames: { '#type': 'type' },
      ExpressionAttributeValues: {
        ':one': { N: '1' },
        ':limit': { N: '500' },
        // 2026-12-03T12:00:00Z: two days after the 11:00 hour ends.
        ':expiresAt': { N: '1796299200' },
        ':type': { S: 'mcpQuota' }
      }
    });
  });

  it('keys and expires by the UTC hour, not the local one', async () => {
    const client = fakeClient(() => Promise.resolve({}));
    const quota = createQuota({
      client,
      table: 't',
      limit: 1,
      now: () => new Date('2026-12-31T23:59:59.999Z')
    });
    await quota.take();
    const input = client.send.mock.calls[0]?.[0].input;
    expect(input?.Key).toEqual({ PK: { S: 'MCP_QUOTA' }, SK: { S: 'HOUR#2026-12-31T23' } });
    // 2027-01-03T00:00:00Z: two days after the 23:00 hour ends.
    expect(input?.ExpressionAttributeValues?.[':expiresAt']).toEqual({ N: '1798934400' });
  });

  it('reports the quota spent when the condition fails', async () => {
    const client = fakeClient(() =>
      Promise.reject(new ConditionalCheckFailedException({ message: 'nope', $metadata: {} }))
    );
    const quota = createQuota({ client, table: 't', limit: 1, now: () => new Date() });
    await expect(quota.take()).resolves.toBe(false);
  });

  it('passes other errors on', async () => {
    const client = fakeClient(() => Promise.reject(new Error('throttled')));
    const quota = createQuota({ client, table: 't', limit: 1, now: () => new Date() });
    await expect(quota.take()).rejects.toThrow('throttled');
  });
});

describe('secondsUntilNextUtcHour', () => {
  it('counts to the top of the next UTC hour, rounding up', () => {
    expect(secondsUntilNextUtcHour(new Date('2026-12-01T13:59:00Z'))).toBe(60);
    expect(secondsUntilNextUtcHour(new Date('2026-12-01T23:59:59.5Z'))).toBe(1);
    expect(secondsUntilNextUtcHour(new Date('2026-12-01T13:00:00Z'))).toBe(3600);
  });
});
