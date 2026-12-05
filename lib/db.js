import postgres from 'postgres';

// DATABASE_URL is set in Vercel (Supabase "Transaction pooler" string). Never commit it.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const local = /localhost|127\.0\.0\.1|host=\/|@\/|%2F/.test(url);
export const sql = postgres(url, {
  prepare: false, max: 1, ssl: local ? false : 'require', idle_timeout: 20,
  // Keep calendar dates as plain 'YYYY-MM-DD' text, not midnight UTC timestamps.
  types: { date: { to: 1082, from: [1082], serialize: (x) => x, parse: (x) => x } },
});
