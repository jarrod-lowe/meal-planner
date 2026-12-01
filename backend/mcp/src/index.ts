// The MCP Lambda's entry point (handler `index.handler`): wires the handler to
// its settings, DynamoDB and the tools, once per cold start.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { createAuthenticator } from './auth.js';
import { readConfig } from './config.js';
import { createHandler } from './handler.js';
import { createQuota } from './quota.js';
import { createReplay } from './replay.js';
import { createTools } from './tools.js';

const config = readConfig(process.env);

export const handler = createHandler({
  resource: config.resource,
  issuer: config.issuer,
  authenticate: createAuthenticator({ issuer: config.issuer, audience: config.resource }),
  quota: createQuota({
    client: new DynamoDBClient({}),
    table: config.quotaTable,
    limit: config.dailyCallQuota,
    now: () => new Date()
  }),
  tools: createTools(createReplay({ baseUrl: config.apiBaseUrl }))
});
