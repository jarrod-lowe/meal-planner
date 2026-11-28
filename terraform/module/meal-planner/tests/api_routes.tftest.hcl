# Plan-only checks that every API route (DESIGN §5.1) is in the rendered
# OpenAPI body, signed-in only, and proxied to the right Lambda. The providers
# are mocked, so no AWS calls are made.

mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cognito_user_pool" {
    defaults = {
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

override_resource {
  target          = module.holidays.aws_lambda_function.this
  override_during = plan
  values = {
    invoke_arn = "arn:aws:apigateway:ap-southeast-2:lambda:path/2015-03-31/functions/holidays/invocations"
  }
}

override_resource {
  target          = module.users.aws_lambda_function.this
  override_during = plan
  values = {
    invoke_arn = "arn:aws:apigateway:ap-southeast-2:lambda:path/2015-03-31/functions/users/invocations"
  }
}

override_resource {
  target          = module.catalogue.aws_lambda_function.this
  override_during = plan
  values = {
    invoke_arn = "arn:aws:apigateway:ap-southeast-2:lambda:path/2015-03-31/functions/catalogue/invocations"
  }
}

variables {
  environment = "test"
  domain      = "wildsea.lowe.kiwi"
  host        = "meal-planner-test"
}

run "every_route_is_signed_in_and_proxied_to_its_lambda" {
  command = plan

  # [path, method, lambda] for each route built so far.
  assert {
    condition = [
      for r in [
        ["/holidays", "get", "holidays"],
        ["/holidays/{holidayId}", "put", "holidays"],
        ["/holidays/{holidayId}", "get", "holidays"],
        ["/holidays/{holidayId}", "delete", "holidays"],
        ["/holidays/{holidayId}/members/{userSub}", "put", "holidays"],
        ["/holidays/{holidayId}/members/{userSub}", "delete", "holidays"],
        ["/holidays/{holidayId}/attendees/{id}", "put", "holidays"],
        # Needed as well as the generic route: API Gateway prefers the static
        # attendees segment over {kind}.
        ["/holidays/{holidayId}/attendees/{id}", "delete", "holidays"],
        ["/holidays/{holidayId}/meals/{id}", "put", "holidays"],
        # Likewise for the static meals segment.
        ["/holidays/{holidayId}/meals/{id}", "delete", "holidays"],
        ["/holidays/{holidayId}/stock-changes/{id}", "put", "holidays"],
        # Likewise for the static stock-changes segment.
        ["/holidays/{holidayId}/stock-changes/{id}", "delete", "holidays"],
        ["/holidays/{holidayId}/trips/{id}", "put", "holidays"],
        # Likewise for the static trips segment.
        ["/holidays/{holidayId}/trips/{id}", "delete", "holidays"],
        ["/holidays/{holidayId}/{kind}/{id}", "delete", "holidays"],
        ["/users", "get", "users"],
        ["/catalogue", "get", "catalogue"],
        ["/catalogue/recipes/{id}", "put", "catalogue"],
        ["/catalogue/ingredients/{id}", "put", "catalogue"],
        # Needed as well as the generic route: API Gateway prefers the static
        # recipes and ingredients segments over {kind}.
        ["/catalogue/recipes/{id}", "delete", "catalogue"],
        ["/catalogue/ingredients/{id}", "delete", "catalogue"],
        ["/catalogue/{kind}/{id}", "delete", "catalogue"],
      ] : "${upper(r[1])} ${r[0]}"
      if !can(yamldecode(aws_api_gateway_rest_api.api.body).paths[r[0]][r[1]])
    ] == []
    error_message = "Every route built so far must be in the OpenAPI body"
  }

  assert {
    condition = alltrue(flatten([
      for path, ops in yamldecode(aws_api_gateway_rest_api.api.body).paths : [
        for method, op in ops : op.security == [{ CognitoAuthorizer = [] }]
        if method != "parameters"
      ] if path != "/health"
    ]))
    error_message = "Every route but /health must require the Cognito authoriser"
  }

  assert {
    condition = alltrue(flatten([
      for path, ops in yamldecode(aws_api_gateway_rest_api.api.body).paths : [
        for method, op in ops : (
          op["x-amazon-apigateway-integration"].type == "aws_proxy" &&
          op["x-amazon-apigateway-integration"].httpMethod == "POST" &&
          op["x-amazon-apigateway-integration"].uri == "arn:aws:apigateway:ap-southeast-2:lambda:path/2015-03-31/functions/${path == "/users" ? "users" : startswith(path, "/catalogue") ? "catalogue" : "holidays"}/invocations"
        )
        if method != "parameters"
      ] if path != "/health"
    ]))
    error_message = "Every route but /health must be an aws_proxy POST to its Lambda (/users to users, /catalogue to catalogue, the rest to holidays)"
  }

  assert {
    condition = alltrue(flatten([
      for path, ops in yamldecode(aws_api_gateway_rest_api.api.body).paths : [
        for method, op in ops : op["x-amazon-apigateway-request-validator"] == "all"
        if method != "parameters"
      ] if path != "/health"
    ]))
    error_message = "Every route but /health must validate its body and parameters"
  }
}

run "lambdas_may_be_invoked_only_by_this_api" {
  command = plan

  override_resource {
    target          = aws_api_gateway_rest_api.api
    override_during = plan
    values = {
      execution_arn = "arn:aws:execute-api:ap-southeast-2:123456789012:abc123"
    }
  }

  assert {
    condition = [module.holidays.api_source_arn, module.users.api_source_arn, module.catalogue.api_source_arn] == [
      "arn:aws:execute-api:ap-southeast-2:123456789012:abc123/*/*",
      "arn:aws:execute-api:ap-southeast-2:123456789012:abc123/*/*",
      "arn:aws:execute-api:ap-southeast-2:123456789012:abc123/*/*",
    ]
    error_message = "Each Lambda must be invokable only by this API"
  }
}

run "version_conflict_current_may_be_null_in_draft_04" {
  command = plan

  # openapi.yaml marks it `nullable` (OpenAPI 3.0) for openapi-typescript.
  # API Gateway's models are draft-04, which has no `nullable`, so the body
  # it imports says the same thing with a type list.
  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.VersionConflictError.properties.current.type == ["object", "null"]
    error_message = "VersionConflictError.current must be an object or null, in draft-04 terms"
  }

  assert {
    condition     = !can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.VersionConflictError.properties.current.nullable)
    error_message = "VersionConflictError.current must not carry nullable into the imported body"
  }

  assert {
    condition     = local.openapi.components.schemas.VersionConflictError.properties.current.nullable == true
    error_message = "openapi.yaml must mark VersionConflictError.current nullable, so the generated type allows null"
  }
}

