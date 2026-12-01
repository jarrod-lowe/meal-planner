import { ConditionalCheckFailedException, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { describe, expect, it, vi } from 'vitest';
import { createQuota, secondsUntilUtcMidnight } from './quota.js';

function fakeClient(send: (command: UpdateItemCommand) => Promise<unknown>) {
  return { send: vi.fn(send) };
}

describe('createQuota', () => {
  it('increments the UTC day’s counter, conditional on it being under the limit', async () => {
    const client = fakeClient(() => Promise.resolve({}));
    // 23:30 on the 1st in New Zealand is still the 1st in UTC (11:30).
    const quota = createQuota({
      client,
      table: 'mcp-quota-test',
      limit: 2000,
      now: () => new Date('2026-12-01T11:30:00Z')
    });

    await expect(quota.take()).resolves.toBe(true);

    expect(client.send).toHaveBeenCalledTimes(1);
    const command = client.send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(UpdateItemCommand);
    expect(command?.input).toEqual({
      TableName: 'mcp-quota-test',
      Key: { day: { S: '2026-12-01' } },
      UpdateExpression: 'ADD calls :one',
      ConditionExpression: 'attribute_not_exists(calls) OR calls < :limit',
      ExpressionAttributeValues: { ':one': { N: '1' }, ':limit': { N: '2000' } }
    });
  });

  it('keys by the UTC date, not the local one', async () => {
    const client = fakeClient(() => Promise.resolve({}));
    const quota = createQuota({
      client,
      table: 't',
      limit: 1,
      now: () => new Date('2026-12-01T23:59:59.999Z')
    });
    await quota.take();
    expect(client.send.mock.calls[0]?.[0].input.Key).toEqual({ day: { S: '2026-12-01' } });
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

describe('secondsUntilUtcMidnight', () => {
  it('counts to the next UTC midnight, rounding up', () => {
    expect(secondsUntilUtcMidnight(new Date('2026-12-01T23:59:00Z'))).toBe(60);
    expect(secondsUntilUtcMidnight(new Date('2026-12-01T23:59:59.5Z'))).toBe(1);
    expect(secondsUntilUtcMidnight(new Date('2026-12-01T00:00:00Z'))).toBe(86400);
  });
});
