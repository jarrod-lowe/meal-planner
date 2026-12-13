# Holiday meal planner

A web app for a group planning what everyone eats on a holiday, and what to
buy for it. You plan the meals, say who's eating each one, and it works out
the shopping lists for each shopping trip, tracks the stock you'll have, and
warns you about shortfalls and food that might go off before it's eaten.

It's built for the shared holiday house or campsite: a week or two, a handful
of families, a few cooks, a couple of supermarket runs and a corner shop
down the road. Anyone in the group can plan, and the shopper and the cook
each get a phone-friendly view.

![The overview of a holiday called Beach house: a shortfall card saying the
Dessert is short 1.5 tubs of ice cream with an "Add a trip before this" link,
and Going off cards warning that chicken breast bought on Sat 26 Dec may have
gone off before Dinner A on Tue 29 Dec](docs/images/overview.png)

## What it does

The words below (holiday, attendee, meal, mealtime and so on) are the app's
own terms, defined in [PROJECT_BRIEF.md](docs/design/PROJECT_BRIEF.md).

- **Holidays, attendees and members.** A holiday has dates, a time zone and
  attendees: everyone who'll be fed, including people without a login, such
  as children. Its members are the users who can plan it, all with equal
  rights. Attendees can have away dates, dietary needs (vegetarian, lactose
  intolerant) and a person note ("hates mushrooms").