run "meal_recipe_id_may_be_null_in_draft_04" {
  command = plan

  # As with VersionConflictError.current: nullable in openapi.yaml for
  # openapi-typescript, a type list in the body API Gateway imports. The UUID
  # pattern is inline, since draft-04 ignores keywords beside a $ref.
  assert {
    condition = [
      for s in ["Meal", "MealInput"] :
      s if !(
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.recipeId.type == ["string", "null"] &&
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.recipeId.pattern == local.openapi.components.schemas.Uuid.pattern &&
        !can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.recipeId.nullable) &&
        !can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.recipeId["$ref"])
      )
    ] == []
    error_message = "Meal.recipeId and MealInput.recipeId must be a UUID string or null, in draft-04 terms, with no nullable"
  }

  assert {
    condition = [
      for s in ["Meal", "MealInput"] :
      s if !(local.openapi.components.schemas[s].properties.recipeId.nullable == true)
    ] == []
    error_message = "openapi.yaml must mark Meal.recipeId and MealInput.recipeId nullable, so the generated type allows null"
  }

  # No nullable reaches API Gateway, which doesn't know the keyword.
  assert {
    condition = flatten([
      for name, schema in yamldecode(aws_api_gateway_rest_api.api.body).components.schemas : [
        for prop, s in try(schema.properties, {}) : "${name}.${prop}" if can(s.nullable)
      ]
    ]) == []
    error_message = "No schema property in the imported body may use nullable"
  }
}

