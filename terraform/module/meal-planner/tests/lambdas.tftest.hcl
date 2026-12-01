# Plan-only checks of the holidays, users, catalogue and MCP functions' configuration and
# least-privilege policies (DESIGN §6). The function itself (runtime, memory,
# logs) is tested in the lambda module. The providers are mocked, so no AWS
# calls are made.

mock_provider "aws" {
  override_during = plan

  mock_resource "aws_dynamodb_table" {
    defaults = {
      arn = "arn:aws:dynamodb:ap-southeast-2:123456789012:table/meal-planner-test-data"
    }
  }

  mock_resource "aws_api_gateway_rest_api" {
    defaults = {
      id            = "restapi456"
      execution_arn = "arn:aws:execute-api:ap-southeast-2:123456789012:restapi456"
    }
  }

  mock_resource "aws_cognito_user_pool" {
    defaults = {
      id  = "ap-southeast-2_example"
      arn = "arn:aws:cognito-idp:ap-southeast-2:123456789012:userpool/ap-southeast-2_example"
    }
  }

  override_data {
    target = data.aws_region.current
    values = {
      region = "ap-southeast-2"
    }
  }
}

mock_provider "aws" {
  alias           = "us-east-1"
  override_during = plan

  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:us-east-1:123456789012:certificate/example"
    }
  }
}

variables {
  environment = "test"
  domain      = "wildsea.lowe.kiwi"
  host        = "meal-planner-test"
}

run "functions_are_named_from_the_prefix" {
  command = plan

  assert {
    condition = output.lambda_function_names == {
      holidays   = "meal-planner-test-holidays"
      users      = "meal-planner-test-users"
      catalogue  = "meal-planner-test-catalogue"
      mcp        = "meal-planner-test-mcp"
      authorizer = "meal-planner-test-authorizer"
    }
    error_message = "lambda_function_names must map each Lambda to its function name"
  }
}

run "holidays_gets_the_table_name" {
  command = plan

  assert {
    condition     = local.lambda_environment.holidays == { TABLE_NAME = "meal-planner-test-data" }
    error_message = "The holidays function must get TABLE_NAME, and nothing else"
  }
}

run "users_gets_the_user_pool_id" {
  command = plan

  assert {
    condition     = local.lambda_environment.users == { USER_POOL_ID = "ap-southeast-2_example" }
    error_message = "The users function must get USER_POOL_ID, and nothing else"
  }
}

run "holidays_may_use_only_the_table_and_gsi1" {
  command = plan

  assert {
    condition = jsondecode(module.holidays.policy).Statement == [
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
        Resource = "arn:aws:dynamodb:ap-southeast-2:123456789012:table/meal-planner-test-data"
      },
      {
        Sid      = "Gsi1"
        Effect   = "Allow"
        Action   = ["dynamodb:Query"]
        Resource = "arn:aws:dynamodb:ap-southeast-2:123456789012:table/meal-planner-test-data/index/gsi1"
      },
    ]
    error_message = "The holidays function must have only §6's table actions, on the table and gsi1"
  }
}

run "users_may_only_list_users_in_the_pool" {
  command = plan

  assert {
    condition = jsondecode(module.users.policy).Statement == [{
      Sid      = "ListUsers"
      Effect   = "Allow"
      Action   = ["cognito-idp:ListUsers"]
      Resource = "arn:aws:cognito-idp:ap-southeast-2:123456789012:userpool/ap-southeast-2_example"
    }]
    error_message = "The users function may only call cognito-idp:ListUsers on the pool"
  }
}

run "catalogue_gets_the_table_name" {
  command = plan

  assert {
    condition     = local.lambda_environment.catalogue == { TABLE_NAME = "meal-planner-test-data" }
    error_message = "The catalogue function must get TABLE_NAME, and nothing else"
  }
}

run "catalogue_may_get_put_and_query_only_the_table" {
  command = plan

  assert {
    condition = jsondecode(module.catalogue.policy).Statement == [{
      Sid    = "Table"
      Effect = "Allow"
      Action = [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:Query",
      ]
      Resource = "arn:aws:dynamodb:ap-southeast-2:123456789012:table/meal-planner-test-data"
    }]
    error_message = "The catalogue function must have only §6's table actions (GetItem, PutItem, Query), on the table only"
  }
}

run "mcp_gets_the_api_issuer_and_its_resource" {
  command = plan

  assert {
    condition     = module.mcp.function_name == "meal-planner-test-mcp"
    error_message = "The MCP function must be named from the prefix"
  }

  assert {
    condition     = local.mcp_api_base_url == "https://restapi456.execute-api.ap-southeast-2.amazonaws.com/api"
    error_message = "The MCP server must replay the REST API's execute-api stage URL"
  }

  assert {
    condition     = local.user_pool_issuer == "https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_example"
    error_message = "The MCP server must trust the user pool's issuer"
  }

  assert {
    condition     = local.mcp_resource == "https://meal-planner-test.wildsea.lowe.kiwi/mcp"
    error_message = "The MCP resource must be the site's /mcp"
  }
}

# The API's authoriser (DESIGN §5, §6): it verifies tokens against the pool's
# public keys, so it needs the issuer and the two clients it accepts, and no
# AWS permissions beyond its logs.
run "authorizer_gets_the_issuer_clients_and_resource" {
  command = plan

  override_resource {
    target          = aws_cognito_user_pool_client.web
    override_during = plan
    values          = { id = "webclientid" }
  }

  override_resource {
    target          = aws_cognito_user_pool_client.mcp
    override_during = plan
    values          = { id = "mcpclientid" }
  }

  assert {
    condition = local.lambda_environment.authorizer == {
      USER_POOL_ISSUER = "https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_example"
      WEB_CLIENT_ID    = "webclientid"
      MCP_CLIENT_ID    = "mcpclientid"
      MCP_RESOURCE     = "https://meal-planner-test.wildsea.lowe.kiwi/mcp"
    }
    error_message = "The authoriser must get the issuer, the web and MCP client IDs and the MCP resource, and nothing else"
  }

  assert {
    condition     = module.authorizer.policy == null
    error_message = "The authoriser must have no inline policy beyond its logs"
  }

  assert {
    condition     = module.authorizer.api_source_arn == "arn:aws:execute-api:ap-southeast-2:123456789012:restapi456/*/*"
    error_message = "The authoriser must be invokable only by this API (its authorizers/ ARNs included)"
  }
}
