// Pins for the Step 2 review's blocking findings: the Diagram view renders without crashing
// (finding 1) and the callback is deliverable from the UI (finding 2).
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DiagramView from './views/DiagramView.jsx';
import WebVerifyView from './views/WebVerifyView.jsx';
import RunIt from './views/RunIt.jsx';

const DIAGRAM = {
  title: 'The two-call Verify Transactions pattern',
  intro: 'Intro text',
  nodes: [
    { id: 'wf', label: 'Workflow', kind: 'app', x: 0, y: 40 },
    { id: 'create', label: 'POST verifyTransactions', kind: 'app', x: 340, y: 40 },
    { id: 'tx', label: 'Verify transaction', kind: 'verify', x: 680, y: 40 },
  ],
  steps: [
    { from: 'wf', to: 'create', label: 'create', title: 'Create the transaction', say: 'Say create', what: 'What create' },
    { from: 'create', to: 'tx', label: 'returns', title: 'Transaction created', say: 'Say returns', what: 'What returns' },
  ],
};

const TXS = (callbackArmed, callbackRef) => ({
  transactions: [{
    id: 'tx-1', userId: 'user-1', policyId: 'pol-1', status: 'IN_PROGRESS',
    createdAt: '2026-12-05T01:00:00Z', expiresAt: '2026-12-05T01:05:00Z', scenario: 'success',
    callbackArmed, callbackRef,
  }],
});

function mockFetch(handlers) {
  globalThis.fetch = async (url, init = {}) => {
    for (const [match, body] of handlers) {
      if (url.includes(match)) return { ok: true, status: 200, text: async () => JSON.stringify(typeof body === 'function' ? body(init) : body) };
    }
    return { ok: false, status: 404, text: async () => JSON.stringify({ error: 'no-such-api', message: `No route ${url}` }) };
  };
}

beforeEach(() => { localStorage.clear(); });

describe('the Diagram view (review finding 1: first render after load must not crash)', () => {
  it('renders boxes and the step bar once the diagram arrives, with no white screen', async () => {
    mockFetch([['/api/diagram', DIAGRAM]]);
    const user = userEvent.setup();
    render(<DiagramView vertical="airlines" />);
    await screen.findByTestId('pattern-canvas');
    expect(screen.getByTestId('pat-node-wf')).toBeTruthy();
    expect(screen.getByTestId('pat-node-create')).toBeTruthy();
    // Simulate walks the steps without crashing (jsdom timers run fast: the step may already be
    // past 1, so assert the step bar started and the pattern-now panel appears with a step).
    const sim = screen.getByTestId('step-toggle');
    await user.click(sim);
    await waitFor(() => expect(screen.getByTestId('pattern-now').textContent).toMatch(/Step \d+: /));
    expect(screen.getByTestId('pattern-now').textContent.length).toBeGreaterThan(8);
  });
});

describe('the workflow views after lab Reset', () => {
  it('clears stale Run-it runs immediately and cannot restore them with a pending refresh', async () => {
    let finish;
    mockFetch([
      ['/api/scenarios', { scenarios: [], policies: [] }],
      ['/api/workflow/requests', { runs: [{ id: 'run-1', userId: 'user-1', state: 'AWAITING_VERIFICATION', transactionId: 'tx-1', pollMode: 'poll' }] }],
      ['/api/webverify/transactions', { transactions: TXS(false, null).transactions }],
      ['/api/runs/record', { runId: 'run-1', rows: [], coverage: {}, summary: {} }],
    ]);
    render(<RunIt mode="mock" vertical="airlines" />);
    await screen.findByTestId('run-row');
    globalThis.fetch = async () => new Promise((resolve) => { finish = () => resolve({ ok: true, status: 200, text: async () => JSON.stringify({ runs: [{ id: 'run-1', userId: 'user-1', state: 'AWAITING_VERIFICATION', transactionId: 'tx-1', pollMode: 'poll' }], transactions: TXS(false, null).transactions }) }); });
    window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: false } }));
    await waitFor(() => expect(screen.queryByTestId('run-row')).toBeNull());
    finish();
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(screen.queryByTestId('run-row')).toBeNull();
  });

  it('clears stale Web Verify sessions immediately and ignores the later pre-Reset response', async () => {
    let finish;
    mockFetch([
      ['/api/scenarios', { scenarios: [], policies: [] }],
      ['/api/webverify/transactions', TXS(false, null)],
    ]);
    render(<WebVerifyView mode="mock" />);
    await screen.findByTestId('tx-row');
    globalThis.fetch = async () => new Promise((resolve) => {
      finish = (body = TXS(false, null)) => resolve({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    });
    window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: false } }));
    window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: true } }));
    await waitFor(() => expect(finish).toBeTypeOf('function'));
    window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: false } }));
    await waitFor(() => expect(screen.queryByTestId('tx-row')).toBeNull());
    finish();
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(screen.queryByTestId('tx-row')).toBeNull();
    window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: true } }));
    await waitFor(() => expect(finish).toBeTypeOf('function'));
    finish({ transactions: [] });
    await screen.findByText('No Verify transactions yet. Create one from the Run it tab.');
  });
});

describe('the Web Verify callback affordance (review finding 2: the callback must be deliverable)', () => {
  it('shows a Deliver completion callback button for an armed transaction and delivers to the ref endpoint', async () => {
    const deliveries = [];
    mockFetch([
      ['/api/scenarios', { scenarios: [{ id: 'success', label: 'Approve' }], policies: [] }],
      ['/api/webverify/transactions', TXS(true, 'ref_abc123')],
      ['/api/workflow/callback', (init) => { deliveries.push(init?.headers?.['x-verification-ref']); return { runId: 'run-1', state: 'APPROVED' }; }],
    ]);
    const user = userEvent.setup();
    render(<WebVerifyView mode="mock" />);
    const btn = await screen.findByRole('button', { name: /deliver completion callback/i });
    await user.click(btn);
    await waitFor(() => expect(deliveries).toEqual(['ref_abc123']));
  });

  it('clears stale transactions immediately on lab Reset instead of awaiting polling', async () => {
    let empty = false;
    mockFetch([
      ['/api/scenarios', { scenarios: [], policies: [] }],
      ['/api/webverify/transactions', () => ({ transactions: empty ? [] : TXS(false, null).transactions })],
    ]);
    render(<WebVerifyView mode="mock" />);
    await screen.findByTestId('tx-row');
    empty = true;
    window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: false } }));
    await waitFor(() => expect(screen.queryByTestId('tx-row')).toBeNull());
    await waitFor(() => expect(screen.queryByTestId('tx-row')).toBeNull());
    empty = true;
    window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: true } }));
  });

  it('shows no deliver button when no callback is armed (poll mode)', async () => {
    mockFetch([
      ['/api/scenarios', { scenarios: [], policies: [] }],
      ['/api/webverify/transactions', TXS(false, null)],
    ]);
    render(<WebVerifyView mode="mock" />);
    await screen.findByTestId('tx-row');
    expect(screen.queryByRole('button', { name: /deliver completion callback/i })).toBeNull();
  });
});
