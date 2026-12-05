// The MCP Lambda's entry point (handler `index.handler`): wires the handler to
// its settings, DynamoDB and the tools, once per cold start.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { createReplay } from './api.js';
import { createAuthenticator } from './auth.js';
import { readConfig } from './config.js';
import { createHandler } from './handler.js';
import { createQuota } from './quota.js';
import { createTools } from './tools.js';

const config = readConfig(process.env);

export const handler = createHandler({
  resource: config.resource,
  issuer: config.issuer,
  authenticate: createAuthenticator({ issuer: config.issuer, audience: config.resource }),
  quota: createQuota({
    client: new DynamoDBClient({}),
    table: config.dataTable,
    limit: config.hourlyCallQuota,
    now: () => new Date()
  }),
  tools: createTools(createReplay({ baseUrl: config.apiBaseUrl }))
});
