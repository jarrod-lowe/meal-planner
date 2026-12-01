# Users sign in on the app's own /login page with SRP (DESIGN §7.5, §8.3).
# There is no identity pool. The hosted UI and OAuth below are only for MCP
# clients (MCP.md); the app's `web` client doesn't use them.

resource "aws_cognito_user_pool" "users" {
  name                     = local.resource_prefix
  user_pool_tier           = "ESSENTIALS"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  mfa_configuration        = "OFF"
  deletion_protection      = local.is_prod ? "ACTIVE" : "INACTIVE"

  # Admins create every account (`make create-user`); Cognito's own email
  # sends the temporary password.
  admin_create_user_config {
    allow_admin_create_user_only = true

    invite_message_template {
      email_subject = "Your Meal planner account"
      email_message = "You've been invited to Meal planner at ${local.site_url}. Sign in with {username} and the temporary password {####}, then choose your own password."
      sms_message   = "Meal planner: sign in at ${local.site_url} with {username} and the temporary password {####}."
    }
  }

  email_configuration {
    email_sending_account = "COGNITO_DEFAULT"
  }

  # Length only, with no character-class rules (DESIGN §8.3).
  password_policy {
    minimum_length                   = 12
    require_lowercase                = false
    require_uppercase                = false
    require_numbers                  = false
    require_symbols                  = false
    temporary_password_validity_days = 7
  }

  # Forgotten passwords are reset by a code sent to the verified email.
  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  # A changed email isn't used until the user verifies it.
  user_attribute_update_settings {
    attributes_require_verification_before_update = ["email"]
  }

  # The display name. Constraints are Cognito's defaults for standard
  # attributes, so plans don't show a perpetual diff.
  schema {
    name                = "name"
    attribute_data_type = "String"
    required            = true
    mutable             = true

    string_attribute_constraints {
      min_length = 0
      max_length = 2048
    }
  }
}

resource "aws_cognito_user_pool_client" "web" {
  name         = "${local.resource_prefix}-web"
  user_pool_id = aws_cognito_user_pool.users.id

  # A browser app can't keep a secret.
  generate_secret               = false
  explicit_auth_flows           = ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  # Sign-in is SRP from the app's own page, not the OAuth hosted UI.
  allowed_oauth_flows_user_pool_client = false

  access_token_validity  = 60
  id_token_validity      = 60
  refresh_token_validity = 30

  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }
}

# ---------------------------------------------------------------------------
# The OAuth surface for MCP clients (MCP.md, "The Cognito checklist"). Each
# piece is spike-proven: without any one of them, the flow fails in ways that
# don't name the real cause.

locals {
  # The MCP endpoint: the resource server's identifier, the access token's
  # `aud`, and the Lambda's MCP_RESOURCE.
  mcp_resource = "${local.site_url}/mcp"

  # The loopback port MCP clients listen on (`claude mcp add --callback-port`).
  # The login page rejects a portless loopback redirect.
  mcp_callback_port = 33418
}

# A Cognito prefix domain, so no certificate or DNS of our own.
resource "aws_cognito_user_pool_domain" "hosted_ui" {
  domain                = local.resource_prefix
  user_pool_id          = aws_cognito_user_pool.users.id
  managed_login_version = 2
}

# With RFC 8707's `resource` in play, the token exchange fails with
# `invalid_grant` unless a resource server has exactly that identifier.
resource "aws_cognito_resource_server" "mcp" {
  identifier   = local.mcp_resource
  name         = "mcp"
  user_pool_id = aws_cognito_user_pool.users.id
}

# The pre-created public client every MCP client uses. There's no dynamic
# client registration (MCP.md, "Authentication and authorisation").
#
# Cognito's update API resets every omitted field, so the config is complete.
resource "aws_cognito_user_pool_client" "mcp" {
  name         = "${local.resource_prefix}-mcp"
  user_pool_id = aws_cognito_user_pool.users.id

  generate_secret               = false
  explicit_auth_flows           = ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  # Authorization code with PKCE (Cognito requires PKCE of public clients
  # that ask for it; MCP clients always do).
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid"]
  supported_identity_providers         = ["COGNITO"]
  callback_urls = [
    "http://localhost:${local.mcp_callback_port}/callback",
    "https://chatgpt.com/connector_platform_oauth_redirect",
    "https://claude.ai/api/mcp/auth_callback",
  ]

  access_token_validity  = 60
  id_token_validity      = 60
  refresh_token_validity = 30

  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }

  # The resource server must exist before a client can ask for its tokens.
  depends_on = [aws_cognito_resource_server.mcp]
}

# Without branding for the client, managed login shows "Login pages
# unavailable".
resource "aws_cognito_managed_login_branding" "mcp" {
  user_pool_id                = aws_cognito_user_pool.users.id
  client_id                   = aws_cognito_user_pool_client.mcp.id
  use_cognito_provided_values = true

  depends_on = [aws_cognito_user_pool_domain.hosted_ui]
}
