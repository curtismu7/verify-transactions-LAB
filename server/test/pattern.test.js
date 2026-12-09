// Core pattern tests: state machine, the two operations, poll vs callback, and the contract
// negatives (callback is a signal not a result; uncorrelated callback; expiry silences callback).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulator, SCENARIOS, TERMINAL } from '../src/verifySim.js';
import { createWorkflowEngine } from '../src/workflow.js';

function fixedClock() {
  let t = 1_700_000_000_000;
  return { now: () => t, advance: (ms) => { t += Number(ms) || 0; return t; }, reset: () => { t = 1_700_000_000_000; } };
}

function buildLab() {
  const events = [];
  const clock = fixedClock();
  const sim = createSimulator({ clock, onEvent: (e) => events.push(e) });
  const engine = createWorkflowEngine({
    clock,
    envId: 'env-lab',
    callbackUrl: 'http://127.0.0.1:7849/api/workflow/callback',
    onEvent: (e) => events.push(e),
    verifyClient: {
      async createTransaction(args) { const r = sim.createTransaction(args); return { ...r, raw: {} }; },
      async getTransaction(args) { const r = sim.getTransaction(args); return { ...r, raw: {} }; },
    },
  });
  return { sim, engine, events, clock };
}

// Drive the person's Web Verify session straight to the end in one call.
function complete(sim, id) { return sim.advance({ transactionId: id, step: 9 }); }

test('create returns the article shape: id, REQUESTED, qrUrl, webVerificationUrl, expiresAt', () => {
  const { sim } = buildLab();
  const res = sim.createTransaction({ envId: 'env-lab', userId: 'user-1', body: { sendNotification: { email: 'u@example.invalid' } } });
  assert.equal(res.status, 201);
  assert.equal(res.body.transactionStatus.status, 'REQUESTED');
  assert.ok(res.body.id);
  assert.ok(res.body.qrUrl.startsWith('https://'));
  assert.ok(res.body.webVerificationUrl.startsWith('https://'));
  assert.ok(res.body.expiresAt);
});

test('state machine walks REQUESTED -> INITIATED -> IN_PROGRESS -> SUCCESS', () => {
  const { sim } = buildLab();
  const { body } = sim.createTransaction({ envId: 'e', userId: 'u', body: { sendNotification: { email: 'u@example.invalid' } } });
  const a = sim.advance({ transactionId: body.id });
  assert.equal(a.status, 'INITIATED');
  const b = sim.advance({ transactionId: body.id });
  assert.equal(b.status, 'IN_PROGRESS');
  const c = sim.advance({ transactionId: body.id });
  assert.equal(c.status, 'SUCCESS');
  assert.equal(c.changed, true);
});

test('terminal states are final: advance after terminal changes nothing', () => {
  const { sim } = buildLab();
  const { body } = sim.createTransaction({ envId: 'e', userId: 'u', body: { sendNotification: { email: 'u@example.invalid' } } });
  complete(sim, body.id);
  assert.equal(sim.getTransaction({ envId: 'e', userId: 'u', transactionId: body.id }).body.transactionStatus.status, 'SUCCESS');
  const again = sim.advance({ transactionId: body.id });
  assert.equal(again.changed, false);
});

test('FAIL scenario ends FAIL', () => {
  const { sim } = buildLab();
  const { body } = sim.createTransaction({ envId: 'e', userId: 'u', body: { sendNotification: { email: 'u@example.invalid' } } });
  sim.setScenario({ transactionId: body.id, scenario: 'fail' });
  const r = complete(sim, body.id);
  assert.equal(r.status, 'FAIL');
});

test('full poll cycle: run completes with the transaction GET as the result source', async () => {
  const { sim, engine } = buildLab();
  const run = engine.startRun({ userId: 'user-1', displayName: 'Jamie Rivera', policyId: 'pol-idv-standard', pollMode: 'poll' });
  const created = await engine.createVerification(run.id);
  assert.equal(created.status, 201);
  const txId = engine.getRun(run.id).transactionId;

  // The person finishes Web Verify.
  complete(sim, txId);

  // The workflow polls and finds SUCCESS.
  const polled = await engine.retrieveTransaction(run.id, { via: 'poll' });
  assert.equal(polled.body.transactionStatus.status, 'SUCCESS');
  const after = engine.getRun(run.id);
  assert.equal(after.state, 'APPROVED');
  assert.equal(after.outcome, 'verification-succeeded');
  assert.equal(after.lastStatus, 'SUCCESS');
});

