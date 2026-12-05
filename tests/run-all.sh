#!/bin/sh
# Full local test run: database, API, then browser click-through (each on a fresh database).
# Needs a local Postgres where the current user is a superuser.
set -e
sh tests/db/run.sh
npm test
sh tests/db/run.sh >/dev/null
psql -q -d auc_tours_test -c "select set_staff_password('hassan.omar@auctours.example','local-test-pass-1'), set_staff_password('lina.emad@auctours.example','local-test-pass-2')" >/dev/null
node scripts/dev.js > /tmp/dev.log 2>&1 & PID=$!
sleep 2
E2E_MD_PW=local-test-pass-1 E2E_CC_PW=local-test-pass-2 node tests/e2e/flows.mjs http://localhost:3000 /tmp/e2e || { kill $PID; exit 1; }
kill $PID
