import postgres from 'postgres';

// DATABASE_URL is set in Vercel (Supabase "Transaction pooler" string). Never commit it.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const local = /localhost|127\.0\.0\.1|host=\/|@\/|%2F/.test(url);
export const sql = postgres(url, {
  // Vercel can send several requests to one running function at once, and freezes it between requests.
  // So: a few connections (one stuck query must not block the rest), give up on a connection after 10 s,
  // and drop idle or old ones quickly so a connection the pooler closed during a freeze is not reused.
  prepare: false, max: 5, ssl: local ? false : 'require', idle_timeout: 5, connect_timeout: 10, max_lifetime: 60,
  // Keep calendar dates as plain 'YYYY-MM-DD' text, not midnight UTC timestamps.
  types: { date: { to: 1082, from: [1082], serialize: (x) => x, parse: (x) => x } },
});
