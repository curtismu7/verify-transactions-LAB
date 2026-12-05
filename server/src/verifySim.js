// The simulated PingOne Verify service. Pure module: no HTTP, no I/O — the app layer wraps it.
// It implements exactly the surface the article describes (and no more):
//   POST  /v1/environments/{envId}/users/{userId}/verifyTransactions   -> create
//   GET   /v1/environments/{envId}/users/{userId}/verifyTransactions/{transactionId} -> retrieve
// State machine: REQUESTED -> INITIATED -> IN_PROGRESS -> SUCCESS | FAIL, and EXPIRED when
// expiresAt passes without a terminal state. On the first entry into SUCCESS or FAIL the service
// makes its completion callback: a GET to the configured callback URL with the configured
// headers. It is a signal only: the payload carries NO transaction id and NO status. On expiry
// it fires nothing (article: "except when the transaction fails because it expired").
import crypto from 'node:crypto';

export const TERMINAL = new Set(['SUCCESS', 'FAIL', 'EXPIRED']);

export const STATES = ['REQUESTED', 'INITIATED', 'IN_PROGRESS', 'SUCCESS', 'FAIL', 'EXPIRED'];

// The demo's canned outcome for the person's Web Verify session (per scenario). "expire" is not
// an outcome: the person abandons, and the transaction expires by the clock with no callback.
export const SCENARIOS = {
  success: { id: 'success', label: 'Approve (evidence accepted)', outcome: 'SUCCESS' },
  fail: { id: 'fail', label: 'Fail (evidence mismatch)', outcome: 'FAIL' },
  expire: { id: 'expire', label: 'Abandon (transaction expires, no callback)', outcome: null },
  uncorrelated: { id: 'uncorrelated', label: 'Callback with a wrong reference', outcome: 'FAIL' },
};

export function defaultPolicies() {
  return [
    { id: 'pol-idv-standard', name: 'IDV Standard (document + selfie)', assuranceLevel: 'MEDIUM' },
    { id: 'pol-idv-plus', name: 'IDV Plus (document + selfie + data checks)', assuranceLevel: 'HIGH' },
  ];
}

function newId() { return crypto.randomUUID(); }

