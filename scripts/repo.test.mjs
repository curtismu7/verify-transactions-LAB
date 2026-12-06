import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('the files the standalone rules ask for are present', () => {
  for (const f of ['README.md', 'CLAUDE.md', 'LICENSE', 'Dockerfile', 'docker-compose.yml', '.github/workflows/ci.yml', 'docs/talk-track.md', 'docs/safety.md', 'docs/shelf-entry.json', '.env.example', 'content-pack.json', 'scripts/doctor.mjs', 'scripts/reset.mjs', 'scripts/run.sh']) {
    assert.ok(fs.existsSync(path.join(root, f)), f);
  }
});

test('the shelf entry is valid and portable: relative composeFile, loopback url, health path', () => {
  const e = JSON.parse(read('docs/shelf-entry.json')).demos[0];
  assert.equal(e.id, 'verify-transactions-lab');
  assert.equal(e.kind, 'Demo');
  assert.equal(e.healthPath, '/api/health');
  assert.match(e.url, /^http:\/\/localhost:7849$/);
  assert.ok(!path.isAbsolute(e.composeFile), 'composeFile must be relative or a placeholder');
  // matches the shelf registry: catalog id D155, compose path under the meta repo's standalone/ folder
  assert.equal(e.catalogId, 'D155');
  assert.equal(e.composeFile, 'verify-transactions-LAB/docker-compose.yml');
  assert.ok(!/\/Users\//.test(JSON.stringify(e)), 'no absolute home path');
  // tags only from the family taxonomy (when the sibling shelf checkout exists; CI checks the
  // merged entry against the registry there instead)
  const tagsPath = path.join(root, 'demo-shelf-LAB/data/tags.json');
  if (fs.existsSync(tagsPath)) {
    const parsed = JSON.parse(fs.readFileSync(tagsPath, 'utf8'));
    const groups = Array.isArray(parsed) ? parsed : parsed.groups || [];
    const tags = new Set(groups.flatMap((g) => (g.tags || []).map((t) => t.id)));
    for (const t of e.tags) assert.ok(tags.has(t), `tag ${t} is in the family taxonomy`);
  }
});

test('.env is git-ignored; .env.example lists the Real-mode names and no values', () => {
  assert.match(read('.gitignore'), /^\.env$/m);
  const ex = read('.env.example');
  for (const n of ['VTL_REAL_REGION', 'VTL_REAL_ENV_ID', 'VTL_REAL_WORKER_CLIENT_ID', 'VTL_REAL_WORKER_CLIENT_SECRET', 'VTL_REAL_USER_ID', 'VTL_REAL_POLICY_ID']) {
    assert.ok(ex.includes(n), n);
  }
  assert.ok(!/^VTL_REAL_WORKER_CLIENT_SECRET=.+/m.test(ex), 'the example carries no secret value');
});

test('no shipped text names a real tenant, customer or credential-shaped value', () => {
  const skip = new Set(['node_modules', 'dist', '.git', 'package-lock.json']);
  const hits = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      if (skip.has(name)) continue;
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (p.includes('.test.') || p.includes('vendor.sha256') || p.endsWith('check-no-ai-attribution.sh')) continue;
      else {
        const t = fs.readFileSync(p, 'utf8');
        for (const w of ['client_secret=', 'BEGIN PRIVATE KEY', 'password=']) if (t.includes(w)) hits.push(`${path.relative(root, p)}: ${w}`);
      }
    }
  };
  walk(root);
  assert.deepEqual(hits, []);
});
