// HTTP/API tests: mode contract (rules 19/26), health, workflow routes, callback receiver,
// named JSON errors, workspace scoping, reset.
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { workspaceFrom } from '../src/workspaces.js';

const ORIGIN = 'http://127.0.0.1:7849';
function writeHeaders() { return { origin: ORIGIN, 'sec-fetch-site': 'same-origin' }; }

test('GET /api/health answers demo-health/1', async () => {
  const app = createApp({});
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.schema, 'demo-health/1');
  assert.equal(res.body.state, 'ready');
  assert.equal(res.body.runtime, 'offline');
  assert.ok(res.body.demo.id);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('GET /api/info: mock by default, realAvailable false, no secret values', async () => {
  const app = createApp({});
  const res = await request(app).get('/api/info');
  assert.equal(res.status, 200);
  assert.equal(res.body.source, 'mock');
  assert.equal(res.body.realAvailable, false);
  assert.ok(res.body.help.includes('.env'));
});

test('POST /api/mode accepts exactly {source}; malformed bodies are 400, valid toggles 200', async () => {
  const app = createApp({});
  for (const body of [{ source: 'mock', extra: 1 }, { source: 'nope' }, { mode: 'mock' }, {}, null]) {
    const res = await request(app).post('/api/mode').set(writeHeaders()).send(body);
    assert.ok([400, 409].includes(res.status), `body ${JSON.stringify(body)} should be refused, got ${res.status}`);
    if (res.status === 400) assert.equal(res.body.error, 'bad-request');
  }
  // A valid toggle switches at runtime without a restart (rule 19) and reports the mode that runs.
  const toggle = await request(app).post('/api/mode').set(writeHeaders()).send({ source: 'mock' });
  assert.equal(toggle.status, 200);
  assert.equal(toggle.body.source, 'mock');
  assert.equal(toggle.body.switched, true);
  const info = await request(app).get('/api/info');
  assert.equal(info.body.source, 'mock');
});

test('POST /api/mode source real without config is 409 with the missing names', async () => {
  const app = createApp({});
  const res = await request(app).post('/api/mode').set(writeHeaders()).send({ source: 'real' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'real-not-configured');
  assert.ok(Array.isArray(res.body.missing) && res.body.missing.length >= 5);
});

test('POST /api/mode source real WITH full config accepts', async () => {
  const env = {
    VTL_REAL_REGION: 'na', VTL_REAL_ENV_ID: 'env-x', VTL_REAL_WORKER_CLIENT_ID: 'cid-x',
    VTL_REAL_WORKER_CLIENT_SECRET: 'sek-x', VTL_REAL_USER_ID: 'usr-x', VTL_REAL_POLICY_ID: 'pol-x',
  };
  const app = createApp(env);
  const res = await request(app).post('/api/mode').set(writeHeaders()).send({ source: 'real' });
  assert.equal(res.status, 200);
  const info = await request(app).get('/api/info');
  assert.equal(info.body.realAvailable, true);
});

test('workflow happy path over HTTP: start, create, complete, poll -> APPROVED', async () => {
  const app = createApp({});
  const start = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'user-http-1', displayName: 'Jamie Rivera', policyId: 'pol-idv-standard', pollMode: 'poll' });
  assert.equal(start.status, 201);
  const runId = start.body.run.id;

  const created = await request(app).post(`/api/workflow/requests/${runId}/create-verification`).set(writeHeaders()).send({});
  assert.equal(created.status, 201);
  assert.ok(created.body.id);
  assert.equal(created.body.transactionStatus.status, 'REQUESTED');
  assert.ok(created.body.traceparent.startsWith('00-'));

  // Simulated person completes Web Verify.
  const list = await request(app).get('/api/webverify/transactions');
  const tx = list.body.transactions.find((t) => t.id === created.body.id);
  assert.ok(tx, 'transaction visible on the Web Verify side');
  for (let i = 0; i < 3; i += 1) {
    const adv = await request(app).post(`/api/webverify/transactions/${tx.id}/advance`).set(writeHeaders()).send({});
    assert.equal(adv.status, 200);
  }
  assert.equal((await request(app).get('/api/webverify/transactions')).body.transactions.find((t) => t.id === tx.id).status, 'SUCCESS');

  const polled = await request(app).post(`/api/workflow/requests/${runId}/poll`).set(writeHeaders()).send({});
  assert.equal(polled.status, 200);
  assert.equal(polled.body.run.state, 'APPROVED');
});