export function createSimulator({ clock, onEvent = () => {} }) {
  const transactions = new Map(); // transactionId -> record
  // Callback deliveries keyed by ref value, for the uncorrelated scenario. Single delivery per ref.
  const deliveredRefs = new Set();

  function httpGet(urlStr, headers) {
    // The callback transport. In Mock, `urlStr` is always a lab-internal callback address
    // (http://127.0.0.1:<port>/api/workflow/callback). The app layer passes a deliver function
    // so this module never opens a socket itself; netguard stays in charge of the wire.
    return { url: urlStr, headers, method: 'GET' };
  }

  return {
    /** Create a transaction. Body per the article: { verifyPolicy?, sendNotification?, callback? } */
    createTransaction({ envId, userId, body, notify = true }) {
      const policyId = body?.verifyPolicy?.id || null;
      const policy = defaultPolicies().find((p) => p.id === policyId) || defaultPolicies()[0];
      const callback = body?.callback && typeof body.callback === 'object' ? body.callback : null;
      const notification = body?.sendNotification && typeof body.sendNotification === 'object' ? body.sendNotification : null;
      if (notify && !notification) {
        return { status: 400, body: { error: 'invalid_request', message: 'sendNotification (phone and/or email) is required so the person can be directed to Web Verify.' } };
      }
      const transaction = {
        id: newId(),
        envId,
        userId,
        policyId: policy.id,
        status: 'REQUESTED',
        scenario: 'success', // what the simulated person will do; the demo can change it before completion
        createdAt: new Date(clock.now()).toISOString(),
        expiresAt: new Date(clock.now() + 5 * 60_000).toISOString(),
        callback: callback ? { url: String(callback.url || ''), headers: callback.headers && typeof callback.headers === 'object' ? { ...callback.headers } : {} } : null,
        sendNotification: notification
          ? { phone: notification.phone ?? null, email: notification.email ?? null }
          : null,
      };
      transactions.set(transaction.id, transaction);
      onEvent({ kind: 'transaction-created', transactionId: transaction.id, userId, status: transaction.status, scenario: transaction.scenario });
      return {
        status: 201,
        // The create response shape from the article (Step 1).
        body: {
          id: transaction.id,
          transactionStatus: { status: transaction.status },
          qrUrl: `https://verify.pingone.invalid/qr/${transaction.id.slice(0, 8)}`,
          webVerificationUrl: `https://verify.pingone.invalid/verify/${transaction.id}`,
          expiresAt: transaction.expiresAt,
        },
      };
    },

    getTransaction({ envId, userId, transactionId }) {
      const t = transactions.get(transactionId);
      if (!t || t.envId !== envId || t.userId !== userId) {
        return { status: 404, body: { error: 'not_found', message: `No Verify transaction ${transactionId} for user ${userId}.` } };
      }
      const n = clock.now();
      // Expiry: past expiresAt without a terminal state -> EXPIRED. Nothing is sent, nobody is told.
      if (t.status !== 'EXPIRED' && !TERMINAL.has(t.status) && Date.parse(t.expiresAt) <= n) {
        t.status = 'EXPIRED';
        onEvent({ kind: 'transaction-expired', transactionId: t.id, status: t.status });
      }
      return {
        status: 200,
        body: { id: t.id, transactionStatus: { status: t.status }, expiresAt: t.expiresAt, policyId: t.policyId },
      };
    },

    /** The person's Web Verify session advances the transaction one state step (demo time). */
    advance({ transactionId, step = 1 }) {
      const t = transactions.get(transactionId);
      if (!t) return { ok: false, reason: 'not_found' };
      if (TERMINAL.has(t.status)) return { ok: true, status: t.status, changed: false };
      const order = ['REQUESTED', 'INITIATED', 'IN_PROGRESS'];
      const idx = order.indexOf(t.status);
      if (idx < 0) return { ok: true, status: t.status, changed: false };
      if (step > 0 && idx + step <= order.length - 1) {
        t.status = order[idx + step];
        onEvent({ kind: 'transaction-advanced', transactionId: t.id, status: t.status });
        return { ok: true, status: t.status, changed: true };
      }
      // From IN_PROGRESS (or a big step), the person finishes Web Verify: apply the scenario.
      const scenario = SCENARIOS[t.scenario] || SCENARIOS.success;
      if (scenario.id === 'expire') {
        // The person abandoned Web Verify: nothing terminal happens here. The transaction stays
        // non-terminal and EXPIRES by the clock (lazy, on the next GET past expiresAt). No
        // completion, so no callback — expiry is silent by design (article: callback fires on
        // SUCCESS/FAIL only, "except when the transaction fails because it expired").
        onEvent({ kind: 'webverify-abandoned', transactionId: t.id, status: t.status });
        return { ok: true, status: t.status, changed: false, note: 'abandoned' };
      }
      t.status = scenario.outcome;
      t.scenarioUsed = scenario.id;
      onEvent({ kind: 'transaction-completed', transactionId: t.id, status: t.status, scenario: scenario.id });
      // Completion callback: signal only, once, and never on the expire scenario.
      if (t.callback && t.callback.url) {
        if (scenario.id === 'uncorrelated') {
          // The demo's "wrong reference" story: the callback that arrives carries a reference
          // nothing in the app sent (stale, typo'd or from another environment). We do not fake a
          // delivery against the real ref; the engine must refuse this one.
          const bogus = `ref_${crypto.randomBytes(12).toString('hex')}`;
          onEvent({ kind: 'callback-sent', transactionId: t.id, url: t.callback.url, headers: { 'x-verification-ref': bogus }, mangled: true });
        } else {
          const ref = String(t.callback.headers?.['x-verification-ref'] || '');
          if (ref && !deliveredRefs.has(ref)) {
            deliveredRefs.add(ref);
            onEvent({ kind: 'callback-sent', transactionId: t.id, url: t.callback.url, headers: t.callback.headers, mangled: false });
          }
          onEvent({ kind: 'callback-fingerprint', transactionId: t.id, hasId: false, hasStatus: false });
        }
      }
      return { ok: true, status: t.status, changed: true };
    },

    /** What the person will do when they reach Web Verify (scenario picker). */
    setScenario({ transactionId, scenario }) {
      const t = transactions.get(transactionId);
      if (!t) return false;
      if (!SCENARIOS[scenario]) return false;
      t.scenario = scenario;
      onEvent({ kind: 'scenario-set', transactionId: t.id, scenario });
      return true;
    },

    getTransactionRecord(transactionId) { return transactions.get(transactionId) || null; },

    /** The exact callback request the simulator sends (or would send) for a transaction. */
    buildCallbackRequest(transactionId) {
      const t = transactions.get(transactionId);
      if (!t || !t.callback) return null;
      return httpGet(t.callback.url, t.callback.headers);
    },

    /** All transactions (for the Web Verify pane listing). Redacted views are built by the app layer. */
    list() { return [...transactions.values()]; },

    reset() {
      transactions.clear();
      deliveredRefs.clear();
    },
  };
}
