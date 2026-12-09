// Real-mode Console proof stays on the real transport branch. No network or tenant is used:
// every request and response comes from this stub, and all URLs are asserted before answering.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealTransport } from '../src/realTransport.js';
import { createApp } from '../src/app.js';
import request from 'supertest';

const ENV = {
  VTL_REAL_REGION: 'na',
  VTL_REAL_AUTH_HOST: 'auth.unit.invalid',
  VTL_REAL_ENV_ID: 'env-unit',
  VTL_REAL_WORKER_CLIENT_ID: 'worker-unit',
  VTL_REAL_WORKER_CLIENT_SECRET: 'secret-never-printed',
};

test('stubbed Real mode creates and retrieves the same raw Verify transaction', async () => {
  const calls = [];
  const createResponse = { id: 'tx-stub', status: 'REQUESTED', webVerificationUrl: 'https://webverify.unit.invalid/stub-session' };
  const retrieveResponse = { id: 'tx-stub', status: 'SUCCESS' };
  const fetchStub = async (url, init) => {
    const text = String(url);
    calls.push({ url: text, init });
    if (text === 'https://auth.unit.invalid/env-unit/as/token') {
      assert.equal(init.method, 'POST');
      return { ok: true, status: 200, json: async () => ({ access_token: 'stub-access-token' }), text: async () => '' };
    }
    const base = 'https://api.pingone.com/v1/environments/env-unit/users/user-stub/verifyTransactions';
    assert.ok(text === base || text === `${base}/tx-stub`, `unexpected outbound URL: ${text}`);
    assert.equal(init.headers.authorization, 'Bearer stub-access-token');
    const body = text === base ? createResponse : retrieveResponse;
    return { ok: true, status: text === base ? 201 : 200, text: async () => JSON.stringify(body) };
  };
  const real = createRealTransport(ENV, fetchStub);
  const created = await real.createTransaction({ envId: ENV.VTL_REAL_ENV_ID, userId: 'user-stub', body: { policy: 'idv-stub' } });
  const retrieved = await real.getTransaction({ envId: ENV.VTL_REAL_ENV_ID, userId: 'user-stub', transactionId: created.body.id });

  assert.equal(created.status, 201);
  assert.equal(created.body.webVerificationUrl, createResponse.webVerificationUrl);
  assert.deepEqual(retrieved.body, retrieveResponse);
  assert.equal(calls.length, 3, 'one token request, one create and one GET; no simulator branch');
});

test('stubbed Real transport reports an upstream failure as named evidence, not a successful mock run', async () => {
  const fetchStub = async () => { throw new Error('stub network blocked'); };
  const real = createRealTransport(ENV, fetchStub);
  const created = await real.createTransaction({ userId: 'user-stub', body: {} });
  assert.equal(created.status, 502);
  assert.equal(created.body.error, 'upstream-unreachable');
  assert.equal(created.body.id, undefined);
});

