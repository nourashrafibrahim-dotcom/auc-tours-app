// The Swagger page must list every route the API has, and nothing it does not have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../lib/app.js', import.meta.url), 'utf8');
const inCode = [...src.matchAll(/^route\('(\w+)', '([^']+)'/gm)].map((m) => `${m[1]} ${m[2].replace(/:(\w+)/g, '{$1}')}`).sort();
const spec = JSON.parse(readFileSync(new URL('../../public/openapi.json', import.meta.url), 'utf8'));
const inSpec = Object.entries(spec.paths).flatMap(([p, o]) => Object.keys(o).map((m) => `${m.toUpperCase()} ${p}`)).sort();

test('openapi.json lists exactly the routes in lib/app.js', () => {
  assert.deepEqual(inSpec.filter((x) => !inCode.includes(x)), [], 'in openapi.json but not in the API');
  assert.deepEqual(inCode.filter((x) => !inSpec.includes(x)), [], 'in the API but missing from openapi.json (add it in scripts/openapi.mjs)');
});

test('openapi.json is up to date with scripts/openapi.mjs', async () => {
  const { spec: fresh } = await import('../../scripts/openapi.mjs');
  assert.deepEqual(spec, JSON.parse(JSON.stringify(fresh)), 'run: node scripts/openapi.mjs');
});

test('every path parameter is declared', () => {
  for (const [p, o] of Object.entries(spec.paths)) for (const x of Object.values(o)) {
    const want = [...p.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const got = (x.parameters || []).filter((q) => q.in === 'path').map((q) => q.name).sort();
    assert.deepEqual(got, want, p);
  }
});