test('full callback cycle: signal arrives with ref only; engine correlates, GETs, completes', async () => {
  const { sim, engine, events } = buildLab();
  const run = engine.startRun({ userId: 'user-2', displayName: 'Ash Noor', pollMode: 'callback' });
  await engine.createVerification(run.id);
  const stored = engine.getRun(run.id);
  assert.ok(stored.transactionId);
  assert.ok(stored.verificationRef.startsWith('ref_'));

  // The person finishes Web Verify; the simulator emits the callback event.
  complete(sim, stored.transactionId);
  const sent = events.find((e) => e.kind === 'callback-sent');
  assert.ok(sent, 'simulator should emit callback-sent');
  assert.equal(sent.headers['x-verification-ref'], stored.verificationRef);

  // The callback arrives at the engine (signal only).
  const handled = await engine.handleCallback({ headers: { 'x-verification-ref': stored.verificationRef } });
  assert.equal(handled.status, 200);
  assert.equal(handled.body.transactionStatus.status, 'SUCCESS');
  const after = engine.getRun(run.id);
  assert.equal(after.state, 'APPROVED');
  assert.equal(after.callbackReceived, true);
  assert.equal(after.pollCount, 0, 'callback mode does not poll');
});

test('CONTRACT: the callback carries no transaction id and no status — it is a signal, not the result', async () => {
  const { sim, engine } = buildLab();
  const run = engine.startRun({ userId: 'user-3', pollMode: 'callback' });
  await engine.createVerification(run.id);
  const txId = engine.getRun(run.id).transactionId;
  complete(sim, txId);

  const req = sim.buildCallbackRequest(txId);
  assert.ok(req, 'callback armed');
  assert.equal(req.method, 'GET');
  assert.ok(req.headers['x-verification-ref'], 'correlation reference present');
  // The signal must not carry the outcome:
  assert.equal(req.body, undefined, 'a GET carries no body');
  const headerNames = Object.keys(req.headers).map((k) => k.toLowerCase());
  assert.ok(!headerNames.some((h) => h.includes('transaction') || h.includes('status')), `callback headers must not name a transaction or status; got ${headerNames.join(',')}`);
  // And the engine never treats arrival as outcome: before any GET the run is still awaiting.
  const before = engine.getRun(run.id);
  assert.equal(before.state, 'AWAITING_VERIFICATION');
});

test('uncorrelated callback (wrong ref) is refused 404 and changes no state', async () => {
  const { sim, engine, events } = buildLab();
  const run = engine.startRun({ userId: 'user-4', pollMode: 'callback' });
  await engine.createVerification(run.id);
  const txId = engine.getRun(run.id).transactionId;
  sim.setScenario({ transactionId: txId, scenario: 'uncorrelated' });
  complete(sim, txId);

  // The simulator mangled the reference (scenario): the engine cannot correlate.
  const sent = events.find((e) => e.kind === 'callback-sent' && e.mangled);
  assert.ok(sent, 'mangled callback sent');
  assert.notEqual(sent.headers['x-verification-ref'], engine.getRun(run.id).verificationRef);

  const handled = await engine.handleCallback({ headers: { 'x-verification-ref': sent.headers['x-verification-ref'] } });
  assert.equal(handled.status, 404);
  assert.equal(handled.body.error, 'uncorrelated_callback');
  assert.equal(engine.getRun(run.id).state, 'AWAITING_VERIFICATION', 'no state change from an uncorrelated callback');
  assert.ok(events.some((e) => e.kind === 'callback-uncorrelated'));
});

test('EXPIRED: past expiresAt the transaction expires, no callback fires, poll names it', async () => {
  const { sim, engine, clock, events } = buildLab();
  const run = engine.startRun({ userId: 'user-5', pollMode: 'callback' }); // callback armed on purpose
  await engine.createVerification(run.id);
  const txId = engine.getRun(run.id).transactionId;

  clock.advance(6 * 60_000); // past the 5-minute expiry, demo time
  const got = sim.getTransaction({ envId: 'env-lab', userId: 'user-5', transactionId: txId });
  assert.equal(got.body.transactionStatus.status, 'EXPIRED');

  // Nobody was told: no callback event of any kind.
  assert.ok(!events.some((e) => e.kind === 'callback-sent'), 'expiry must not fire the callback');
  assert.ok(events.some((e) => e.kind === 'transaction-expired'));

  // The workflow learns it only by asking (its poll/expiry check).
  const polled = await engine.retrieveTransaction(run.id, { via: 'poll' });
  assert.equal(polled.body.transactionStatus.status, 'EXPIRED');
  assert.equal(engine.getRun(run.id).state, 'EXPIRED');
  assert.equal(engine.getRun(run.id).outcome, 'verification-expired');
});

