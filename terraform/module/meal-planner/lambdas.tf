# The Go Lambdas (DESIGN §6), each from the reusable lambda module with its
# own role, log group and least-privilege policy. Terraform creates them from
# a placeholder; `make deploy-lambdas` deploys the real code.

locals {
  lambda_environment = {
    holidays  = { TABLE_NAME = aws_dynamodb_table.data.name }
    users     = { USER_POOL_ID = aws_cognito_user_pool.users.id }
    catalogue = { TABLE_NAME = aws_dynamodb_table.data.name }
    authorizer = {
      USER_POOL_ISSUER = local.user_pool_issuer
      WEB_CLIENT_ID    = aws_cognito_user_pool_client.web.id
      MCP_CLIENT_ID    = aws_cognito_user_pool_client.mcp.id
      MCP_RESOURCE     = local.mcp_resource
    }
  }
}

module "holidays" {
  source = "../lambda"

  name                  = "${local.resource_prefix}-holidays"
  environment_variables = local.lambda_environment.holidays
  api_execution_arn     = aws_api_gateway_rest_api.api.execution_arn

  # TransactWriteItems isn't an IAM action: DynamoDB authorises each item in a
  # transaction as its own PutItem or DeleteItem. No transaction uses a
  # ConditionCheck, so ConditionCheckItem isn't granted.
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "Table"
        Effect = "Allow"
        Action = [
          "dynamodb:BatchGetItem",
          "dynamodb:BatchWriteItem",
          "dynamodb:DeleteItem",
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:Query",
        ]
        Resource = aws_dynamodb_table.data.arn
      },
      {
        Sid      = "Gsi1"
        Effect   = "Allow"
        Action   = ["dynamodb:Query"]
        Resource = "${aws_dynamodb_table.data.arn}/index/gsi1"
      },
    ]
  })
}

module "users" {
  source = "../lambda"

  name                  = "${local.resource_prefix}-users"
  environment_variables = local.lambda_environment.users
  api_execution_arn     = aws_api_gateway_rest_api.api.execution_arn

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "ListUsers"
      Effect   = "Allow"
      Action   = ["cognito-idp:ListUsers"]
      Resource = aws_cognito_user_pool.users.arn
    }]
  })
}

module "catalogue" {
  source = "../lambda"

  name                  = "${local.resource_prefix}-catalogue"
  environment_variables = local.lambda_environment.catalogue
  api_execution_arn     = aws_api_gateway_rest_api.api.execution_arn

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "Table"
      Effect = "Allow"
      Action = [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:Query",
      ]
      Resource = aws_dynamodb_table.data.arn
    }]
  })
}

# The REST API's Lambda TOKEN authoriser (DESIGN §5, §6): it accepts the
# SPA's ID tokens and MCP clients' access tokens, verified against the pool's
# public keys, so it calls no AWS service and needs no policy beyond its logs.
# API Gateway invokes it through the same permission as the other functions,
# whose `/*/*` covers the API's `authorizers/<id>` ARNs.
module "authorizer" {
  source = "../lambda"

  name                  = "${local.resource_prefix}-authorizer"
  environment_variables = local.lambda_environment.authorizer
  api_execution_arn     = aws_api_gateway_rest_api.api.execution_arn
}

# The MCP server (MCP.md): a Node Lambda behind its own HTTP API, which
# CloudFront serves at /mcp and /.well-known/ (cdn.tf). It replays the REST
# API above with the caller's token, so its only table access is its quota
# counter: the MCP_QUOTA items in the data table.
locals {
  mcp_api_base_url = "https://${aws_api_gateway_rest_api.api.id}.execute-api.${data.aws_region.current.region}.amazonaws.com/api"
  user_pool_issuer = "https://cognito-idp.${data.aws_region.current.region}.amazonaws.com/${aws_cognito_user_pool.users.id}"
}

module "mcp" {
  source = "../mcp"

  name             = "${local.resource_prefix}-mcp"
  api_base_url     = local.mcp_api_base_url
  user_pool_issuer = local.user_pool_issuer
  mcp_resource     = local.mcp_resource
  data_table_name  = aws_dynamodb_table.data.name
  data_table_arn   = aws_dynamodb_table.data.arn
}