run "meal_schemas_follow_design" {
  command = plan

  # DESIGN §2.1: the slots in the planner's column order.
  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.MealSlot.enum == [
      "breakfast", "lunch", "dinner", "snacks", "other",
    ]
    error_message = "MealSlot must list DESIGN §2.1's slots, in order"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.LocalDateTime.pattern == "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$"
    error_message = "LocalDateTime must be YYYY-MM-DDTHH:mm"
  }

  # DESIGN §5.2: 1–100 mealtimes per meal, up to 100 attendees per mealtime.
  assert {
    condition = [
      for s in ["Meal", "MealInput"] :
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.mealtimes["$ref"]
    ] == ["#/components/schemas/Mealtimes", "#/components/schemas/Mealtimes"]
    error_message = "Meal and MealInput mealtimes must be Mealtimes"
  }

  assert {
    condition = [
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Mealtimes.minItems,
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Mealtimes.maxItems,
    ] == [1, 100]
    error_message = "A meal must have 1 to 100 mealtimes"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Mealtime.properties.attendeeIds.maxItems == 100
    error_message = "A mealtime may have at most 100 attendees"
  }

  assert {
    condition = [
      for s in ["Meal", "MealInput", "Mealtime"] : sort(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required)
      ] == [
      sort(["id", "name", "slot", "recipeId", "mealtimes", "version", "updatedAt", "updatedBy"]),
      sort(["name", "slot", "recipeId", "mealtimes", "version"]),
      sort(["id", "at", "attendeeIds"]),
    ]
    error_message = "Meal, MealInput and Mealtime must require all their fields, recipeId included"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.HolidayFacts.properties.meals.items["$ref"] == "#/components/schemas/Meal"
    error_message = "HolidayFacts.meals must be a list of Meals"
  }
}

run "catalogue_schemas_keep_section_order_and_positive_quantities" {
  command = plan

  # DESIGN §2.1: the enum's order is the order sections appear on a list.
  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.ShopSection.enum == [
      "produce", "bakery", "meat-fish", "dairy", "frozen",
      "pantry", "drinks", "household", "other",
    ]
    error_message = "ShopSection must list DESIGN §2.1's sections, in order"
  }

  # Draft-04 (API Gateway) and OpenAPI 3.0 (openapi-typescript) both spell
  # "> 0" as a minimum with a boolean exclusiveMinimum.
  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.PositiveNumber == {
      type             = "number"
      minimum          = 0
      exclusiveMinimum = true
    }
    error_message = "PositiveNumber must be a number > 0, in draft-04 terms"
  }

  assert {
    condition = [
      for s in [
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.RecipeLine.properties.quantity,
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Recipe.properties.servings,
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.RecipeInput.properties.servings,
      ] : s["$ref"]
    ] == [for i in range(3) : "#/components/schemas/PositiveNumber"]
    error_message = "Recipe servings and line quantities must be PositiveNumbers"
  }
}

