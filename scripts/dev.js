// Local server for testing: serves public/ and sends /api/* to the API. Uses DATABASE_URL.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../lib/app.js');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api')) {
    let raw = ''; for await (const c of req) raw += c;
    const out = await handle({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: raw ? JSON.parse(raw) : {}, headers: req.headers });
    res.writeHead(out.status, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(out.body));
  }
  const p = normalize(join('public', u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname));
  if (!p.startsWith('public')) { res.writeHead(403); return res.end(); }
  try { const b = await readFile(p); res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end('Not found'); }
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
