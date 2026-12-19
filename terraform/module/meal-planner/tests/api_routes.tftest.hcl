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

override_resource {
  target          = module.authorizer.aws_lambda_function.this
  override_during = plan
  values = {
    invoke_arn = "arn:aws:apigateway:ap-southeast-2:lambda:path/2015-03-31/functions/authorizer/invocations"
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
        for method, op in ops : op.security == [{ TokenAuthorizer = [] }]
        if method != "parameters"
      ] if path != "/health"
    ]))
    error_message = "Every route but /health must require the token authoriser"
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
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Mealtime.properties.cookIds.maxItems,
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Mealtime.properties.cookIds.items["$ref"],
    ] == [100, "#/components/schemas/Uuid"]
    error_message = "A mealtime may have at most 100 cooks, each a UUID"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Mealtime.properties.helpYourself.type == "boolean"
    error_message = "A mealtime's helpYourself must be a boolean"
  }

  assert {
    condition = [
      for s in ["Meal", "MealInput", "Mealtime"] : sort(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required)
      ] == [
      sort(["id", "name", "slot", "recipeId", "mealtimes", "version", "updatedAt", "updatedBy"]),
      sort(["name", "slot", "recipeId", "mealtimes", "version"]),
      sort(["id", "at", "attendeeIds", "cookIds", "helpYourself"]),
    ]
    error_message = "Meal, MealInput and Mealtime must require all their fields, recipeId included"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.HolidayFacts.properties.meals.items["$ref"] == "#/components/schemas/Meal"
    error_message = "HolidayFacts.meals must be a list of Meals"
  }
}

# DESIGN §2.2, §5.2: a meal's name may be empty; every other name needs 1–100.
run "only_a_meal_name_is_optional" {
  command = plan

  assert {
    condition = [
      for s in ["Meal", "MealInput"] :
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.name["$ref"]
    ] == ["#/components/schemas/OptionalName", "#/components/schemas/OptionalName"]
    error_message = "Meal and MealInput name must be OptionalName"
  }

  assert {
    condition = (
      !can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.OptionalName.minLength) &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.OptionalName.maxLength == 100
    )
    error_message = "OptionalName must have no minLength and a maxLength of 100"
  }

  assert {
    condition = (
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.TripInput.properties.name["$ref"] == "#/components/schemas/Name" &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Name.minLength == 1
    )
    error_message = "TripInput name must still be a Name with a minLength of 1"
  }
}

