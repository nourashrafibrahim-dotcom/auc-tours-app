#!/bin/sh
# Builds a throwaway database, applies every migration in order, loads the seed, runs the checks.
set -e
DB=${TEST_DB:-auc_tours_test}
dropdb --if-exists $DB && createdb $DB
for f in $(ls supabase/migrations/*.sql | sort); do psql -q -v ON_ERROR_STOP=1 -d $DB -f "$f"; done
psql -q -v ON_ERROR_STOP=1 -d $DB -f supabase/seed.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/checks.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/rules.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/messages.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/requests.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/feedback.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/prepare.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/run_trips.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/admin.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/accounts.sql