run "stock_change_schemas_follow_design" {
  command = plan

  # PHASE_6: only manual changes this phase; phase 8 adds purchase.
  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.StockChangeKind.enum == ["add", "remove"]
    error_message = "StockChangeKind must be add or remove"
  }

  assert {
    condition = [
      for s in ["StockChange", "StockChangeInput"] : sort(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required)
      ] == [
      sort(["id", "kind", "ingredientId", "quantity", "at", "version", "updatedAt", "updatedBy"]),
      sort(["kind", "ingredientId", "quantity", "at", "version"]),
    ]
    error_message = "StockChange and StockChangeInput must require every field but note"
  }

  assert {
    condition = [
      for s in ["StockChange", "StockChangeInput"] : [
        for p in ["kind", "ingredientId", "quantity", "at", "note"] :
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties[p]["$ref"]
      ]
      ] == [for i in range(2) : [
        "#/components/schemas/StockChangeKind",
        "#/components/schemas/Uuid",
        "#/components/schemas/PositiveNumber",
        "#/components/schemas/LocalDateTime",
        "#/components/schemas/StockNote",
    ]]
    error_message = "Stock change fields must use StockChangeKind, Uuid, PositiveNumber, LocalDateTime and StockNote"
  }

  assert {
    condition = [
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.StockChange.properties.version["$ref"],
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.StockChangeInput.properties.version["$ref"],
    ] == ["#/components/schemas/Version", "#/components/schemas/InputVersion"]
    error_message = "StockChange.version must be a Version, and StockChangeInput.version an InputVersion"
  }

  # DESIGN §5.2: notes are at most 10,000 characters.
  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.StockNote == { type = "string", maxLength = 10000, description = local.openapi.components.schemas.StockNote.description }
    error_message = "StockNote must be a string of at most 10,000 characters"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.HolidayFacts.properties.stockChanges.items["$ref"] == "#/components/schemas/StockChange"
    error_message = "HolidayFacts.stockChanges must be a list of StockChanges"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).paths["/holidays/{holidayId}/stock-changes/{id}"].put.requestBody.content["application/json"].schema["$ref"] == "#/components/schemas/StockChangeInput"
    error_message = "PUT stock-changes must take a StockChangeInput"
  }
}

run "trip_schemas_follow_design" {
  command = plan

  # PHASE_7: the API accepts only planned trips; phase 8 widens TripInput to
  # done. A stored trip may be either.
  assert {
    condition = [
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.TripStatus.enum,
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.TripInput.properties.status.enum,
    ] == [["planned", "done"], ["planned"]]
    error_message = "TripStatus must be planned or done, and TripInput.status planned alone"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.ShoppingTrip.properties.status["$ref"] == "#/components/schemas/TripStatus"
    error_message = "ShoppingTrip.status must be a TripStatus"
  }

  assert {
    condition = [
      for s in ["ShoppingTrip", "TripInput"] : sort(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required)
      ] == [
      sort(["id", "name", "at", "sections", "status", "version", "updatedAt", "updatedBy"]),
      sort(["name", "at", "sections", "status", "version"]),
    ]
    error_message = "ShoppingTrip and TripInput must require all their fields"
  }

  assert {
    condition = [
      for s in ["ShoppingTrip", "TripInput"] : [
        for p in ["name", "at", "sections"] :
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties[p]["$ref"]
      ]
      ] == [for i in range(2) : [
        "#/components/schemas/Name",
        "#/components/schemas/LocalDateTime",
        "#/components/schemas/TripSections",
    ]]
    error_message = "Trip fields must use Name, LocalDateTime and TripSections"
  }

  # DESIGN §5.2: 1–9 shop sections, none repeated.
  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.TripSections == {
      description = local.openapi.components.schemas.TripSections.description
      type        = "array"
      minItems    = 1
      maxItems    = 9
      uniqueItems = true
      items       = { "$ref" = "#/components/schemas/ShopSection" }
    }
    error_message = "TripSections must be 1 to 9 unique ShopSections"
  }

  assert {
    condition = [
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.ShoppingTrip.properties.version["$ref"],
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.TripInput.properties.version["$ref"],
    ] == ["#/components/schemas/Version", "#/components/schemas/InputVersion"]
    error_message = "ShoppingTrip.version must be a Version, and TripInput.version an InputVersion"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.HolidayFacts.properties.trips.items["$ref"] == "#/components/schemas/ShoppingTrip"
    error_message = "HolidayFacts.trips must be a list of ShoppingTrips"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).paths["/holidays/{holidayId}/trips/{id}"].put.requestBody.content["application/json"].schema["$ref"] == "#/components/schemas/TripInput"
    error_message = "PUT trips must take a TripInput"
  }
}
