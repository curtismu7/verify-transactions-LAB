// The calling application's workflow engine (the "no integration tax" side of the article).
// Pure module: no HTTP, no sockets. It owns a business process ("high-value account change needs
// identity verification first"), calls the two Verify operations through an injected Verify
// client, and resolves the outcome ONLY from the transaction GET — never from the callback,
// which is a completion signal it must correlate through its own reference.
import crypto from 'node:crypto';

export const RUN_STATES = ['AWAITING_VERIFICATION', 'APPROVED', 'REJECTED', 'EXPIRED', 'ERROR'];

function newId(prefix) { return `${prefix}_${crypto.randomBytes(8).toString('hex')}`; }

function hash(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}

export function createWorkflowEngine({ verifyClient, clock, onEvent = () => {}, envId = 'env-lab', callbackUrl, real = () => false }) {
  const runs = new Map(); // runId -> run
  const refIndex = new Map(); // verificationRef -> runId (one active run per ref)
  let generation = 0;

  function logEvent(kind, data) { onEvent({ at: new Date(clock.now()).toISOString(), kind, ...data }); }
  function retired() {
    return { status: 409, body: { error: 'run-reset', message: 'Reset retired this run while its Verify operation was in flight. No state was changed.' } };
  }

  return {
    /** Start a workflow run: the business request that needs verification. */
    startRun({ userId, displayName, policyId, notify, pollMode }) {
      const ref = `ref_${crypto.randomBytes(12).toString('hex')}`;
      const run = {
        id: newId('run'),
        userId: String(userId || '').slice(0, 128),
        displayName: String(displayName || '').slice(0, 200),
        policyId: policyId || null,
        notify: notify === false ? false : true,
        pollMode: pollMode === 'callback' ? 'callback' : 'poll',
        verificationRef: ref,
        state: 'AWAITING_VERIFICATION',
        transactionId: null,
        outcome: null,
        callbackReceived: false,
        callbackDeliveries: 0,
        pollCount: 0,
        createdAt: new Date(clock.now()).toISOString(),
        updatedAt: new Date(clock.now()).toISOString(),
        lastStatus: null,
        result: null,
      };
      runs.set(run.id, run);
      refIndex.set(ref, run.id);
      logEvent('run-started', { runId: run.id, userId: run.userId, pollMode: run.pollMode, verificationRef: ref });
      return run;
    },

    /**
     * The first of the two operations: create the Verify transaction (article Step 1).
     * Sends verifyPolicy + sendNotification, and — callback mode only — the callback object
     * carrying the app's correlation reference in its headers.
     */
    async createVerification(runId) {
      const run = runs.get(runId);
      if (!run) return { status: 404, body: { error: 'not_found', message: 'No such workflow run.' } };
      if (run.transactionId) return { status: 409, body: { error: 'already_created', message: 'This run already created a Verify transaction.' } };
      const generationAtStart = generation;
      const body = {
        verifyPolicy: run.policyId ? { id: run.policyId } : undefined,
        // Mock: a fabricated (clearly fake) contact so the simulator can show the notification hop.
        // Real: omit it — PingOne uses the real user's contact on file, and a fabricated phone/email
        // is refused 400 (found live 2026-12-05).
        sendNotification: run.notify
          ? (real()
            ? undefined
            : { phone: `+1-555-01${String(Math.abs(hash(run.userId)) % 90 + 10)}`, email: `${run.userId}@example.invalid` })
          : undefined,
      };
      if (run.pollMode === 'callback') {
        // Article Step 2, Option 2: the app's reference travels in callback.headers.
        body.callback = { url: callbackUrl, headers: { 'x-verification-ref': run.verificationRef } };
      }
      const res = await verifyClient.createTransaction({ envId, userId: run.userId, body });
      // Reset cannot recall an upstream operation, but its late answer must not restore retired
      // runs, correlation refs or evidence. The caller receives only the no-state-change error.
      if (generation !== generationAtStart || runs.get(runId) !== run) return retired();
      if (res.status !== 201) {
        logEvent('create-verification-failed', { runId: run.id, status: res.status });
        return res;
      }
      run.transactionId = res.body.id;
      run.updatedAt = new Date(clock.now()).toISOString();
      run.result = {
        at: new Date(clock.now()).toISOString(),
        traceparent: res.traceparent || null,
        label: 'Verify transaction created',
        request: { method: 'POST', url: `/v1/environments/${envId}/users/${run.userId}/verifyTransactions`, body },
        response: res.body,
      };
      logEvent('transaction-created', { runId: run.id, transactionId: run.transactionId });
      return res;
    },

    /**
     * The second of the two operations: GET the transaction (article Step 2). This is the ONLY
     * place an outcome comes from. Poll mode calls it on the tick; callback mode calls it after
     * resolving the reference.
     */
    async retrieveTransaction(runId, { via = 'poll' } = {}) {
      const run = runs.get(runId);
      if (!run) return { status: 404, body: { error: 'not_found', message: 'No such workflow run.' } };
      if (!run.transactionId) return { status: 409, body: { error: 'no_transaction', message: 'Create the Verify transaction first.' } };
      const generationAtStart = generation;
      const res = await verifyClient.getTransaction({ envId, userId: run.userId, transactionId: run.transactionId });
      if (generation !== generationAtStart || runs.get(runId) !== run) return retired();
      if (via === 'poll') run.pollCount += 1;
      run.updatedAt = new Date(clock.now()).toISOString();
      if (res.status === 200) {
        const status = res.body?.transactionStatus?.status;
        run.lastStatus = status;
        if (status === 'SUCCESS') {
          run.state = 'APPROVED'; run.outcome = 'verification-succeeded';
          logEvent('verification-succeeded', { runId: run.id, transactionId: run.transactionId, via });
        } else if (status === 'FAIL') {
          run.state = 'REJECTED'; run.outcome = 'verification-failed';
          logEvent('verification-failed', { runId: run.id, transactionId: run.transactionId, via });
        } else if (status === 'EXPIRED') {
          run.state = 'EXPIRED'; run.outcome = 'verification-expired';
          logEvent('verification-expired', { runId: run.id, transactionId: run.transactionId, via });
        }
        run.result = {
          at: new Date(clock.now()).toISOString(),
          traceparent: res.traceparent || null,
          label: `Verify transaction ${via === 'poll' ? 'polled' : 'retrieved after callback'}`,
          request: { method: 'GET', url: `/v1/environments/${envId}/users/${run.userId}/verifyTransactions/${run.transactionId}` },
          response: res.body,
        };
        logEvent('transaction-retrieved', { runId: run.id, transactionId: run.transactionId, status, via, traceparent: res.traceparent || null });
      }
      return res;
    },

    /**
     * The completion callback receiver (article Step 2, Option 2). PingOne's callback is a
     * signal, not a result: no transaction id, no status — only the reference we sent.
     * Returns what the engine did, for the UI and tests.
     */
    async handleCallback({ headers }) {
      const generationAtStart = generation;
      const ref = String(headers?.['x-verification-ref'] || '');
      const runId = ref ? refIndex.get(ref) : null;
      if (!runId) {
        logEvent('callback-uncorrelated', { refGiven: ref ? `${ref.slice(0, 8)}…` : '(none)' });
        return { status: 404, body: { error: 'uncorrelated_callback', message: 'No workflow run matches this verification reference.' } };
      }
      const run = runs.get(runId);
      const handled = await this.retrieveTransaction(runId, { via: 'callback' });
      if (handled.body?.error === 'run-reset') return handled;
      if (generation !== generationAtStart || runs.get(runId) !== run) return retired();
      // An upstream refusal must not be marked or returned as a received callback.
      if (handled.status !== 200) return handled;
      run.callbackReceived = true;
      run.callbackDeliveries += 1; // duplicates stay idempotent: every result still comes from the GET
      logEvent('callback-received', { runId: run.id, ref: `${ref.slice(0, 8)}…`, delivery: run.callbackDeliveries });
      // The GET, never the signal, established the result; its raw operation is retained here.
      return handled;
    },

    getRun(runId) { return runs.get(runId) || null; },
    listRuns() { return [...runs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); },
    reset() { generation += 1; runs.clear(); refIndex.clear(); },
  };
}
