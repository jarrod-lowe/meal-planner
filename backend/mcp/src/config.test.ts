import { describe, expect, it } from 'vitest';
import { readConfig } from './config.js';

const env = {
  API_BASE_URL: 'https://abc123.execute-api.ap-southeast-2.amazonaws.com/api',
  USER_POOL_ISSUER: 'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_pool',
  MCP_RESOURCE: 'https://meal-planner.example/mcp',
  HOURLY_CALL_QUOTA: '500',
  DATA_TABLE_NAME: 'meal-planner-test-data'
};

describe('readConfig', () => {
  it('reads every setting from the environment', () => {
    expect(readConfig(env)).toEqual({
      apiBaseUrl: 'https://abc123.execute-api.ap-southeast-2.amazonaws.com/api',
      issuer: 'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_pool',
      resource: 'https://meal-planner.example/mcp',
      hourlyCallQuota: 500,
      dataTable: 'meal-planner-test-data'
    });
  });

  it('drops a trailing slash from the API base URL', () => {
    expect(readConfig({ ...env, API_BASE_URL: 'https://x.example/api/' }).apiBaseUrl).toBe(
      'https://x.example/api'
    );
  });

  it('defaults the hourly quota to 500', () => {
    expect(readConfig({ ...env, HOURLY_CALL_QUOTA: undefined }).hourlyCallQuota).toBe(500);
  });

  it.each(['API_BASE_URL', 'USER_POOL_ISSUER', 'MCP_RESOURCE', 'DATA_TABLE_NAME'])(
    'fails without %s',
    (name) => {
      expect(() => readConfig({ ...env, [name]: '' })).toThrow(name);
    }
  );

  it.each(['0', '-1', '1.5', 'lots'])('fails on an HOURLY_CALL_QUOTA of %s', (quota) => {
    expect(() => readConfig({ ...env, HOURLY_CALL_QUOTA: quota })).toThrow('HOURLY_CALL_QUOTA');
  });

  it('fails on a resource that is not a URL', () => {
    expect(() => readConfig({ ...env, MCP_RESOURCE: 'meal-planner/mcp' })).toThrow('MCP_RESOURCE');
  });
});
