#!/usr/bin/env bash
# Runs only against the disposable CI database and localhost server.
set -euo pipefail
suite="${1:?Pass a browser suite}"
case "$suite" in tests/e2e/ci-smoke.mjs|tests/e2e/flows*.mjs) ;; *) echo 'Unknown test suite'; exit 1;; esac
[[ "${PGHOST:-}" == 127.0.0.1 && "${TEST_DB:-}" == auc_tours_test && "${DATABASE_URL:-}" == 'postgres://postgres:ci-test-only@127.0.0.1:5432/auc_tours_test' ]] || { echo 'Refusing non-CI database'; exit 1; }
out="/tmp/auc-ci-browser/$(basename "$suite" .mjs)"
mkdir -p "$out"
sh tests/ci/bootstrap-db.sh > "$out/bootstrap.log"
export HEALTH_KEY="$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")"
psql -X -q -v ON_ERROR_STOP=1 -d "$TEST_DB" <<'SQL'
SELECT set_staff_password(email::text, CASE email
  WHEN 'hassan.omar@auctours.example' THEN 'local-test-pass-1'
  WHEN 'lina.emad@auctours.example' THEN 'local-test-pass-2'
  WHEN 'salma.nabil@auctours.example' THEN 'local-test-pass-3'
  WHEN 'karim.mansour@auctours.example' THEN 'local-test-pass-4'
  WHEN 'reviewer@auctours.example' THEN 'local-test-pass-5'
END) FROM staff WHERE email IN ('hassan.omar@auctours.example','lina.emad@auctours.example','salma.nabil@auctours.example','karim.mansour@auctours.example','reviewer@auctours.example');
SQL
if [[ "$suite" == tests/e2e/ci-smoke.mjs ]]; then
  # An available future departure makes the smoke test independent of old prototype dates.
  psql -X -q -v ON_ERROR_STOP=1 -d "$TEST_DB" <<'SQL'
INSERT INTO trip(tour_id,start_date,end_date,capacity,status)
SELECT id,current_date+60,current_date+62,20,'Open' FROM tour WHERE code='wb';
SQL
else
  psql -X -q -v ON_ERROR_STOP=1 -d "$TEST_DB" -f tests/e2e/running_trip.sql
fi
node scripts/dev.js > "$out/server.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
for attempt in {1..30}; do
  if curl --silent --fail "http://127.0.0.1:${PORT:-3000}/" >/dev/null; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$out/server.log"; exit 1; fi
  sleep 1
done
curl --silent --fail "http://127.0.0.1:${PORT:-3000}/" >/dev/null
timeout 180s node "$suite" "http://127.0.0.1:${PORT:-3000}" "$out" | tee "$out/results.log"
