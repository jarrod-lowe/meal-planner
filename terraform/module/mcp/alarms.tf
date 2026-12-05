# Alarms (MCP.md, "Cost and abuse controls"): they watch; the hourly quota
# stops.

# No subscriber yet, by choice: for now the alarms show only in the
# CloudWatch console, and notifications come later. Unencrypted, as accepted:
# CloudWatch can't publish to a topic under the AWS-managed SNS key, and
# alarm notifications carry no secrets, only the alarm's state.
#trivy:ignore:AVD-AWS-0095
resource "aws_sns_topic" "alarms" {
  name = "${var.name}-alarms"
}

# Signed-in calls stop at the hourly quota, so an hour above it means traffic
# the quota doesn't count: unauthenticated requests, or a quota fault.
resource "aws_cloudwatch_metric_alarm" "invocations" {
  alarm_name          = "${var.name}-hourly-invocations"
  alarm_description   = "The MCP server was invoked more times in an hour than its hourly call quota"
  namespace           = "AWS/Lambda"
  metric_name         = "Invocations"
  dimensions          = { FunctionName = aws_lambda_function.this.function_name }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.hourly_call_quota
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

# The reserved-concurrency saturation alarm.
resource "aws_cloudwatch_metric_alarm" "throttles" {
  alarm_name          = "${var.name}-throttles"
  alarm_description   = "The MCP server was throttled: its concurrency is saturated"
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = aws_lambda_function.this.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}
