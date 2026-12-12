#!/usr/bin/env sh
# Only for the disposable localhost database used in CI.
set -eu
[ "${PGHOST:-}" = "127.0.0.1" ] && [ "${TEST_DB:-}" = "auc_tours_test" ] && [ "${PGUSER:-}" = "postgres" ] || { echo "Refusing non-CI database"; exit 1; }
psql -X -v ON_ERROR_STOP=1 -d postgres <<'SQL'
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$roles$;
SQL
