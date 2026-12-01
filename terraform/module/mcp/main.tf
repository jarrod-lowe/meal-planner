# The MCP server (MCP.md): a Node Lambda behind an HTTP API, with its own role,
# log group and daily-quota table. Instantiated from the meal-planner module,
# which serves the API through CloudFront at /mcp and /.well-known/.
#
# An HTTP API rather than a function URL: in this account function URLs 403
# every unsigned request, even with AuthType NONE.
#
# Terraform creates the function from a placeholder zip and then ignores code
# changes. Make builds the real bundle and deploys it with
# `aws lambda update-function-code` (`make deploy-lambdas`), as for the Go
# Lambdas.

terraform {
  required_version = ">= 1.17"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.74"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.8"
    }
  }
}

locals {
  log_group_name = "/aws/lambda/${var.name}"
}

# Written during plan into the module's build/ directory, which is gitignored.
# Only its existence matters: the real code replaces it.
data "archive_file" "placeholder" {
  type        = "zip"
  output_path = "${path.module}/build/${var.name}.zip"

  source {
    filename = "index.mjs"
    content  = "export const handler = async () => {\n  throw new Error('Placeholder: run make deploy-lambdas');\n};\n"
  }
}

# The daily call quota's counter: one item per UTC day, incremented
# conditionally by each signed-in call (MCP.md, "Cost and abuse controls").
# Encrypted with the AWS-owned key, like the data table, and without
# point-in-time recovery: losing a day's count costs nothing.
resource "aws_dynamodb_table" "quota" {
  name         = "${var.name}-quota"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "day"

  attribute {
    name = "day"
    type = "S"
  }
}

resource "aws_iam_role" "this" {
  name = var.name

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_cloudwatch_log_group" "this" {
  name              = local.log_group_name
  retention_in_days = 14
}

# The log group already exists, so the function needs no logs:CreateLogGroup.
# Streams are named by Lambda, so the resource has to cover all of them.
resource "aws_iam_role_policy" "logs" {
  name = "logs"
  role = aws_iam_role.this.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.this.arn}:*"
    }]
  })
}

# The conditional increment is one UpdateItem; a condition on an update needs
# no ConditionCheckItem.
resource "aws_iam_role_policy" "quota" {
  name = "quota"
  role = aws_iam_role.this.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "Quota"
      Effect   = "Allow"
      Action   = ["dynamodb:UpdateItem"]
      Resource = aws_dynamodb_table.quota.arn
    }]
  })
}

resource "aws_lambda_function" "this" {
  function_name = var.name
  role          = aws_iam_role.this.arn
  runtime       = "nodejs26.x"
  architectures = ["arm64"]
  handler       = "index.handler"
  memory_size   = 512
  timeout       = 10

  # Caps simultaneous calls; the daily quota caps volume. Commented out
  # until the account's Lambda concurrency quota is raised from 10: AWS
  # keeps 10 unreserved, so any reservation fails. Restore it (and its
  # test) then. See MCP.md.
  # reserved_concurrent_executions = 4

  filename         = data.archive_file.placeholder.output_path
  source_code_hash = data.archive_file.placeholder.output_base64sha256

  environment {
    variables = {
      API_BASE_URL     = var.api_base_url
      USER_POOL_ISSUER = var.user_pool_issuer
      MCP_RESOURCE     = var.mcp_resource
      DAILY_CALL_QUOTA = tostring(var.daily_call_quota)
      QUOTA_TABLE_NAME = aws_dynamodb_table.quota.name
    }
  }

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.this.name
  }

  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }

  # The log group (with its retention) and the role's permissions exist before
  # the function can first run.
  depends_on = [
    aws_cloudwatch_log_group.this,
    aws_iam_role_policy.logs,
    aws_iam_role_policy.quota,
  ]
}

# Every request goes to the function, which does its own routing. The
# $default stage has no path prefix, so /mcp reaches it as /mcp.
resource "aws_apigatewayv2_api" "this" {
  name          = var.name
  description   = "MCP server (${var.name})"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "lambda" {
  api_id                 = aws_apigatewayv2_api.this.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.this.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "default" {
  api_id    = aws_apigatewayv2_api.this.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.lambda.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.this.id
  name        = "$default"
  auto_deploy = true
}

resource "aws_lambda_permission" "api" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.this.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.this.execution_arn}/*"
}
