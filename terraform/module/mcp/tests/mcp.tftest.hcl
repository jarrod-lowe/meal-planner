# Plan-only checks of the MCP server's function, HTTP API, quota table and
# role (MCP.md, "Infrastructure and deployment"). The AWS provider is mocked,
# so no AWS calls are made. The archive provider is real: it writes the
# placeholder zip during plan.

mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = {
      arn = "arn:aws:logs:ap-southeast-2:123456789012:log-group:/aws/lambda/meal-planner-test-mcp"
    }
  }

  mock_resource "aws_dynamodb_table" {
    defaults = {
      arn = "arn:aws:dynamodb:ap-southeast-2:123456789012:table/meal-planner-test-mcp-quota"
    }
  }

  mock_resource "aws_apigatewayv2_api" {
    defaults = {
      api_endpoint  = "https://mcpapi123.execute-api.ap-southeast-2.amazonaws.com"
      execution_arn = "arn:aws:execute-api:ap-southeast-2:123456789012:mcpapi123"
    }
  }

  mock_resource "aws_apigatewayv2_integration" {
    defaults = {
      id = "integ789"
    }
  }

  mock_resource "aws_lambda_function" {
    defaults = {
      invoke_arn = "arn:aws:apigateway:ap-southeast-2:lambda:path/2015-03-31/functions/mcp/invocations"
    }
  }

  mock_resource "aws_sns_topic" {
    defaults = {
      arn = "arn:aws:sns:ap-southeast-2:123456789012:meal-planner-test-mcp-alarms"
    }
  }
}

variables {
  name             = "meal-planner-test-mcp"
  api_base_url     = "https://restapi456.execute-api.ap-southeast-2.amazonaws.com/api"
  user_pool_issuer = "https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_example"
  mcp_resource     = "https://meal-planner-test.wildsea.lowe.kiwi/mcp"
}

run "function_is_node_arm64_512mb_10s" {
  command = plan

  assert {
    condition     = aws_lambda_function.this.function_name == "meal-planner-test-mcp"
    error_message = "The function must be named from var.name"
  }

  assert {
    condition     = aws_lambda_function.this.runtime == "nodejs26.x"
    error_message = "The runtime must be nodejs26.x"
  }

  assert {
    condition     = aws_lambda_function.this.architectures == tolist(["arm64"])
    error_message = "The function must run on arm64"
  }

  assert {
    condition     = aws_lambda_function.this.handler == "index.handler"
    error_message = "The handler must be index.handler (index.mjs in the zip)"
  }

  assert {
    condition     = aws_lambda_function.this.memory_size == 512
    error_message = "The function must have 512 MB"
  }

  assert {
    condition     = aws_lambda_function.this.timeout == 10
    error_message = "The function must time out after 10 s"
  }

  assert {
    # No reservation until the account's concurrency quota is raised from 10
    # (AWS keeps 10 unreserved); restore "== 4" then. See MCP.md.
    condition     = coalesce(aws_lambda_function.this.reserved_concurrent_executions, -1) == -1
    error_message = "The function must not reserve concurrency until the account quota is raised"
  }

  assert {
    condition     = aws_lambda_function.this.logging_config[0].log_format == "JSON"
    error_message = "The function must log in JSON"
  }

  assert {
    condition     = aws_lambda_function.this.logging_config[0].log_group == "/aws/lambda/meal-planner-test-mcp"
    error_message = "The function must log to its own log group"
  }

  assert {
    condition     = output.function_name == "meal-planner-test-mcp"
    error_message = "The module must output the function name"
  }
}

run "function_gets_the_api_issuer_resource_quota_and_table" {
  command = plan

  assert {
    condition = aws_lambda_function.this.environment[0].variables == tomap({
      API_BASE_URL     = "https://restapi456.execute-api.ap-southeast-2.amazonaws.com/api"
      USER_POOL_ISSUER = "https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_example"
      MCP_RESOURCE     = "https://meal-planner-test.wildsea.lowe.kiwi/mcp"
      DAILY_CALL_QUOTA = "2000"
      QUOTA_TABLE_NAME = "meal-planner-test-mcp-quota"
    })
    error_message = "The function must get exactly its five environment variables"
  }
}

run "daily_call_quota_can_be_changed" {
  command = plan

  variables {
    daily_call_quota = 500
  }

  assert {
    condition     = aws_lambda_function.this.environment[0].variables.DAILY_CALL_QUOTA == "500"
    error_message = "daily_call_quota must set DAILY_CALL_QUOTA"
  }
}

run "function_starts_from_a_placeholder_zip" {
  command = plan

  assert {
    condition     = aws_lambda_function.this.filename == data.archive_file.placeholder.output_path
    error_message = "The function must be created from the placeholder zip"
  }

  assert {
    condition     = endswith(data.archive_file.placeholder.output_path, "/build/meal-planner-test-mcp.zip")
    error_message = "The placeholder zip must go in the module's (gitignored) build directory"
  }
}

run "logs_are_kept_14_days" {
  command = plan

  assert {
    condition     = aws_cloudwatch_log_group.this.name == "/aws/lambda/meal-planner-test-mcp"
    error_message = "The log group must be the function's default one"
  }

  assert {
    condition     = aws_cloudwatch_log_group.this.retention_in_days == 14
    error_message = "Logs must be kept for 14 days"
  }
}

run "quota_table_is_on_demand_keyed_by_day" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.quota.name == "meal-planner-test-mcp-quota"
    error_message = "The quota table must be named <name>-quota"
  }

  assert {
    condition     = aws_dynamodb_table.quota.billing_mode == "PAY_PER_REQUEST"
    error_message = "The quota table must be on-demand"
  }

  assert {
    condition     = aws_dynamodb_table.quota.hash_key == "day" && aws_dynamodb_table.quota.range_key == null
    error_message = "The quota table must have one item per day, keyed by `day`"
  }

  assert {
    condition     = [for a in aws_dynamodb_table.quota.attribute : { name = a.name, type = a.type }] == [{ name = "day", type = "S" }]
    error_message = "`day` must be the only attribute, a string"
  }
}