run "catalogue_schemas_keep_section_order_and_positive_quantities" {
  command = plan

  # DESIGN §2.1: the enum's order is the order sections appear on a list.
  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.ShopSection.enum == [
      "produce", "bakery", "meat-fish", "dairy", "chilled", "frozen",
      "pantry", "drinks", "household", "corner-shop", "other",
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

  # DESIGN §2.2: a stock change is a manual change, a purchase or a not
  # getting change. The kind enums don't overlap, so exactly one branch
  # matches, with no discriminator.
  assert {
    condition = [
      for s in ["StockChange", "StockChangeInput"] :
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].oneOf
      ] == [
      [
        { "$ref" = "#/components/schemas/ManualStockChange" },
        { "$ref" = "#/components/schemas/Purchase" },
        { "$ref" = "#/components/schemas/NotGetting" },
      ],
      [
        { "$ref" = "#/components/schemas/ManualStockChangeInput" },
        { "$ref" = "#/components/schemas/PurchaseInput" },
        { "$ref" = "#/components/schemas/NotGettingInput" },
      ],
    ]
    error_message = "StockChange and StockChangeInput must be a oneOf of the manual change, the purchase and not getting"
  }

  # The nullable rewrite only touches properties, so it leaves the unions as
  # they are: nothing beside the oneOf for draft-04 to misread.
  assert {
    condition = [
      for s in ["StockChange", "StockChangeInput"] :
      join(",", sort(keys(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s])))
    ] == ["description,oneOf", "description,oneOf"]
    error_message = "StockChange and StockChangeInput must keep only their description and oneOf in the imported body"
  }

  assert {
    condition = [
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.StockChangeKind.enum,
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.PurchaseKind.enum,
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.NotGettingKind.enum,
    ] == [["add", "remove"], ["purchase"], ["notGetting"]]
    error_message = "StockChangeKind must be add or remove, PurchaseKind purchase alone and NotGettingKind notGetting alone"
  }

  assert {
    condition = [
      for s in ["ManualStockChange", "ManualStockChangeInput"] : sort(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required)
      ] == [
      sort(["id", "kind", "ingredientId", "quantity", "at", "version", "updatedAt", "updatedBy"]),
      sort(["kind", "ingredientId", "quantity", "at", "version"]),
    ]
    error_message = "ManualStockChange and ManualStockChangeInput must require every field but note"
  }

  assert {
    condition = [
      for s in ["ManualStockChange", "ManualStockChangeInput"] : [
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
    error_message = "Manual stock change fields must use StockChangeKind, Uuid, PositiveNumber, LocalDateTime and StockNote"
  }

  # DESIGN §2.2: a purchase happens at its trip's time, so it has no at and
  # no note; it needs its trip.
  assert {
    condition = [
      for s in ["Purchase", "PurchaseInput"] : sort(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required)
      ] == [
      sort(["id", "kind", "tripId", "ingredientId", "quantity", "version", "updatedAt", "updatedBy"]),
      sort(["kind", "tripId", "ingredientId", "quantity", "version"]),
    ]
    error_message = "Purchase and PurchaseInput must require every field, tripId included"
  }

  assert {
    condition = [
      for s in ["Purchase", "PurchaseInput"] : [
        for p in ["kind", "tripId", "ingredientId", "quantity"] :
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties[p]["$ref"]
      ]
      ] == [for i in range(2) : [
        "#/components/schemas/PurchaseKind",
        "#/components/schemas/Uuid",
        "#/components/schemas/Uuid",
        "#/components/schemas/PositiveNumber",
    ]]
    error_message = "Purchase fields must use PurchaseKind, Uuid and PositiveNumber"
  }

  assert {
    condition = [
      for s in ["Purchase", "PurchaseInput"] : s
      if can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.at) ||
      can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.note)
    ] == []
    error_message = "A purchase takes no at and no note"
  }

  # A not getting change is a purchase's shape without a quantity: it needs
  # its trip and ingredient, and takes no quantity, at or note.
  assert {
    condition = [
      for s in ["NotGetting", "NotGettingInput"] : sort(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required)
      ] == [
      sort(["id", "kind", "tripId", "ingredientId", "version", "updatedAt", "updatedBy"]),
      sort(["kind", "tripId", "ingredientId", "version"]),
    ]
    error_message = "NotGetting and NotGettingInput must require every field, tripId included"
  }

  assert {
    condition = [
      for s in ["NotGetting", "NotGettingInput"] : [
        for p in ["kind", "tripId", "ingredientId"] :
        yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties[p]["$ref"]
      ]
      ] == [for i in range(2) : [
        "#/components/schemas/NotGettingKind",
        "#/components/schemas/Uuid",
        "#/components/schemas/Uuid",
    ]]
    error_message = "NotGetting fields must use NotGettingKind and Uuid"
  }

  assert {
    condition = [
      for s in ["NotGetting", "NotGettingInput"] : s
      if can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.quantity) ||
      can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.at) ||
      can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.note)
    ] == []
    error_message = "A not getting change takes no quantity, at or note"
  }

  assert {
    condition = [
      for s in ["ManualStockChange", "ManualStockChangeInput", "Purchase", "PurchaseInput", "NotGetting", "NotGettingInput"] :
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.version["$ref"]
      ] == [
      "#/components/schemas/Version", "#/components/schemas/InputVersion",
      "#/components/schemas/Version", "#/components/schemas/InputVersion",
      "#/components/schemas/Version", "#/components/schemas/InputVersion",
    ]
    error_message = "Stored stock changes must have a Version, and inputs an InputVersion"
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

  # A trip is finished (done) and reopened (planned) by a PUT (PHASE_8).
  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.TripStatus.enum == ["planned", "done"]
    error_message = "TripStatus must be planned or done"
  }

  assert {
    condition = [
      for s in ["ShoppingTrip", "TripInput"] :
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.status["$ref"]
    ] == ["#/components/schemas/TripStatus", "#/components/schemas/TripStatus"]
    error_message = "ShoppingTrip.status and TripInput.status must be TripStatuses"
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
      maxItems    = length(local.openapi.components.schemas.ShopSection.enum) # every section, no more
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

# DESIGN §5: a Lambda TOKEN authoriser, not Cognito's, so MCP clients' access
# tokens are accepted alongside the SPA's ID tokens (PHASE_MCP task 10b).
run "routes_use_the_lambda_token_authoriser" {
  command = plan

  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.securitySchemes == {
      TokenAuthorizer = {
        type                           = "apiKey"
        name                           = "Authorization"
        in                             = "header"
        "x-amazon-apigateway-authtype" = "custom"
        "x-amazon-apigateway-authorizer" = {
          type                         = "token"
          authorizerUri                = "arn:aws:apigateway:ap-southeast-2:lambda:path/2015-03-31/functions/authorizer/invocations"
          identitySource               = "method.request.header.Authorization"
          authorizerResultTtlInSeconds = 300
        }
      }
    }
    error_message = "The only security scheme must be the Lambda TOKEN authoriser on the Authorization header, cached for 5 minutes"
  }

  assert {
    condition     = yamldecode(aws_api_gateway_rest_api.api.body).security == [{ TokenAuthorizer = [] }]
    error_message = "The API's default security must be the token authoriser"
  }

  # A Lambda authoriser's context is flat: no claims map.
  assert {
    condition     = jsondecode(aws_api_gateway_stage.api.access_log_settings[0].format).userSub == "$context.authorizer.sub"
    error_message = "The access log must take the caller's sub from the authoriser's flat context"
  }
}

