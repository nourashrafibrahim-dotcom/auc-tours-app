#!/bin/sh
# Full local test run: database, API, then browser click-through (each on a fresh database).
# Needs a local Postgres where the current user is a superuser.
set -e
# Parallel runs: set TEST_DB and PORT to keep each run apart.
export TEST_DB="${TEST_DB:-auc_tours_test}" PORT="${PORT:-3000}"
export DATABASE_URL="postgres://root@%2Fvar%2Frun%2Fpostgresql/$TEST_DB"
sh tests/db/run.sh
npm test
export HEALTH_KEY="$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")"  # throwaway key for local runs
# Each browser click-through gets a fresh database and server.
e2e() {
  sh tests/db/run.sh >/dev/null
  psql -q -d $TEST_DB -c "select set_staff_password('hassan.omar@auctours.example','local-test-pass-1'), set_staff_password('lina.emad@auctours.example','local-test-pass-2'), set_staff_password('salma.nabil@auctours.example','local-test-pass-3'), set_staff_password('karim.mansour@auctours.example','local-test-pass-4'), set_staff_password('reviewer@auctours.example','local-test-pass-5')" >/dev/null
  psql -q -v ON_ERROR_STOP=1 -d $TEST_DB -f tests/e2e/running_trip.sql >/dev/null
  node scripts/dev.js > /tmp/dev-$PORT.log 2>&1 & PID=$!
  sleep 2
  E2E_MD_PW=local-test-pass-1 E2E_CC_PW=local-test-pass-2 E2E_HT_PW=local-test-pass-3 E2E_GD_PW=local-test-pass-4 E2E_RV_PW=local-test-pass-5 node "$1" http://localhost:$PORT ${SHOTS:-/tmp/e2e} || { kill $PID; exit 1; }
  kill $PID; sleep 1
}
for f in tests/e2e/flows.mjs tests/e2e/flows_service.mjs tests/e2e/flows_tours.mjs tests/e2e/flows_people.mjs tests/e2e/flows_fixes.mjs tests/e2e/flows_last.mjs tests/e2e/flows_shell.mjs tests/e2e/flows_dashboard.mjs tests/e2e/flows_journeys_staff.mjs tests/e2e/flows_journeys_phone.mjs tests/e2e/flows_live.mjs; do e2e $f; done