test('duplicate callback deliveries are idempotent and never regress a terminal run', async () => {
  const { sim, engine } = buildLab();
  const run = engine.startRun({ userId: 'user-6', pollMode: 'callback' });
  await engine.createVerification(run.id);
  const txId = engine.getRun(run.id).transactionId;
  complete(sim, txId);
  const ref = engine.getRun(run.id).verificationRef;

  const first = await engine.handleCallback({ headers: { 'x-verification-ref': ref } });
  const second = await engine.handleCallback({ headers: { 'x-verification-ref': ref } });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const runAfter = engine.getRun(run.id);
  assert.equal(runAfter.state, 'APPROVED');
  assert.equal(runAfter.callbackDeliveries, 2, 'both deliveries logged');
  assert.equal(runAfter.pollCount, 0);
});

test('Reset during create rejects the late result and cannot write the retired run', async () => {
  const clock = fixedClock();
  let finishCreate;
  const events = [];
  const engine = createWorkflowEngine({
    clock,
    onEvent: (event) => events.push(event),
    verifyClient: {
      createTransaction: () => new Promise((resolve) => {
        finishCreate = () => resolve({ status: 201, body: { id: 'tx-retired', transactionStatus: { status: 'REQUESTED' } } });
      }),
      async getTransaction() { throw new Error('not used'); },
    },
  });
  const run = engine.startRun({ userId: 'user-reset-create', pollMode: 'poll' });
  const creating = engine.createVerification(run.id);
  engine.reset();
  finishCreate();
  const created = await creating;
  assert.equal(created.status, 409);
  assert.equal(created.body.error, 'run-reset');
  assert.equal(engine.listRuns().length, 0);
  assert.equal(events.filter((event) => event.kind === 'transaction-created').length, 0);
  assert.equal(run.transactionId, null);
  assert.equal(run.result, null);
});

test('Reset during retrieve rejects the late result and cannot complete the retired run', async () => {
  const clock = fixedClock();
  const events = [];
  let finishGet;
  const engine = createWorkflowEngine({
    clock,
    onEvent: (event) => events.push(event),
    verifyClient: {
      async createTransaction() { return { status: 201, body: { id: 'tx-reset-get', transactionStatus: { status: 'REQUESTED' } } }; },
      getTransaction: () => new Promise((resolve) => {
        finishGet = () => resolve({ status: 200, body: { id: 'tx-reset-get', transactionStatus: { status: 'SUCCESS' } } });
      }),
    },
  });
  const run = engine.startRun({ userId: 'user-reset-get', pollMode: 'poll' });
  await engine.createVerification(run.id);
  const retrieving = engine.retrieveTransaction(run.id);
  engine.reset();
  finishGet();
  const retrieved = await retrieving;
  assert.equal(retrieved.status, 409);
  assert.equal(retrieved.body.error, 'run-reset');
  assert.equal(engine.listRuns().length, 0);
  assert.equal(run.pollCount, 0);
  assert.equal(run.state, 'AWAITING_VERIFICATION');
  assert.equal(run.result.label, 'Verify transaction created', 'the earlier create is unchanged, not completed by the retired GET');
  assert.equal(run.lastStatus, null);
  assert.equal(run.outcome, null);
  assert.equal(events.filter((event) => event.kind === 'verification-succeeded').length, 0);
  assert.equal(events.filter((event) => event.kind === 'transaction-retrieved').length, 0);
});

test('a failed callback GET is not recorded as a received callback', async () => {
  const clock = fixedClock();
  const events = [];
  const engine = createWorkflowEngine({
    clock,
    onEvent: (event) => events.push(event),
    verifyClient: {
      async createTransaction() { return { status: 201, body: { id: 'tx-callback-failed', transactionStatus: { status: 'REQUESTED' } } }; },
      async getTransaction() { return { status: 502, body: { error: 'upstream-unreachable' } }; },
    },
  });
  const run = engine.startRun({ userId: 'user-failed-callback-get', pollMode: 'callback' });
  await engine.createVerification(run.id);
  const handled = await engine.handleCallback({ headers: { 'x-verification-ref': run.verificationRef } });
  assert.equal(handled.status, 502);
  assert.equal(run.callbackReceived, false);
  assert.equal(run.callbackDeliveries, 0);
  assert.equal(events.filter((event) => event.kind === 'callback-received').length, 0);
});

