import { handle } from '../lib/app.js';

// Vercel sends every /api/* request here (see vercel.json).
export default async function (req, res) {
  const url = new URL(req.url, 'http://x');
  const path = url.searchParams.get('path') ?? url.pathname;
  url.searchParams.delete('path');
  const out = await handle({ method: req.method, path, query: Object.fromEntries(url.searchParams), body: req.body, headers: req.headers });
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.status(out.status).send(JSON.stringify(out.body, null, 2));
}
