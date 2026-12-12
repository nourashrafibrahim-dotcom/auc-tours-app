#!/usr/bin/env sh
# Recreate only the isolated CI fixture database. No production credentials.
set -eu
[ "${PGHOST:-}" = "127.0.0.1" ] && [ "${TEST_DB:-}" = "auc_tours_test" ] && [ "${PGUSER:-}" = "postgres" ] || { echo "Refusing non-CI database"; exit 1; }
dropdb --if-exists "$TEST_DB"
createdb "$TEST_DB"
for f in supabase/migrations/*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$TEST_DB" -f "$f"
done
psql -X -q -v ON_ERROR_STOP=1 -d "$TEST_DB" -f supabase/seed.sql