- **Meals and mealtimes.** A meal has a slot (breakfast, lunch, dinner, snacks
  or other), an optional name and an optional recipe, so you can plan "dinner"
  before deciding what it is. One meal can span several days ("lunch, 26 Dec
  to 1 Jan"), with one mealtime per day, so the recipe is chosen once. Each
  mealtime has its own time, eaters and cooks, and can be marked help
  yourself. Parallel meals ("Dinner A" and "Dinner B") are just two meals at
  the same time.
- **Recipes that scale.** Recipes and ingredients are a catalogue shared by
  every holiday. A recipe serves a number of people, and at each mealtime
  its ingredients are scaled to the attendees eating then: a recipe for 4
  with 6 eating needs one and a half times everything. Recipes have tags and
  a suitability for each dietary need, and their notes take simple markdown,
  tick-boxes included.
- **Shopping trips that cover only some shop sections.** A shopping trip
  happens at a time and covers some shop sections, so a corner-shop run can
  cover just Bakery and Dairy, and a trip with no freezer leaves out Frozen.
  Each trip's shopping list is what the plan needs from it, up to the next
  trip that can also buy each ingredient, less the stock you'll have. It's
  grouped by shop section, and on a phone you tick things off with **Got
  it**, adjusting the quantity if you bought more or less.
- **Buy ahead.** A planned trip also shows what later trips will want, so
  the shopper can buy things early and watch the later lists shrink.
- **Stock and shortfalls.** Stock is worked out over time from manual adds
  and removes ("brought from home", "the kids ate it"), purchases and the
  mealtimes that use it. A shortfall is a mealtime that won't have enough of
  an ingredient; it comes with a link to add a trip before it.
- **Freshness advice.** An ingredient can have a keep time: how many days it
  keeps after buying. The app tracks each batch's good-through date, uses the
  oldest first, and warns about mealtimes that would use stock that may be
  off, and stock that will go off unused, with suggestions such as adding a
  trip or planning to throw it out. It's advice only: it never changes the
  shopping lists.
- **A cooking view.** On a phone, a mealtime's recipe scaled to who's eating,
  with tick-boxes for the ingredients and the notes, the eaters' dietary
  needs and person notes, and which ingredients to use soon.
- **An MCP server for AI assistants.** The app speaks the Model Context
  Protocol at `/mcp`, so an assistant such as Claude can answer "what's on
  the corner-shop list?" mid-aisle, record purchases and stock changes, and
  create and edit recipes, meals, mealtimes and trips. It signs in as you,
  through the same Cognito user pool, and can do only what you can. See
  [MCP.md](docs/design/MCP.md).

Last-minute changes are expected: the whole holiday is re-planned in the
browser on every change, so the lists, stock and warnings are always current.
Several people can plan at once; you refresh to see each other's changes.

## Screenshots

These come from the end-to-end tests' mock API, with sample data only.

The planner: days down the side, meal slots across the top, each mealtime
with its eaters, cooks and any shortfall.

![The planner grid for Beach house in wide view: a row per day from Sat 26
Dec, with columns for Breakfast, Lunch, Dinner, Snacks and Other. A
multi-day Big breakfast and a help-yourself sandwich lunch run down their
columns, Dinner A and Dinner B sit side by side on Tue 29 Dec, and shopping
trips appear under the days they happen](docs/images/planner.png)

Editing a recipe: ingredients with quantities, markdown notes with
tick-boxes, suitability for each dietary need, and tags.

![The recipe editor for Spaghetti bolognese, serving 4: six ingredients each
with a unit and shop section, numbered method notes with a tick-box list,
Vegetarian and Lactose intolerant both set to "Adaptable – see notes", and
the tags Dinner and Family favourite](docs/images/recipe.png)

On a phone: a shopping trip, stock now, and the cooking view.

| Shopping trip                                                                                                                                                                                                                                                                   | Stock                                                                                                                                                                                                | Cooking view                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![The Big shop trip on a phone: its time, the shop sections it covers, and a shopping list grouped by section, with Got it buttons, garlic already got, and a note under lettuce that more is wanted for Wednesday but would be past its 3 days](docs/images/shopping-trip.png) | ![Stock on a phone: a note that stock includes what Big shop is planned to buy, then the stock in the Produce section, each with its quantity and the date it's good through](docs/images/stock.png) | ![The cooking view for Spaghetti bolognese on a phone: for 6, recipe serves 4, with the cooks, the diet notes for Riley and Morgan, Sam's and Casey's person notes, and scaled ingredients with two ticked off and beef mince marked Use soon](docs/images/cooking.png) |

## How it's built

```plain
Browser: SvelteKit SPA + the planning engine (pure TypeScript)
   │
   ▼
CloudFront ── /*     → S3 (the built SPA)
           ├─ /api/* → API Gateway (REST) → Go Lambdas → DynamoDB
           └─ /mcp   → API Gateway (HTTP) → Node.js MCP Lambda → the REST API
Cognito: sign-in for the SPA (users are admin-created) and OAuth for MCP clients
```

- **Frontend:** a SvelteKit single-page app (Svelte 5, static adapter),
  served from S3 through CloudFront.
- **Planning engine:** `src/lib/engine/` works out mealtime servings, stock,
  shopping lists, shortfalls and freshness by walking the whole holiday in
  time order. It runs in the browser on every change, and also in the MCP
  Lambda.
- **Backend:** Go Lambdas behind API Gateway store the facts (holidays,
  attendees, meals, trips, stock changes and the catalogue) in one DynamoDB
  table, with versioned writes so concurrent edits don't overwrite each
  other. The API is described by
  [openapi.yaml](terraform/module/meal-planner/openapi.yaml).
- **Auth:** a Cognito user pool, with users created by an admin.
- **Infrastructure:** Terraform, run through Make, and GitHub Actions for the
  production deploy.

More detail is in [ARCHITECTURE.md](docs/design/ARCHITECTURE.md) and
[DESIGN.md](docs/design/DESIGN.md).

## Local development

### Prerequisites

- Node.js 26 (`.nvmrc`) and pnpm 12 (`packageManager` in `package.json`)
- Go 1.27 (`backend/go.mod`)
- Terraform 1.17.2 (`.terraform-version`)
- Docker, for the Go tests (they run against DynamoDB Local)
- `make`, `jq`, `yq` and `zip`
- [Trivy](https://trivy.dev/), optional: `make test` skips the scan without
  it, and CI always runs it
- For deploying: the AWS CLI and the GitHub CLI (`gh`)

### Commands

| Command          | Does                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------- |
| `make install`   | Install the pnpm dependencies                                                         |
| `make dev`       | Start the Vite dev server                                                             |
| `make test`      | Lint, typecheck, format checks, Vitest, Go tests, Terraform validate and tests, Trivy |
| `make test-e2e`  | Playwright end-to-end tests, against the dev server and a mock API                    |
| `make format`    | Format with Prettier, gofmt and `terraform fmt`                                       |
| `make api-types` | Regenerate `src/lib/api/types.ts` after editing `openapi.yaml`                        |
| `make help`      | List every target                                                                     |

`make dev` needs a backend: it proxies `/api` to the test environment, using
the `.env.local` that `make deploy-test` (or `make env-local`) writes from
that environment's Terraform outputs. `make test` and `make test-e2e` need no
AWS access: the end-to-end tests use an in-memory API and a fake sign-in.

## Deploying your own copy

Everything runs in one AWS account, in two environments: **test**, deployed
from your machine, and **prod**, deployed by GitHub Actions when a pull
request merges to `main`. Terraform is only ever run through Make, which
keeps its state in an S3 bucket it creates.

### What you need

- An AWS account, with an admin profile for the AWS CLI. The Makefile uses
  a profile named `meal-planner` (`AWS_PROFILE` in the
  [Makefile](Makefile)), and the region `ap-southeast-2` (`AWS_REGION`).
  Either create a profile with that name or override them, as in
  `make deploy-test AWS_PROFILE=my-admin AWS_REGION=us-west-2`.
- A public Route 53 hosted zone in that account for the domain the app will
  live under. Each environment is a host in that zone, and Terraform adds its
  certificate and DNS records.
- A GitHub repository for your copy, with the GitHub CLI signed in
  (`gh auth login`), if you want the prod deploy pipeline.

### Things to change in a fork

| What                                                                    | Where                                                                                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The domain (your hosted zone) and each environment's host name          | `domain` and `host` in [test/environment.tf](terraform/environment/test/environment.tf) and [prod/environment.tf](terraform/environment/prod/environment.tf) |
| The smoke test's site                                                   | `baseURL` in [playwright.smoke.config.ts](playwright.smoke.config.ts)                                                                                        |
| Globally unique names: the UI bucket and the Cognito prefix domain      | `resource_prefix` in [module/meal-planner/main.tf](terraform/module/meal-planner/main.tf) (`meal-planner-<environment>`)                                     |
| The AWS profile and region                                              | `AWS_PROFILE` and `AWS_REGION` in the [Makefile](Makefile), or on the command line                                                                           |
| The GitHub OIDC provider, which this account already has from elsewhere | [environment/aws/main.tf](terraform/environment/aws/main.tf) looks it up with a `data` source; create one first, or manage it there                          |
| API Gateway's account-wide CloudWatch logging role                      | Assumed to exist already (see [api.tf](terraform/module/meal-planner/api.tf)); set it once per account and region if it isn't                                |

The project name (`PROJECT` in the Makefile, and the state key
`meal-planner/prod/terraform.tfstate` in the prod workflows) can stay as it
is: the state bucket's name includes your account ID.

### One-off bootstrap

Run these once, with admin credentials, in order:

```sh
aws sso login --profile meal-planner   # or however your profile signs in
make setup-state    # create the Terraform state bucket, then manage it
make setup-aws      # the CI roles: prod-iac-ro (plan) and prod-iac-rw (apply)
make setup-github   # the prod-ro and prod-rw GitHub environments, their variables and AWS_ROLE secrets
```

`setup-aws` and `setup-github` read the repository's owner, name and OIDC
subject from `gh`. Branch protection isn't managed by Terraform: protect
`main` in GitHub and require the `test` and `terraform-plan-prod` checks,
which the prod deploy relies on.

### The test environment

```sh
make deploy-test
```

This applies the test environment's Terraform, writes `.env.local`, builds
and uploads the Lambda code, builds and uploads the UI, invalidates
CloudFront, and runs a read-only smoke test. This deployment's test site is
`https://meal-planner-test.wildsea.lowe.kiwi`; yours is `https://<host>.<domain>`
from your `environment.tf`.

The smoke test's signed-in pass needs a user: copy
[`.env.smoke.example`](.env.smoke.example) to `.env.smoke` and fill it in.
Without it, that pass is skipped rather than failed.

### Users and sample data

There's no self-signup. Create each user; Cognito emails them a temporary
password, which they replace when they first sign in:

```sh
make create-user ENV=test EMAIL=someone@example.com NAME="Their Name"
make create-user ENV=prod EMAIL=someone@example.com NAME="Their Name"
```

To try the test environment with sample data, write a sample holiday (with
that user as its member) and a small sample recipe catalogue:

```sh
make seed-test EMAIL=someone@example.com
```

### Production

Prod is deployed by GitHub Actions, never from a laptop:

1. Every pull request runs the checks in
   [pr-checks.yaml](.github/workflows/pr-checks.yaml), and
   [environment-prod-plan.yaml](.github/workflows/environment-prod-plan.yaml)
   posts a `terraform plan` for prod as a comment.
2. Merging to `main` runs
   [environment-prod-deploy.yaml](.github/workflows/environment-prod-deploy.yaml):
   it applies the plan approved on the pull request, deploys the Lambda code,
   then builds and uploads the UI with prod's settings.

A manual run of the deploy workflow on `main` plans and applies `main` as it
is, to recover from a failed or out-of-order deploy. The workflows assume
roles through GitHub's OIDC provider, so no AWS keys are stored in GitHub.

### Connecting an AI assistant

Each environment's Terraform output `mcp_client_id` is the Cognito app client
for MCP clients. With Claude Code, for example:

```sh
claude mcp add --transport http meal-planner https://<host>.<domain>/mcp \
  --client-id <mcp_client_id> --callback-port 33418
```

You sign in with your usual account. [MCP.md](docs/design/MCP.md) has the
tools and how authentication works.

## Further reading

- [PROJECT_BRIEF.md](docs/design/PROJECT_BRIEF.md): what the app is for, and
  the domain terms
- [ARCHITECTURE.md](docs/design/ARCHITECTURE.md): the shape of the system and
  why
- [DESIGN.md](docs/design/DESIGN.md): the data model, planning engine, API,
  views and infrastructure in detail
- [MCP.md](docs/design/MCP.md): the MCP server
- [IMPLEMENTATION_PLAN.md](docs/plans/IMPLEMENTATION_PLAN.md) and the other
  [plans](docs/plans/): how it was built, phase by phase
- [AGENTS.md](AGENTS.md): how AI agents work on this repository