test('create without sendNotification is refused (the person must be reachable)', () => {
  const { sim } = buildLab();
  const res = sim.createTransaction({ envId: 'e', userId: 'u', body: {} });
  assert.equal(res.status, 400);
});

test('EXPIRED via the Web Verify path: abandon + clock, callback armed and silent, poll names it', async () => {
  const { sim, engine, clock, events } = buildLab();
  const run = engine.startRun({ userId: 'user-5b', pollMode: 'callback' });
  await engine.createVerification(run.id);
  const txId = engine.getRun(run.id).transactionId;

  // The person opens Web Verify, then abandons: the session ends WITHOUT a terminal state.
  sim.setScenario({ transactionId: txId, scenario: 'expire' });
  const r = sim.advance({ transactionId: txId, step: 9 });
  assert.equal(r.note, 'abandoned');
  const before = sim.getTransaction({ envId: 'env-lab', userId: 'user-5b', transactionId: txId });
  assert.ok(['REQUESTED', 'INITIATED', 'IN_PROGRESS'].includes(before.body.transactionStatus.status));

  // Time passes the expiry: the transaction expires on the next read.
  clock.advance(6 * 60_000);
  const got = sim.getTransaction({ envId: 'env-lab', userId: 'user-5b', transactionId: txId });
  assert.equal(got.body.transactionStatus.status, 'EXPIRED');

  // Nobody was told — the callback stays silent even though one was armed.
  assert.ok(!events.some((e) => e.kind === 'callback-sent'), 'expiry must not fire the callback');
  assert.ok(events.some((e) => e.kind === 'webverify-abandoned'));

  // The workflow learns it only by asking.
  const polled = await engine.retrieveTransaction(run.id, { via: 'poll' });
  assert.equal(polled.body.transactionStatus.status, 'EXPIRED');
  assert.equal(engine.getRun(run.id).state, 'EXPIRED');
  assert.equal(engine.getRun(run.id).outcome, 'verification-expired');
});

test('FAIL drives the run to a named rejected outcome (not just a simulator status)', async () => {
  const { sim, engine } = buildLab();
  const run = engine.startRun({ userId: 'user-8', displayName: 'Kim Vale', pollMode: 'poll' });
  await engine.createVerification(run.id);
  const txId = engine.getRun(run.id).transactionId;
  sim.setScenario({ transactionId: txId, scenario: 'fail' });
  complete(sim, txId);
  const polled = await engine.retrieveTransaction(run.id, { via: 'poll' });
  assert.equal(polled.body.transactionStatus.status, 'FAIL');
  const after = engine.getRun(run.id);
  assert.equal(after.state, 'REJECTED');
  assert.equal(after.outcome, 'verification-failed');
  assert.equal(after.lastStatus, 'FAIL');
});

test('the callback correlates across workspaces: run in ws "presenter", callback without a workspace header', async () => {
  const { sim, engine } = buildLab();
  const run = engine.startRun({ userId: 'user-9', pollMode: 'callback' });
  await engine.createVerification(run.id);
  const txId = engine.getRun(run.id).transactionId;
  complete(sim, txId);
  // The engine's handleCallback is workspace-blind by design (the ref index lives inside the
  // engine of the workspace that owns the run); the HTTP layer resolves the ref to the right
  // workspace. This contract test pins the engine side: a ref from a run answers 200 even when
  // the caller passes no workspace hint. The app-level cross-workspace test lives in api.test.js.
  const handled = await engine.handleCallback({ headers: { 'x-verification-ref': engine.getRun(run.id).verificationRef } });
  assert.equal(handled.status, 200);
  assert.equal(handled.body.transactionStatus.status, 'SUCCESS');
});

test('no callback is sent without an armed callback (poll mode)', () => {
  const { sim, engine, events } = buildLab();
  const run = engine.startRun({ userId: 'user-7', pollMode: 'poll' });
  // Engine in poll mode sends no callback object in the create body.
  const runRecord = engine.getRun(run.id);
  assert.equal(runRecord.pollMode, 'poll');
  complete(sim, 'nope'); // unknown id: harmless
  assert.ok(!events.some((e) => e.kind === 'callback-sent'));
  assert.ok(TERMINAL.has('SUCCESS') && TERMINAL.has('FAIL') && TERMINAL.has('EXPIRED'));
  // "expire" is not an outcome: the person abandons and the clock expires the transaction.
  assert.equal(SCENARIOS.expire.outcome, null);
});
