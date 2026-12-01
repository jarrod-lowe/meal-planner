// The Lambda's settings, from the environment Terraform sets
// (docs/plans/PHASE_MCP.md, Decisions).
export interface Config {
  /** The REST API's stage URL, with no trailing slash (`API_BASE_URL`). */
  readonly apiBaseUrl: string;
  /** The Cognito user pool's issuer URL (`USER_POOL_ISSUER`). */
  readonly issuer: string;
  /** The MCP endpoint URL: the tokens' audience and the discovery document's `resource`. */
  readonly resource: string;
  /** Signed-in calls allowed per UTC day (`DAILY_CALL_QUOTA`, default 2,000). */
  readonly dailyCallQuota: number;
  /** The `meal-planner-<env>-mcp-quota` counter table's name (`QUOTA_TABLE_NAME`). */
  readonly quotaTable: string;
}

type Env = Readonly<Record<string, string | undefined>>;

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} isn't set`);
  return value;
}

function url(env: Env, name: string): string {
  const value = required(env, name);
  if (!URL.canParse(value)) throw new Error(`${name} isn't a URL: ${value}`);
  return value;
}

export function readConfig(env: Env): Config {
  const quota = env.DAILY_CALL_QUOTA || '2000';
  if (!/^[1-9]\d*$/.test(quota)) {
    throw new Error(`DAILY_CALL_QUOTA must be a positive whole number: ${quota}`);
  }
  return {
    apiBaseUrl: url(env, 'API_BASE_URL').replace(/\/+$/, ''),
    issuer: url(env, 'USER_POOL_ISSUER'),
    resource: url(env, 'MCP_RESOURCE'),
    dailyCallQuota: Number(quota),
    quotaTable: required(env, 'QUOTA_TABLE_NAME')
  };
}
