// The MCP Lambda's entry point (handler `index.handler`): wires the handler to
// its settings, DynamoDB and the tools, once per cold start.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { AuthError } from './auth.js';
import { readConfig } from './config.js';
import { createHandler } from './handler.js';
import { createQuota } from './quota.js';

const config = readConfig(process.env);

export const handler = createHandler({
  resource: config.resource,
  issuer: config.issuer,
  // Token validation lands with the authenticator; until then, nothing passes.
  authenticate: () => Promise.reject(new AuthError()),
  quota: createQuota({
    client: new DynamoDBClient({}),
    table: config.quotaTable,
    limit: config.dailyCallQuota,
    now: () => new Date()
  }),
  tools: []
});
