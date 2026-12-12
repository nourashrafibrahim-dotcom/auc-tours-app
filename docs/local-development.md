# AUC Tours: architecture and local development

## Architecture

The browser runs the static traveller, staff and guide interfaces in `public/`. Each calls the HTTP API; no database connection string belongs in browser code.

```mermaid
flowchart LR
    T[Traveller: index.html] --> A[HTTP API]
    S[Staff: staff.html] --> A
    G[Guide: guide.html] --> A
    A --> H[lib/app.js: routing and business logic]
    H --> P[lib/db.js: PostgreSQL client]
    P --> D[(Supabase PostgreSQL)]
```

Production requests use `api/index.js` and the rewrites in `vercel.json`. Local development uses `scripts/dev.js`, which serves static files and forwards API requests to the same `handle` function. Migrations and sample fixtures are in `supabase/`. See [database documentation](database.md) for tables, constraints and business rules. `public/openapi.json` describes the API, with an interactive Swagger interface under `public/swagger/`.

## Prerequisites

- Node.js 20 or newer (CI uses 22); npm.
- PostgreSQL 16 and client utilities (`psql`, `createdb`, `dropdb`).
- A shell with Git; Docker is an optional convenient way to provide a disposable database.
- A browser for manual testing; Playwright/Chromium for automated browser tests.

## Reproducible local setup (disposable database only)

Clone the repository, enter its root and run `npm ci`. The following example assumes Docker is installed and port 5432 is free. **Do not use a production Supabase URL.** The role and fixture scripts intentionally refuse non-CI host/user/database combinations.

```sh
docker run --rm -d --name auc-tours-local-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=ci-test-only \
  -e POSTGRES_DB=postgres postgres:16

export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres
export PGPASSWORD=ci-test-only TEST_DB=auc_tours_test
export DATABASE_URL=postgres://postgres:ci-test-only@127.0.0.1:5432/auc_tours_test
# Wait until PostgreSQL is accepting connections before continuing.
pg_isready -h "$PGHOST" -U "$PGUSER"
sh tests/ci/init-roles.sh
sh tests/ci/bootstrap-db.sh
export HEALTH_KEY="$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")"
node scripts/dev.js
```

Open http://localhost:3000/ (traveller), http://localhost:3000/staff.html (staff), http://localhost:3000/guide.html (guide), or http://localhost:3000/swagger/ (API reference).

To create a **local-only** managing director password, in a second terminal with the same PostgreSQL variables:

```sh
psql -d auc_tours_test -v ON_ERROR_STOP=1 -c "select set_staff_password('hassan.omar@auctours.example','local-test-pass-1')"
```

Stop the development server with Ctrl+C, then stop the disposable container with `docker stop auc-tours-local-db`. This removes the temporary container and its database.

## Environment variables

| Variable | Purpose | Notes |
| --- | --- | --- |
| DATABASE_URL | Server-side PostgreSQL connection | Never commit real credentials; CI uses localhost only. |
| HEALTH_KEY | Base64-encoded 32-byte key for health-question encryption | Generate a throwaway key locally; keep production key unchanged. |
| PORT | Local HTTP port | Defaults to 3000. |
| TEST_DB | Name of disposable test database | CI uses auc_tours_test. |
| PGHOST, PGPORT, PGUSER, PGPASSWORD | PostgreSQL CLI connection settings | Local testing only. |
| E2E_MD_PW, E2E_CC_PW, E2E_HT_PW, E2E_GD_PW, E2E_RV_PW | Browser-test fixture passwords | Never use real staff passwords; reviewer is a legacy fixture. |

## Testing and continuous integration

Stop any local server connected to the disposable database before recreating it. The SQL and API suites can modify fixtures. Run each API file against a fresh seed to avoid interference.

```sh
# Destructive to the disposable test database only:
sh tests/db/run.sh
for suite in tests/api/*.test.js; do
  sh tests/ci/bootstrap-db.sh
  node --test "$suite" || exit 1
done
```

GitHub Actions runs on pushes and pull requests targeting main:

- **Continuous Integration**: initializes Supabase-compatible roles in PostgreSQL, applies migrations and fixtures, runs the existing SQL checks and all API files, including OpenAPI consistency, and aggregates V8 coverage for `lib/**/*.js` into LCOV and JSON summary reports. A failed suite remains a failed check; coverage can be partial.
- **Browser regression tests**: installs a pinned Playwright version in the runner only and exercises tour search, booking validation, simulated payment/confirmation and staff sign-in against a local server. The smoke test creates a future departure in the disposable fixture database. Existing prototype browser flows can also be requested through Actions > Browser regression tests > Run workflow, by selecting the legacy flows input. Some older flows refer to fixed 2026 dates and retired fixtures, so they may require future fixture maintenance. Browser evidence contains synthetic data only.
- **Dependency security audit**: runs `npm audit --omit=dev --audit-level=high`; high/critical findings fail the check. It never applies dependency upgrades or fixes automatically. This is a dependency advisory scan, not a comprehensive security assessment.

Coverage and browser evidence are available as artifacts on the corresponding workflow run for seven days. Coverage reports measure exercised JavaScript, not the SQL, browser code, or correctness of every business rule. There is no artificial coverage threshold yet; establish a measured baseline first.

## Troubleshooting

- Missing `service_role`: initialize local test roles before migrations. Do not change production grants to fix CI.
- Database connection failure: check the local container, port and PostgreSQL CLI variables. Never replace the CI URL with a production URL.
- Browser failure: examine the workflow's test output, screenshots and local server log.
- Date-dependent failures: the sample prototype has fixed dates; record the failing assertion and adjust only test fixtures in a separately reviewed change. Do not alter the live business rules to silence tests.
- OpenAPI mismatch: compare `public/openapi.json` with `scripts/openapi.mjs` and `lib/app.js`; the existing OpenAPI suite detects route drift.