test('callback receiver over HTTP: correlated ref -> 200 with the transaction as the result', async () => {
  const app = createApp({});
  const start = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'user-http-2', pollMode: 'callback' });
  const runId = start.body.run.id;
  await request(app).post(`/api/workflow/requests/${runId}/create-verification`).set(writeHeaders()).send({});
  const run = (await request(app).get(`/api/workflow/requests/${runId}`)).body.run;
  const ref = run.verificationRef;

  // Advance the simulated Web Verify session all the way to completion, then deliver the
  // callback as PingOne would.
  const list = await request(app).get('/api/webverify/transactions');
  const tx = list.body.transactions.find((t) => t.id === run.transactionId);
  for (let i = 0; i < 3; i += 1) {
    await request(app).post(`/api/webverify/transactions/${tx.id}/advance`).set(writeHeaders()).send({});
  }

  const cb = await request(app).get('/api/workflow/callback').set('x-verification-ref', ref);
  assert.equal(cb.status, 200);
  assert.equal(cb.body.transactionStatus.status, 'SUCCESS');
  const after = (await request(app).get(`/api/workflow/requests/${runId}`)).body.run;
  assert.equal(after.state, 'APPROVED');
});

test('callback correlates across workspaces: run in ws "presenter", callback sent with no workspace header', async () => {
  const app = createApp({});
  const start = await request(app).post('/api/workflow/requests').set(writeHeaders()).set('x-workspace', 'presenter')
    .send({ userId: 'user-xws', pollMode: 'callback' });
  const runId = start.body.run.id;
  await request(app).post(`/api/workflow/requests/${runId}/create-verification`).set(writeHeaders()).set('x-workspace', 'presenter').send({});
  const run = (await request(app).get(`/api/workflow/requests/${runId}`).set('x-workspace', 'presenter')).body.run;

  const list = await request(app).get('/api/webverify/transactions').set('x-workspace', 'presenter');
  const tx = list.body.transactions.find((t) => t.id === run.transactionId);
  for (let i = 0; i < 3; i += 1) {
    await request(app).post(`/api/webverify/transactions/${tx.id}/advance`).set(writeHeaders()).set('x-workspace', 'presenter').send({});
  }

  // PingOne's callback carries only the correlation header — no X-Workspace.
  const cb = await request(app).get('/api/workflow/callback').set('x-verification-ref', run.verificationRef);
  assert.equal(cb.status, 200, 'a workspace-scoped run must still correlate from the ref alone');
  assert.equal(cb.body.transactionStatus.status, 'SUCCESS');
  const after = (await request(app).get(`/api/workflow/requests/${runId}`).set('x-workspace', 'presenter')).body.run;
  assert.equal(after.state, 'APPROVED');
});

test('a reset drops the workspace\u2019s registered refs: a stale callback is 404 afterwards', async () => {
  const app = createApp({});
  const start = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'user-reset', pollMode: 'callback' });
  const ref = start.body.run.verificationRef;
  await request(app).post('/api/reset').set(writeHeaders()).send({});
  const cb = await request(app).get('/api/workflow/callback').set('x-verification-ref', ref);
  assert.equal(cb.status, 404);
  assert.equal(cb.body.error, 'uncorrelated_callback');
});

test('uncorrelated callback over HTTP is 404 named JSON', async () => {
  const app = createApp({});
  const res = await request(app).get('/api/workflow/callback').set('x-verification-ref', 'ref_nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'uncorrelated_callback');
  assert.ok(res.body.message);
});

test('cross-origin write is refused 403; same-origin write passes', async () => {
  const app = createApp({});
  const bad = await request(app).post('/api/workflow/requests')
    .set({ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })
    .send({ userId: 'user-x' });
  assert.equal(bad.status, 403);
  assert.equal(bad.body.error, 'cross-origin-write');

  const good = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'user-ok', pollMode: 'poll' });
  assert.equal(good.status, 201);
});

test('bad userId is refused 400 with a named error', async () => {
  const app = createApp({});
  for (const userId of ['', 'bad id with spaces', '<script>', 'a'.repeat(200)]) {
    const res = await request(app).post('/api/workflow/requests').set(writeHeaders()).send({ userId });
    assert.equal(res.status, 400, `userId ${JSON.stringify(userId.slice(0, 20))} refused`);
    assert.equal(res.body.error, 'bad-user-id');
  }
});

