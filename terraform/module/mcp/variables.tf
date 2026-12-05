variable "name" {
  description = "Function name, also used for its role, log group, API and alarms"
  type        = string
}

variable "api_base_url" {
  description = "The app's REST API stage URL, which the server replays (API_BASE_URL)"
  type        = string
}

variable "user_pool_issuer" {
  description = "The Cognito user pool's issuer URL (USER_POOL_ISSUER)"
  type        = string
}

variable "mcp_resource" {
  description = "The MCP endpoint URL: the access token's audience and the discovery document's resource (MCP_RESOURCE)"
  type        = string
}

variable "hourly_call_quota" {
  description = "Signed-in calls allowed per UTC hour (HOURLY_CALL_QUOTA)"
  type        = number
  default     = 500
}

variable "data_table_name" {
  description = "The app's data table, which holds the hourly-quota counter (DATA_TABLE_NAME)"
  type        = string
}

variable "data_table_arn" {
  description = "The data table's ARN; the role may update only its MCP_QUOTA items"
  type        = string
}
