output "function_name" {
  description = "Name of the function"
  value       = aws_lambda_function.this.function_name
}

output "api_host" {
  description = "The HTTP API's execute-api host name, for CloudFront's origin"
  value       = trimprefix(aws_apigatewayv2_api.this.api_endpoint, "https://")
}

output "quota_table_name" {
  description = "Name of the daily-quota table"
  value       = aws_dynamodb_table.quota.name
}

output "alarm_topic_arn" {
  description = "The SNS topic the MCP server's alarms notify; it has no subscriber yet"
  value       = aws_sns_topic.alarms.arn
}