test('stubbed Real chat reports two operations, raw evidence and no invented person activity', async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
  const urls = [];
  let transactionSequence = 0;
  let retrieveFails = false;
  let retrieveCount = 0;
  const createResponse = () => ({ id: `tx-stub-${transactionSequence}`, transactionStatus: { status: 'REQUESTED' }, webVerificationUrl: `https://webverify.unit.invalid/stub-session-${transactionSequence}` });
  const retrieveResponse = { id: 'tx-stub-1', transactionStatus: { status: 'SUCCESS' }, webVerificationUrl: 'https://webverify.unit.invalid/stub-session-1' };
  globalThis.fetch = async (url, init) => {
    const text = String(url);
    urls.push(text);
    if (text.endsWith('/as/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'redacted-stub-token' }), text: async () => JSON.stringify({ access_token: 'redacted-stub-token' }) };
    }
    assert.ok(/^https:\/\/api\.pingone\.com\/v1\/environments\/env-stub\/users\/user-stub\/verifyTransactions(?:\/tx-stub-\d+)?$/.test(text));
    const create = text.endsWith('verifyTransactions');
    assert.equal(init.method, create ? 'POST' : 'GET');
    if (create) {
      transactionSequence += 1;
      assert.deepEqual(JSON.parse(init.body).verifyPolicy, { id: 'policy-stub' });
      const body = createResponse();
      return { ok: true, status: 201, text: async () => JSON.stringify(body) };
    }
    if (retrieveFails) return { ok: false, status: 502, text: async () => JSON.stringify({ error: 'upstream-unreachable', message: 'Stub retrieve failed' }) };
    retrieveCount += 1;
    const body = retrieveCount === 1 ? { ...retrieveResponse, transactionStatus: { status: 'REQUESTED' } } : retrieveResponse;
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  const app = createApp({
    VTL_REAL_REGION: 'na', VTL_REAL_AUTH_HOST: 'auth.unit.invalid', VTL_REAL_ENV_ID: 'env-stub',
    VTL_REAL_WORKER_CLIENT_ID: 'worker-unit', VTL_REAL_WORKER_CLIENT_SECRET: 'secret-never-printed',
    VTL_REAL_USER_ID: 'user-stub', VTL_REAL_POLICY_ID: 'policy-stub',
  });
  const headers = { origin: 'http://127.0.0.1:7849', 'sec-fetch-site': 'same-origin' };
  assert.equal((await request(app).post('/api/mode').set(headers).send({ source: 'real' })).status, 200);
  const response = await request(app).post('/api/chat').set(headers).send({ text: 'Verify Jordan Avery with a poll' });
  assert.equal(response.status, 200);
  const titles = response.body.hops.map((hop) => hop.title);
  assert.deepEqual(titles, ['Start the workflow run', 'Create the Verify transaction', 'Retrieve the transaction']);
  assert.equal(response.body.hops.some((hop) => /person starts Web Verify/.test(hop.title)), false);
  assert.equal(response.body.hops.every((hop) => hop.mock === false), true);
  const create = response.body.hops.find((hop) => hop.title === 'Create the Verify transaction');
  const retrieve = response.body.hops.find((hop) => hop.title === 'Retrieve the transaction');
  assert.equal(create.hopDetail.request.method, 'POST');
  assert.deepEqual(create.hopDetail.response, createResponse());
  assert.equal(retrieve.hopDetail.request.method, 'GET');
  assert.deepEqual(retrieve.hopDetail.response, { ...retrieveResponse, transactionStatus: { status: 'REQUESTED' } });
  assert.equal(response.body.reply.outcome, 'HOLD');
  assert.match(response.body.reply.text, /has not completed Web Verify yet/);
  assert.equal(urls.length, 3, 'one token request, one create, one retrieve; no simulator awaits or polls');
  const noRun = await request(app).post('/api/chat').set(headers).send({ text: 'poll again' });
  assert.equal(noRun.body.readOnly, true);
  assert.equal(noRun.body.hops.length, 0);
  assert.equal(urls.length, 3, 'no continuation reference means no Verify operation');
  const wrongRun = await request(app).post('/api/chat').set(headers).send({ text: 'poll again', runId: 'run_0000000000000000' });
  assert.equal(wrongRun.body.readOnly, true);
  assert.equal(urls.length, 3, 'a foreign continuation reference performs no Verify operation');
  const again = await request(app).post('/api/chat').set(headers).send({ text: 'poll again', runId: response.body.runId });
  assert.equal(again.status, 200);
  assert.equal(again.body.runId, response.body.runId);
  assert.equal(again.body.transactionId, 'tx-stub-1');
  assert.equal(again.body.reply.outcome, 'PERMIT');
  assert.equal(again.body.hops.length, 2, 'a continuation shows its GET and result, not a second create');
  assert.equal(urls.filter((url) => url.endsWith('/verifyTransactions')).length, 1, 'poll again never creates another transaction');
  retrieveFails = true;
  const failed = await request(app).post('/api/chat').set(headers).send({ text: 'Verify Jordan Avery with a poll' });
  assert.equal(failed.body.reply.outcome, 'ERROR');
  assert.match(failed.body.reply.text, /retrieve failed \(502\).*No verification result is established/);
  assert.doesNotMatch(failed.body.reply.text, /transaction is open/);
  const failedRetrieve = failed.body.hops.at(-1);
  assert.equal(failedRetrieve.verdict, 'deny');
  assert.equal(failedRetrieve.request.method, 'GET');
  assert.match(failedRetrieve.request.url, /\/verifyTransactions\/tx-stub-2$/);
  assert.deepEqual(failedRetrieve.response, { httpStatus: 502, error: 'upstream-unreachable', message: 'Stub retrieve failed' });
  assert.equal(failedRetrieve.hopDetail.request.method, 'GET');
  assert.deepEqual(failedRetrieve.hopDetail.response, failedRetrieve.response);
  retrieveFails = false;
  const retried = await request(app).post('/api/chat').set(headers).send({ text: 'poll again', runId: failed.body.runId });
  assert.equal(retried.status, 200, 'an ERROR result is a retryable conversation, not a Reset');
  assert.equal(retried.body.runId, failed.body.runId);
  assert.equal(retried.body.reply.outcome, 'PERMIT');
  const callback = await request(app).post('/api/chat').set(headers).send({ text: 'run the callback flow for Jordan Avery' });
  assert.equal(callback.body.reply.outcome, 'HOLD');
  assert.match(callback.body.reply.text, /PingOne must send the completion callback/);
  assert.equal(callback.body.hops.some((hop) => hop.title === 'Resolve the reference' || hop.title === 'Retrieve the transaction'), false);
  assert.equal(callback.body.hops.some((hop) => /person (starts|finishes) Web Verify/.test(hop.title)), false);
  assert.equal(urls.filter((url) => url.endsWith('/verifyTransactions')).length, 3, 'only the three chat starts created transactions');
  assert.equal(urls.filter((url) => /\/verifyTransactions\/tx-stub-\d+$/.test(url)).length, 4, 'the initial, repeat, failed-start, and failed-run retries called GET');
  const serialized = JSON.stringify(response.body);
  assert.equal(serialized.includes('secret-never-printed'), false);
  assert.equal(serialized.includes('redacted-stub-token'), false);
  const transactions = await request(app).get('/api/webverify/transactions');
  assert.deepEqual(transactions.body.transactions, [], 'the person is not simulated in Real mode');
});