run "role_is_assumable_only_by_lambda" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role.this.assume_role_policy).Statement == [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
    error_message = "Only Lambda may assume the function's role"
  }
}

run "role_may_write_only_to_its_own_log_group" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role_policy.logs.policy).Statement == [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "arn:aws:logs:ap-southeast-2:123456789012:log-group:/aws/lambda/meal-planner-test-mcp:*"
    }]
    error_message = "The logging policy must allow writing only to the function's log group"
  }
}

run "role_may_only_update_items_in_the_quota_table" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role_policy.quota.policy).Statement == [{
      Sid      = "Quota"
      Effect   = "Allow"
      Action   = ["dynamodb:UpdateItem"]
      Resource = "arn:aws:dynamodb:ap-southeast-2:123456789012:table/meal-planner-test-mcp-quota"
    }]
    error_message = "The function may only call dynamodb:UpdateItem, on the quota table only"
  }
}

run "http_api_sends_everything_to_the_function" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_api.this.protocol_type == "HTTP"
    error_message = "The API must be an HTTP API"
  }

  assert {
    condition     = aws_apigatewayv2_integration.lambda.integration_type == "AWS_PROXY"
    error_message = "The integration must be a Lambda proxy"
  }

  assert {
    condition     = aws_apigatewayv2_integration.lambda.integration_uri == aws_lambda_function.this.invoke_arn
    error_message = "The integration must invoke the function"
  }

  assert {
    condition     = aws_apigatewayv2_integration.lambda.payload_format_version == "2.0"
    error_message = "The integration must use payload format 2.0"
  }

  assert {
    condition     = aws_apigatewayv2_route.default.route_key == "$default"
    error_message = "The API must have only a $default route"
  }

  assert {
    condition     = aws_apigatewayv2_route.default.target == "integrations/integ789"
    error_message = "The $default route must target the Lambda integration"
  }

  assert {
    condition     = aws_apigatewayv2_stage.default.name == "$default" && aws_apigatewayv2_stage.default.auto_deploy
    error_message = "The API must have an auto-deployed $default stage, so /mcp reaches the function as /mcp"
  }

  assert {
    condition     = output.api_host == "mcpapi123.execute-api.ap-southeast-2.amazonaws.com"
    error_message = "The module must output the API's host, for CloudFront's origin"
  }
}

run "only_this_api_may_invoke_the_function" {
  command = plan

  assert {
    condition     = aws_lambda_permission.api.principal == "apigateway.amazonaws.com"
    error_message = "The permission must be for API Gateway"
  }

  assert {
    condition     = aws_lambda_permission.api.action == "lambda:InvokeFunction"
    error_message = "The permission must allow only invoking"
  }

  assert {
    condition     = aws_lambda_permission.api.source_arn == "arn:aws:execute-api:ap-southeast-2:123456789012:mcpapi123/*"
    error_message = "The permission must be scoped to this API"
  }
}

# Alarms (MCP.md, "Cost and abuse controls"): they watch; the quota stops.
run "alarms_notify_one_topic" {
  command = plan

  assert {
    condition     = aws_sns_topic.alarms.name == "meal-planner-test-mcp-alarms"
    error_message = "The alarms topic must be named from var.name"
  }

  assert {
    condition = alltrue([
      for alarm in [aws_cloudwatch_metric_alarm.invocations, aws_cloudwatch_metric_alarm.throttles] :
      alarm.alarm_actions == toset([aws_sns_topic.alarms.arn])
    ])
    error_message = "Every alarm must notify the alarms topic"
  }
}

run "alarm_on_a_day_of_invocations_above_the_quota" {
  command = plan

  variables {
    daily_call_quota = 1500
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.invocations.namespace == "AWS/Lambda" && aws_cloudwatch_metric_alarm.invocations.metric_name == "Invocations"
    error_message = "The invocation alarm must watch the function's Invocations"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.invocations.dimensions == tomap({ FunctionName = "meal-planner-test-mcp" })
    error_message = "The invocation alarm must watch this function"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.invocations.statistic == "Sum" && aws_cloudwatch_metric_alarm.invocations.period == 86400 && aws_cloudwatch_metric_alarm.invocations.evaluation_periods == 1
    error_message = "The invocation alarm must sum a day"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.invocations.comparison_operator == "GreaterThanThreshold" && aws_cloudwatch_metric_alarm.invocations.threshold == 1500
    error_message = "The invocation alarm must fire above the daily call quota"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.invocations.treat_missing_data == "notBreaching"
    error_message = "A quiet day must not alarm"
  }
}

run "alarm_on_any_throttle" {
  command = plan

  assert {
    condition     = aws_cloudwatch_metric_alarm.throttles.namespace == "AWS/Lambda" && aws_cloudwatch_metric_alarm.throttles.metric_name == "Throttles"
    error_message = "The throttle alarm must watch the function's Throttles"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.throttles.dimensions == tomap({ FunctionName = "meal-planner-test-mcp" })
    error_message = "The throttle alarm must watch this function"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.throttles.statistic == "Sum" && aws_cloudwatch_metric_alarm.throttles.comparison_operator == "GreaterThanThreshold" && aws_cloudwatch_metric_alarm.throttles.threshold == 0
    error_message = "The throttle alarm must fire on any throttle"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.throttles.treat_missing_data == "notBreaching"
    error_message = "No throttles must not alarm"
  }
}
