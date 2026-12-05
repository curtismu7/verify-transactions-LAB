// The lab's RunObservability record (rule 27). Maps this lab's events onto the shared panel's
// six layers honestly. There is no agent, Authorize or Privilege product in this lab: those
// layers say "not-logged" with the true reason. Mock rows are simulated; Real replies are
// response rows. Never a decision the lab did not make or receive.
import { createRunObservability } from './runObservability.js';

const PRODUCTS = {
  workflow: 'the calling application (lab workflow engine)',
  webverify: 'PingOne Verify (lab simulator in Mock)',
  person: 'the person at Web Verify',
};

const WHY = {
  mock: {
    person: 'The person beats Web Verify in a browser of their own in Real. In Mock the lab simulates the session; its steps are the simulated rows in this layer.',
    agent: 'This lab has no agent and no delegation: a named person is verified, no agent acts on their behalf.',
    authorize: 'This lab never calls PingOne Authorize: the two Verify operations are plain authenticated API calls, not policy decisions.',
    privilege: 'This lab has no Privilege gateway: nothing here is an agent-tool decision.',
    gateway: 'The two Verify operations the workflow calls are shown here, in time order (create, then each poll or callback-driven GET).',
    resource: 'The business decision the workflow makes on the verification result is the last row: the run is approved or rejected by the calling application.',
  },
  real: {
    person: 'The person completes Web Verify in their own browser; PingOne does not report their session steps to the lab, and this lab has no log reader.',
    agent: 'This lab has no agent and no delegation: a named person is verified, no agent acts on their behalf.',
    authorize: 'This lab never calls PingOne Authorize: the two Verify operations are plain authenticated API calls, not policy decisions.',
    privilege: 'This lab has no Privilege gateway: nothing here is an agent-tool decision.',
    gateway: 'The two Verify operations the lab actually sent are shown here as response rows (what PingOne answered). The lab has no log reader.',
    resource: 'The business decision the workflow makes on the verification result, as the lab computed it.',
  },
};

function eventToRow(e) {
  const product = PRODUCTS[e.actor] || 'the calling application (lab workflow engine)';
  const row = {
    at: e.at,
    product,
    outcome: e.outcome,
    message: String(e.message ?? ''),
    detail: e.detail && typeof e.detail === 'object' ? e.detail : {},
  };
  return row;
}

export function buildRunRecord({ events, runId, source }) {
  const why = WHY[source] || WHY.mock;
  const layers = ['person', 'agent', 'authorize', 'privilege', 'gateway', 'resource'].map((layer) => {
    const rows = events.filter((e) => e.layer === layer).map(eventToRow);
    return source === 'real'
      ? { layer, products: [], responses: rows, reason: why[layer] }
      : { layer, simulated: rows, reason: why[layer] };
  });
  const times = events.map((e) => e.at).filter(Boolean).sort();
  return createRunObservability({ clock: () => Date.now() }).collectRun({
    runId,
    startedAt: times[0] || new Date().toISOString(),
    endedAt: times[times.length - 1] || new Date().toISOString(),
    source,
    layers,
  });
}

// The lab's event vocabulary -> shared panel outcomes. Only genuine decisions are allowed/refused;
// the lab's own security stop is blocked; everything else is info. An expiry is info (nobody decided).
export function outcomeFor(kind) {
  switch (kind) {
    case 'verification-succeeded': return 'allowed';
    case 'verification-failed': return 'refused';
    case 'callback-uncorrelated': return 'blocked';
    default: return 'info';
  }
}

export const LAYER_FOR = {
  'run-started': 'gateway',
  'transaction-created': 'gateway',
  'transaction-retrieved': 'gateway',
  'callback-sent': 'person',
  'callback-received': 'gateway',
  'callback-uncorrelated': 'gateway',
  'callback-fingerprint': 'gateway',
  'webverify-step': 'person',
  'transaction-advanced': 'person',
  'transaction-completed': 'person',
  'webverify-abandoned': 'person',
  'transaction-expired': 'person',
  'scenario-set': 'person',
  'verification-succeeded': 'resource',
  'verification-failed': 'resource',
  'verification-expired': 'resource',
};

// One honest sentence per event kind (the lab computed it; Mock rows are simulated, Real rows are
// responses). Values arrive already inert from the event; long ids are trimmed here.
const trim = (v, n = 60) => (v ? `${String(v).slice(0, n)}${String(v).length > n ? '…' : ''}` : '');

export function messageFor(e) {
  switch (e.kind) {
    case 'run-started': return `Workflow run started for ${trim(e.userId)} (${e.pollMode === 'callback' ? 'callback mode' : 'poll mode'}); correlation reference minted.`;
    case 'transaction-created': return e.runId
      ? `Operation 1 of 2: the workflow POSTed the create for user ${trim(e.userId, 20)} (transaction ${trim(e.transactionId, 12)}).`
      : `The Verify service accepted the create: transaction ${trim(e.transactionId, 12)} is REQUESTED for user ${trim(e.userId, 20)}.`;
    case 'transaction-retrieved': return `Operation 2 of 2: the workflow retrieved the transaction (${e.via === 'callback' ? 'after the callback knock' : 'poll'}) — status ${e.status}.`;
    case 'callback-sent': return e.mangled
      ? 'The completion callback was sent with a reference no run owns (the demo\u2019s wrong-reference case).'
      : 'Web Verify completed: the completion callback GET was sent with the app\u2019s x-verification-ref (no transaction id, no status).';
    case 'callback-received': return `The callback knock arrived at the workflow (delivery ${e.delivery}); the engine resolved the reference and will do the GET.`;
    case 'callback-uncorrelated': return 'A callback carried a reference that matches no run; refused 404 and no state changed.';
    case 'callback-fingerprint': return 'The lab verified the signal it sent carries no transaction id and no status: the callback is a knock, not a result.';
    case 'transaction-advanced': return `The person's Web Verify session advanced the transaction to ${e.status}.`;
    case 'webverify-step': return `The person's Web Verify session moved the transaction to ${e.status || 'its next state'}.`;
    case 'transaction-completed': return `The person finished Web Verify: the transaction reached its outcome (${e.status}).`;
    case 'webverify-abandoned': return 'The person abandoned Web Verify; the transaction stays non-terminal and will expire by the clock. No callback will fire.';
    case 'scenario-set': return `The demo set what the person will do at Web Verify: ${e.scenario}.`;
    case 'transaction-expired': return `Transaction ${trim(e.transactionId, 12)} expired (past expiresAt with no terminal state). Nothing was sent; nobody was told.`;
    case 'verification-succeeded': return 'The GET returned SUCCESS: the workflow approved the request. The transaction, not the callback, was the source of the result.';
    case 'verification-failed': return 'The GET returned FAIL: the workflow rejected the request.';
    case 'verification-expired': return 'The GET returned EXPIRED: the workflow closed the run as expired.';
    default: return trim(e.kind, 80) || 'an event';
  }
}

export function actorFor(e) {
  if (['webverify-step', 'webverify-abandoned', 'callback-sent', 'transaction-expired', 'transaction-advanced', 'transaction-completed', 'scenario-set'].includes(e.kind)) return 'person';
  if (e.kind === 'callback-fingerprint') return 'workflow';
  if (e.kind === 'transaction-created' && !e.runId) return 'webverify';
  return 'workflow';
}
