// hopsOf: map this lab's own events to demo-hop/1 hops (shared/hop-detail/README.md) for the chat's
// turn steps. Same decisions, same text; nothing invented. Titles are plain English (criterion 22) —
// the protocol detail (the two Verify operations) stays on the hop's request line.
import { enrichHop } from './vendor/hopDetail.mjs';
import { readFileSync } from 'node:fs';

const catalog = JSON.parse(readFileSync(new URL('./vendor/hop-catalog.json', import.meta.url), 'utf8'));

// Lab actor ids -> lane ids shared/evidence/lanes.js knows.
const ACTOR = {
  workflow: 'agent', // the calling application: the persona's back end
  person: 'browser', // the person at Web Verify
  webverify: 'idp', // the Verify service (the hosted experience lives there)
};

const VERDICT_OF = { allowed: 'ok', refused: 'deny', blocked: 'deny', info: 'ok' };

// Plain-English step titles (criterion 22). The method and path stay on the call line.
const TITLES = {
  'run-started': 'Start the workflow run',
  'transaction-created': 'Create the Verify transaction',
  'transaction-accepted': 'Verify takes the request',
  'transaction-advanced': 'The person starts Web Verify',
  'transaction-completed': 'The person finishes Web Verify',
  'webverify-abandoned': 'The person walks away',
  'transaction-expired': 'The transaction expires quietly',
  'callback-sent': 'The callback knocks',
  'callback-received': 'Resolve the reference',
  'callback-uncorrelated': 'The reference matches nothing',
  'transaction-retrieved': 'Retrieve the transaction',
  'verification-succeeded': 'Approve the request',
  'verification-failed': 'Reject the request',
  'verification-expired': 'Close the run as expired',
};

export function hopsOf(events, { mode = 'mock' } = {}) {
  const usable = (events || []).filter((e) => TITLES[e.kind]);
  return usable.map((e, i) => {
    const outcome = e.outcome || 'info';
    const call = e.raw || (e.request ? { request: e.request, response: e.response } : null);
    return {
      ...enrichHop({
        n: i + 1,
        kind: kindFor(e),
        label: e.message,
        from: fromOf(e),
        to: toOf(e),
        verdict: VERDICT_OF[outcome] || 'ok',
        note: e.kind,
        mock: mode !== 'real',
      }, catalog, {}),
      title: TITLES[e.kind],
      // The shared evidence components read request/response directly; retain hopDetail for existing consumers.
      request: e.raw?.request || null,
      response: e.raw?.response || null,
      hopDetail: { request: e.raw?.request || null, response: e.raw?.response || null },
      lab: { runId: e.runId, transactionId: e.transactionId, via: e.via },
    };
  });
}

function kindFor(e) {
  switch (e.kind) {
    case 'run-started': return 'guided';
    case 'transaction-created': return 'api-call';
    case 'transaction-accepted': return 'api-call';
    case 'transaction-advanced': return 'prompt';
    case 'transaction-completed': return 'agent-reply';
    case 'webverify-abandoned': return 'agent-reply';
    case 'transaction-expired': return 'verdict';
    case 'callback-sent': return 'agent-receive';
    case 'callback-received': return 'api-call';
    case 'callback-uncorrelated': return 'verdict';
    case 'transaction-retrieved': return 'api-call';
    case 'verification-succeeded': return 'verdict';
    case 'verification-failed': return 'verdict';
    case 'verification-expired': return 'verdict';
    default: return 'tool-call';
  }
}

function fromOf(e) {
  if (e.kind === 'callback-sent' || e.kind === 'transaction-advanced' || e.kind === 'transaction-completed' || e.kind === 'webverify-abandoned' || e.kind === 'transaction-accepted') return 'webverify';
  if (e.kind === 'transaction-expired') return 'webverify';
  return 'workflow';
}
function toOf(e) {
  if (e.kind === 'transaction-created' || e.kind === 'transaction-retrieved' || e.kind === 'callback-received') return 'webverify';
  if (e.kind === 'callback-sent' || e.kind === 'transaction-advanced' || e.kind === 'transaction-completed' || e.kind === 'webverify-abandoned') return 'workflow';
  if (e.kind === 'verification-succeeded' || e.kind === 'verification-failed' || e.kind === 'verification-expired' || e.kind === 'transaction-expired') return 'workflow';
  return 'workflow';
}