# DESIGN §2.2, §5.2: an attendee has away dates, each an inclusive range of
# local dates; the client always sends them.
run "attendee_away_dates_follow_design" {
  command = plan

  assert {
    condition = alltrue([
      for s in ["Attendee", "AttendeeInput"] :
      contains(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required, "awayDates") &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.awayDates["$ref"] == "#/components/schemas/AwayDates"
    ])
    error_message = "Attendee and AttendeeInput must require AwayDates"
  }

  assert {
    condition = (
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.AwayDates.maxItems == 50 &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.AwayDates.uniqueItems == true &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.DateRange.required == ["from", "to"] &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.DateRange.properties.to["$ref"] == "#/components/schemas/LocalDate"
    )
    error_message = "AwayDates must be at most 50 distinct DateRanges of two LocalDates"
  }
}

# DESIGN §2.1, §2.2, §5.2: an attendee has dietary needs from a fixed list,
# none repeated; the client always sends them.
run "attendee_dietary_needs_follow_design" {
  command = plan

  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.DietaryNeed.enum == [
      "vegetarian", "lactose-intolerant",
    ]
    error_message = "DietaryNeed must list DESIGN §2.1's needs"
  }

  assert {
    condition = alltrue([
      for s in ["Attendee", "AttendeeInput"] :
      contains(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required, "dietaryNeeds") &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.dietaryNeeds["$ref"] == "#/components/schemas/DietaryNeeds"
    ])
    error_message = "Attendee and AttendeeInput must require DietaryNeeds"
  }

  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.DietaryNeeds == {
      description = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.DietaryNeeds.description
      type        = "array"
      uniqueItems = true
      items       = { "$ref" = "#/components/schemas/DietaryNeed" }
    }
    error_message = "DietaryNeeds must be an array of distinct DietaryNeeds"
  }
}

# DESIGN §2.1, §2.2, §5.2: a recipe's suitability is keyed by dietary need,
# each set to a fixed suitability; a need left out is not set. The client
# always sends it.
run "recipe_suitability_follows_design" {
  command = plan

  assert {
    condition = yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.Suitability.enum == [
      "suits", "adaptable", "unsuitable",
    ]
    error_message = "Suitability must list DESIGN §2.1's suitabilities"
  }

  assert {
    condition = alltrue([
      for s in ["Recipe", "RecipeInput"] :
      contains(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].required, "suitability") &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas[s].properties.suitability["$ref"] == "#/components/schemas/RecipeSuitability"
    ])
    error_message = "Recipe and RecipeInput must require RecipeSuitability"
  }

  assert {
    condition = (
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.RecipeSuitability.type == "object" &&
      yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.RecipeSuitability.additionalProperties == false &&
      !can(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.RecipeSuitability.required) &&
      toset(keys(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.RecipeSuitability.properties)) == toset(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.DietaryNeed.enum) &&
      alltrue([
        for p in values(yamldecode(aws_api_gateway_rest_api.api.body).components.schemas.RecipeSuitability.properties) :
        length(p) == 1 && p["$ref"] == "#/components/schemas/Suitability"
      ])
    )
    error_message = "RecipeSuitability must have an optional Suitability for each DietaryNeed, and nothing else"
  }
}
