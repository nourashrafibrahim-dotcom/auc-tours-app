# auc-tours-app
## Parts

- `supabase/migrations/`: database changes, numbered and run in order. See `docs/database.md`.
- `lib/app.js`: the API. `api/index.js` is the Vercel entry point; `public/index.html` is the API docs page.
- Tests: `sh tests/db/run.sh` (database, run as a Postgres superuser) then `npm test` (API).

## Settings in Vercel

- `DATABASE_URL`: Supabase, Connect, Transaction pooler (port 6543), with the database password filled in. Never commit it.
