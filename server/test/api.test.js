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

test('an actual mode change retires existing transactions before an old Run-it poll', async () => {
  const app = createApp({});
  const started = await request(app).post('/api/workflow/requests').set(writeHeaders()).send({ userId: 'user-mock-before-mode', pollMode: 'poll' });
  const runId = started.body.run.id;
  assert.equal((await request(app).post(`/api/workflow/requests/${runId}/create-verification`).set(writeHeaders()).send({})).status, 201);
  assert.equal((await request(app).post('/api/mode').set(writeHeaders()).send({ source: 'real' })).status, 409);
  assert.equal((await request(app).post(`/api/workflow/requests/${runId}/poll`).set(writeHeaders()).send({})).status, 200, 'a refused mode change preserves the old run');
  assert.equal((await request(app).post('/api/mode').set(writeHeaders()).send({ source: 'mock' })).status, 200, 'selecting the active mode is intentionally a no-op');
  const other = await request(app).post('/api/workflow/requests').set({ ...writeHeaders(), 'x-workspace': 'other-visitor' }).send({ userId: 'other-user' });
  assert.equal((await request(app).post('/api/mode').set({ ...writeHeaders(), 'x-workspace': 'presenter' }).send({ source: 'real' })).status, 409);
  assert.equal((await request(app).get(`/api/workflow/requests/${other.body.run.id}`).set({ 'x-workspace': 'other-visitor' })).status, 200);
  const env = {
    VTL_REAL_REGION: 'na', VTL_REAL_ENV_ID: 'env-mode', VTL_REAL_WORKER_CLIENT_ID: 'worker-mode',
    VTL_REAL_WORKER_CLIENT_SECRET: 'secret-mode', VTL_REAL_USER_ID: 'user-mode', VTL_REAL_POLICY_ID: 'policy-mode', MODE: 'mock',
  };
  const configured = createApp(env, { fetchImpl: async () => { throw new Error('an old run must not reach the new transport'); } });
  const mockRun = await request(configured).post('/api/workflow/requests').set(writeHeaders()).send({ userId: 'mock-user' });
  assert.equal((await request(configured).post(`/api/workflow/requests/${mockRun.body.run.id}/create-verification`).set(writeHeaders()).send({})).status, 201);
  assert.equal((await request(configured).post('/api/mode').set(writeHeaders()).send({ source: 'real' })).status, 200);
  assert.deepEqual((await request(configured).get('/api/workflow/requests').set('x-workspace', 'default')).body.runs, []);
  assert.deepEqual((await request(configured).get('/api/webverify/transactions').set('x-workspace', 'default')).body.transactions, []);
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

test('a chat callback run registers its reference for a workspace-blind HTTP callback', async () => {
  const app = createApp({});
  const headers = { ...writeHeaders(), 'x-workspace': 'chat-presenter' };
  const chat = await request(app).post('/api/chat').set(headers).send({ text: 'run the callback flow for Jordan Avery' });
  assert.equal(chat.status, 200);
  const tx = (await request(app).get('/api/webverify/transactions').set('x-workspace', 'chat-presenter')).body.transactions[0];
  assert.ok(tx.callbackRef, 'the simulator completed and emitted the callback signal');
  const callback = await request(app).get('/api/workflow/callback').set('x-verification-ref', tx.callbackRef);
  assert.equal(callback.status, 200);
  const runs = await request(app).get('/api/workflow/requests').set('x-workspace', 'chat-presenter');
  assert.equal(runs.body.runs.find((run) => run.id === chat.body.runId)?.state, 'APPROVED');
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

test('Reset during a stubbed Real chat cannot restore its run, events or callback reference', async (t) => {
  let finishCreate;
  let reachedCreate;
  const createReached = new Promise((resolve) => { reachedCreate = resolve; });
  let correlationRef;
  const fetchStub = async (url, init) => {
    const text = String(url);
    assert.ok(text === 'https://auth.unit.invalid/env-reset/as/token' || text === 'https://api.pingone.com/v1/environments/env-reset/users/user-reset-chat/verifyTransactions', `unexpected stub URL: ${text}`);
    if (text.endsWith('/as/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'redacted-reset-token' }) };
    assert.match(text, /verifyTransactions$/);
    correlationRef = JSON.parse(init.body).callback.headers['x-verification-ref'];
    return new Promise((resolve) => {
      finishCreate = () => resolve({ status: 201, text: async () => JSON.stringify({ id: 'tx-reset-chat', transactionStatus: { status: 'REQUESTED' } }) });
      reachedCreate();
    });
  };
  const app = createApp({
    VTL_REAL_AUTH_HOST: 'auth.unit.invalid', VTL_REAL_REGION: 'na', VTL_REAL_ENV_ID: 'env-reset',
    VTL_REAL_WORKER_CLIENT_ID: 'worker-reset', VTL_REAL_WORKER_CLIENT_SECRET: 'secret-reset',
    VTL_REAL_USER_ID: 'user-reset-chat', VTL_REAL_POLICY_ID: 'policy-reset',
  }, { fetchImpl: fetchStub });
  const headers = { ...writeHeaders(), 'x-workspace': 'reset-in-flight' };
  // Install the stub before the first request creates this workspace's captured transport.
  // The configurable auth host is reserved; the region-derived API hostname is only a stub key.
  await request(app).post('/api/mode').set(headers).send({ source: 'mock' });
  await request(app).post('/api/mode').set(headers).send({ source: 'real' });
  const retired = new Promise((resolve, reject) => {
    request(app).post('/api/chat').set(headers).send({ text: 'Run the callback flow for Jordan Avery' }).end((error, response) => {
      if (error) reject(error); else resolve(response);
    });
  });
  t.after(() => { finishCreate?.(); });
  try {
    await createReached;
    assert.equal(typeof finishCreate, 'function');
    assert.equal((await request(app).post('/api/reset').set(headers).send({})).status, 200);
    finishCreate();
    const response = await retired;
    assert.equal(response.status, 409, JSON.stringify(response.body));
    assert.deepEqual(response.body, { error: 'run-reset', message: 'Reset retired this request. No state was changed; start a new verification.' });
  } finally {
    finishCreate?.();
    await retired.catch(() => {});
  }
  assert.equal((await request(app).get('/api/workflow/requests').set(headers)).body.runs.length, 0);
  assert.equal((await request(app).get('/api/runs/events').set(headers)).body.events.length, 0);
  assert.equal((await request(app).get('/api/webverify/transactions').set(headers)).body.transactions.length, 0);
  const callback = await request(app).get('/api/workflow/callback').set('x-verification-ref', correlationRef);
  assert.equal(callback.status, 404);
  assert.equal(callback.body.error, 'uncorrelated_callback');
});

for (const operation of ['create', 'poll', 'callback']) {
  test(`Reset during a ${operation} HTTP operation returns 409 run-reset, never success`, { timeout: 5000 }, async (t) => {
    let finishCreate;
    let finishGet;
    let reachCreate;
    let reachGet;
    const creating = new Promise((resolve) => { reachCreate = resolve; });
    const getting = new Promise((resolve) => { reachGet = resolve; });
    t.after(() => { finishCreate?.(); finishGet?.(); });
    const app = createApp({
      MODE: 'real', VTL_REAL_REGION: 'na', VTL_REAL_AUTH_HOST: 'auth.unit.invalid', VTL_REAL_ENV_ID: 'env-http-reset',
      VTL_REAL_WORKER_CLIENT_ID: 'worker-http-reset', VTL_REAL_WORKER_CLIENT_SECRET: 'secret-http-reset',
      VTL_REAL_USER_ID: 'user-http-reset', VTL_REAL_POLICY_ID: 'policy-http-reset',
    }, { fetchImpl: async (url) => {
      const text = String(url);
      if (text.endsWith('/as/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'redacted-http-reset-token' }) };
      if (text.endsWith('/verifyTransactions')) return new Promise((resolve) => {
        reachCreate();
        finishCreate = () => resolve({ ok: true, status: 201, text: async () => JSON.stringify({ id: 'tx-http-reset', transactionStatus: { status: 'REQUESTED' } }) });
      });
      return new Promise((resolve) => {
        reachGet();
        finishGet = () => resolve({ ok: true, status: 200, text: async () => JSON.stringify({ id: 'tx-http-reset', transactionStatus: { status: 'SUCCESS' } }) });
      });
    } });
    const headers = { ...writeHeaders(), 'x-workspace': `reset-${operation}` };
    const started = await request(app).post('/api/workflow/requests').set(headers)
      .send({ userId: 'user-http-reset', pollMode: operation === 'callback' ? 'callback' : 'poll' });
    const runId = started.body.run.id;
    if (operation === 'create') {
      const pending = request(app).post(`/api/workflow/requests/${runId}/create-verification`).set(headers).send({}).then((response) => response);
      await creating;
      assert.equal(typeof finishCreate, 'function');
      assert.equal((await request(app).post('/api/reset').set(headers).send({})).status, 200);
      finishCreate();
      const retired = await pending;
      assert.equal(retired.status, 409);
      assert.equal(retired.body.error, 'run-reset');
      return;
    }
    const created = request(app).post(`/api/workflow/requests/${runId}/create-verification`).set(headers).send({}).then((response) => response);
    await creating;
    assert.equal(typeof finishCreate, 'function');
    finishCreate();
    assert.equal((await created).status, 201);
    const endpoint = operation === 'poll' ? `/api/workflow/requests/${runId}/poll` : '/api/workflow/callback';
    let pending = request(app).post(endpoint).set(headers).send({});
    if (operation === 'callback') pending = request(app).get(endpoint).set('x-verification-ref', started.body.run.verificationRef);
    pending = pending.then((response) => response);
    await getting;
    assert.equal(typeof finishGet, 'function');
    assert.equal((await request(app).post('/api/reset').set(headers).send({})).status, 200);
    finishGet();
    const retired = await pending;
    assert.equal(retired.status, 409);
    assert.equal(retired.body.error, 'run-reset');
    assert.deepEqual((await request(app).get('/api/runs/events').set(headers)).body.events, []);
  });
}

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