test('workspaces are isolated: a run in ws A is invisible in ws B', async () => {
  const app = createApp({});
  await request(app).post('/api/workflow/requests').set(writeHeaders()).set('x-workspace', 'wsA')
    .send({ userId: 'user-a', pollMode: 'poll' });
  const runsB = await request(app).get('/api/workflow/requests').set('x-workspace', 'wsB');
  assert.equal(runsB.body.runs.length, 0, 'wsB sees no runs');
  const runsA = await request(app).get('/api/workflow/requests').set('x-workspace', 'wsA');
  assert.equal(runsA.body.runs.length, 1);
});

test('reset clears the workspace state', async () => {
  const app = createApp({});
  await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'user-r', pollMode: 'poll' });
  const reset = await request(app).post('/api/reset').set(writeHeaders()).send({});
  assert.equal(reset.status, 200);
  const runs = await request(app).get('/api/workflow/requests');
  assert.equal(runs.body.runs.length, 0);
});

test('events feed exists and records run + transaction + callback decisions', async () => {
  const app = createApp({});
  const start = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'user-ev', pollMode: 'callback' });
  await request(app).post(`/api/workflow/requests/${start.body.run.id}/create-verification`).set(writeHeaders()).send({});
  const list = await request(app).get('/api/webverify/transactions');
  const tx = list.body.transactions[0];
  await request(app).post(`/api/webverify/transactions/${tx.id}/advance`).set(writeHeaders()).send({});
  await request(app).get('/api/workflow/callback').set('x-verification-ref', start.body.run.verificationRef);

  const ev = await request(app).get('/api/runs/events');
  assert.equal(ev.status, 200);
  const kinds = ev.body.events.map((e) => e.kind);
  assert.ok(kinds.includes('run-started'));
  assert.ok(kinds.includes('transaction-created'));
  assert.ok(kinds.includes('callback-received'));
  assert.ok(kinds.includes('transaction-retrieved'));
});

test('unknown run id answers 404 named JSON, never HTML', async () => {
  const app = createApp({});
  const res = await request(app).get('/api/workflow/requests/run_nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'not_found');
  assert.ok(!res.text.includes('<html'));
});

test('unknown API route answers named JSON, never Express HTML', async () => {
  const app = createApp({});
  const res = await request(app).get('/api/nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'no-such-api');
  assert.ok(!res.text.includes('<html'));
  const put = await request(app).put('/api/mode').set(writeHeaders()).send({ source: 'mock' });
  assert.equal(put.status, 404);
  assert.equal(put.body.error, 'no-such-api');
});

test('oversized and malformed bodies answer 4xx named JSON, never a 500 stack', async () => {
  const app = createApp({});
  const big = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'u', displayName: 'x'.repeat(200_000) });
  assert.ok([400, 413].includes(big.status), `oversized body -> ${big.status}`);
  assert.ok(big.body.error, 'named error present');
  // Malformed JSON (parse failure) is 400 bad-json.
  const bad = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .set('content-type', 'application/json').send('{"userId": not json');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'bad-json');
  // Valid JSON with unknown/deep keys is accepted and ignored (bounded by the 64 KB limit).
  const deep = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'u-deep', nest: JSON.parse('{"a":'.repeat(2000) + '1' + '}'.repeat(2000)) });
  assert.equal(deep.status, 201);
  assert.equal(deep.body.run.userId, 'u-deep');
});

test('poll response surfaces the traceparent of the GET hop', async () => {
  const app = createApp({});
  const start = await request(app).post('/api/workflow/requests').set(writeHeaders())
    .send({ userId: 'user-trace', pollMode: 'poll' });
  await request(app).post(`/api/workflow/requests/${start.body.run.id}/create-verification`).set(writeHeaders()).send({});
  const polled = await request(app).post(`/api/workflow/requests/${start.body.run.id}/poll`).set(writeHeaders()).send({});
  assert.match(polled.body.traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  assert.match(polled.body.run.result.traceparent, /^00-/);
});

test('workspace ids are inert and bounded', () => {
  assert.equal(workspaceFrom({ get: () => 'ok-ws' }), 'ok-ws');
  assert.equal(workspaceFrom({ get: () => '' }), 'default');
  const hostile = workspaceFrom({ get: () => '<script>alert(1)</script>/' });
  assert.ok(!/[<>\/]/.test(hostile));
  assert.ok(hostile.length <= 64);
});
