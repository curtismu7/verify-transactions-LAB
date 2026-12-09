import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
// The lab API is mocked at the boundary: these tests pin the UI's contract, not the server's.
const MOCK_INFO = { app: 'verify-transactions-lab', source: 'mock', realAvailable: false, realMissing: ['VTL_REAL_REGION'], hosted: false };
const RUN_HOPS = [
  { n: 1, title: 'Start the workflow run', kind: 'guided', from: 'workflow', to: 'workflow', verdict: 'ok', mock: true },
  { n: 2, title: 'Create the Verify transaction', kind: 'api-call', from: 'workflow', to: 'webverify', verdict: 'ok', mock: true, request: { method: 'POST', url: '/v1/create-proof' }, response: { status: 201, id: 'tx-mock', webVerificationUrl: 'https://webverify.example.invalid/tx-mock' } },
  { n: 3, title: 'Retrieve the transaction', kind: 'api-call', from: 'workflow', to: 'webverify', verdict: 'ok', mock: true, request: { method: 'GET', url: '/v1/retrieve-proof' }, response: { status: 200, id: 'tx-mock', transactionStatus: { status: 'SUCCESS' } } },
];
function mockFetch(info = MOCK_INFO, options = {}) {
  const calls = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (url.includes('/api/info')) return info === 'pending' ? new Promise(() => {}) : json(options.info ? options.info() : (typeof info === 'object' && info ? { ...info } : info));
    if (url.includes('/api/verticals')) return json({ verticals: ['airlines', 'retail', 'health', 'finance'], default: 'airlines' });
    if (url.includes('/api/talk-track')) return json({ vertical: 'airlines', steps: [{ id: 't1', title: 'Beat one', say: 'Say one' }] });
    if (url.includes('/api/shelf')) return json({ shelfUrl: 'https://shelf.example.invalid' });
    if (url.includes('/api/health')) return json({ schema: 'demo-health/1', state: 'ready', demo: { id: 'verify-transactions', name: 'Verify Transactions Lab', version: '0.1.0' } });
    if (url.includes('/api/reset') && options.reset) return options.reset().then(() => json({ reset: true }));
    if (url.includes('/api/mode')) {
      const source = JSON.parse(init.body || '{}').source;
      options.onMode?.(source);
      return json({ source, switched: true });
    }
    if (url.includes('/api/chat/starter')) return json(options.starter || { agent: { name: 'Airline verification agent', actingFor: 'the workflow' }, picker: [{ label: 'Runs here', items: [{ id: 'success', text: 'Verify Jordan Avery with a poll' }, { id: 'callback', text: 'Run the callback flow for Jordan Avery' }] }] });
    if (url.includes('/api/chat') && init.method === 'POST') {
      if (options.chat) return options.chat(init, json);
      const text = JSON.parse(init.body || '{}').text || '';
      return json({ reply: { outcome: 'PERMIT', text: `Verified ${text}` }, hops: RUN_HOPS, runId: 'run-current-conversation' });
    }
    if (url.includes('/api/scenarios')) return json({ scenarios: [{ id: 'success', label: 'Approve' }], policies: [{ id: 'pol-1', name: 'IDV Standard' }] });
    if (url.includes('/api/workflow/requests') && (!init.method || init.method === 'GET')) return json({ runs: [] });
    if (url.includes('/api/webverify/transactions')) return json({ transactions: [] });
    if (url.includes('/api/runs/record')) return json({ runId: 'run-x', rows: [], coverage: {}, summary: { allowed: 0, refused: 0, blocked: 0, info: 0, unverified: 0 } });
    if (url.includes('/api/diagram')) return json({ title: 'The pattern', intro: 'Intro', nodes: [{ id: 'wf', label: 'Workflow', kind: 'app', x: 0, y: 0 }, { id: 'create', label: 'Create', kind: 'app', x: 300, y: 0 }], steps: [{ from: 'wf', to: 'create', label: 'create', title: 'Create the transaction', say: 'Say', what: 'What' }] });
    if (url.includes('/api/story')) return json({ vertical: 'airlines', steps: [] });
    return json({ error: 'no-such-api', message: `No route ${url}` }, 404);
  };
  calls.json = json;
  return calls;
}

beforeEach(() => {
  mockFetch();
  localStorage.clear();
});

describe('the shell', () => {
  it('renders the Console introduction and every workflow destination in the one header', async () => {
    render(<App />);
    expect(await screen.findByTestId('shell-bar')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /identity verification without the integration tax/i })).toBeTruthy();
    for (const id of ['console', 'run', 'diagram', 'webverify', 'learn']) {
      expect(screen.getByTestId(`nav-${id}`)).toBeTruthy();
    }
    expect(document.querySelectorAll('[data-testid="shell-bar"]')).toHaveLength(1);
    expect(screen.getByTestId('console-view')).toBeTruthy();
  });

  it('shows the mode in the header and the mock modal says simulated', async () => {
    render(<App />);
    await screen.findByTestId('shell-bar');
    // The shared ModeModal announces mock on open.
    await waitFor(() => expect(document.querySelector('[data-testid="mode-modal"], .mode-modal')).toBeTruthy());
    const modalText = document.querySelector('[data-testid="mode-modal"], .mode-modal')?.textContent || '';
    expect(modalText.toLowerCase()).toContain('mock');
    expect(modalText.toLowerCase()).toContain('simulated');
  });

  it('the modal names the mode the lab runs: REAL with the Real line when /api/info says real', async () => {
    mockFetch({ ...MOCK_INFO, source: 'real', realAvailable: true, realMissing: [] });
    render(<App />);
    const modal = await screen.findByTestId('mode-modal');
    expect(modal.getAttribute('data-mode')).toBe('real');
    expect(modal.textContent).toContain('REAL');
    expect(modal.textContent).toContain('calls your own PingOne environment');
    expect(modal.textContent.toLowerCase()).not.toContain('simulated');
  });

  it('the mock modal carries the lab\'s own line, not the generic one', async () => {
    render(<App />);
    const modal = await screen.findByTestId('mode-modal');
    expect(modal.getAttribute('data-mode')).toBe('mock');
    expect(modal.textContent).toContain('in-process mocks');
  });

  it('shows no modal until /api/info answers, so a Real lab never opens on MOCK', async () => {
    mockFetch('pending');
    render(<App />);
    await screen.findByTestId('shell-bar');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('mode-modal')).toBeNull();
  });

  it('Real is disabled with a hint while realAvailable is false', async () => {
    render(<App />);
    await screen.findByTestId('shell-bar');
    await waitFor(() => {
      const real = screen.queryByRole('button', { name: /real/i }) || screen.queryByText(/^Real$/i);
      expect(real).toBeTruthy();
    });
    // The hint text the owner needs is present somewhere reachable (tooltip on the control).
    const hint = await screen.findByTitle(/\.env/i);
    expect(hint).toBeTruthy();
  });

  it('navigation keeps one current destination and hides only the persistent agent on a workflow route', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('shell-bar');
    const input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'Keep this draft');
    await user.click(screen.getByTestId('nav-learn'));
    expect(screen.getByTestId('nav-learn').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('nav-console').getAttribute('aria-current')).toBeNull();
    expect(document.querySelector('.vtl-agent-route').getAttribute('aria-hidden')).toBe('true');
    await user.click(screen.getByTestId('nav-console'));
    expect(screen.getByPlaceholderText(/verify Jordan Avery/i)).toBe(input);
    expect(input.value).toBe('Keep this draft');
    expect(document.querySelector('.vtl-agent-route').getAttribute('aria-hidden')).toBe('false');
  });

  it('Present (P) toggles presenter mode: scale class on, presenter strip with the talk track, brand chip hidden', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('shell-bar');
    // The mode modal owns the keyboard until dismissed.
    const ok = await screen.findByTestId('mode-modal-ok');
    await user.click(ok);
    // P key toggles (not typing into a field). fireEvent.keyDown targets body, like a real P press.
    fireEvent.keyDown(document.body, { key: 'p' });
    await waitFor(() => expect(screen.getByTestId('app-root').className).toContain('presenter'));
    await waitFor(() => expect(screen.getByTestId('presenter-say')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('presenter-say').textContent).toContain('Beat one'));
    // The Console's teaching title stays present while the shared Present callout is available.
    expect(screen.getByRole('heading', { name: /identity verification without the integration tax/i })).toBeTruthy();
    // Escape leaves presenter mode.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('app-root').className).not.toContain('presenter'));
    expect(screen.getByRole('heading', { name: /identity verification without the integration tax/i })).toBeTruthy();
  });

  it('typing p into an input never toggles presenter mode', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('shell-bar');
    await user.click(await screen.findByTestId('mode-modal-ok'));
    // The Chat tab is the landing tab now; its composer input is an input the guard must protect.
    const input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.click(input);
    await user.keyboard('p');
    fireEvent.keyDown(input, { key: 'p' });
    expect(screen.getByTestId('app-root').className).not.toContain('presenter');
    expect(input.value).toContain('p');
  });

  it('the document title names what the demo shows (rule 29, browser tab)', async () => {
    render(<App />);
    await screen.findByTestId('shell-bar');
    expect(document.title).toMatch(/two API calls/i);
  });

  it('a preset fills the same controlled composer and dispatches exactly once; Details retains the run', async () => {
    const user = userEvent.setup();
    const calls = mockFetch();
    render(<App />);
    const input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    const preset = await screen.findByTestId('console-prompt-success');
    await user.click(preset);
    await screen.findByText(/Verified Verify Jordan Avery with a poll/i, {}, { timeout: 5000 });
    expect(input).toBe(screen.getByPlaceholderText(/verify Jordan Avery/i));
    expect(input.value).toBe('Verify Jordan Avery with a poll');
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('Verified Verify Jordan Avery with a poll');
    expect(screen.getByPlaceholderText(/verify Jordan Avery/i)).toBe(input);
    expect(screen.getByTestId('agent-evidence-view')).toBeTruthy();
    expect(scroll).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Console view' }));
    expect(screen.getByTestId('console-view')).toBeTruthy();
    expect(scroll).toHaveBeenLastCalledWith({ top: 0, left: 0, behavior: 'instant' });
    expect(input.value).toBe('Verify Jordan Avery with a poll');
    scroll.mockRestore();
  });

  it('Activity keeps raw create/retrieve proof and the Web Verify continuation, without another run on Details', async () => {
    const user = userEvent.setup();
    const calls = mockFetch();
    render(<App />);
    const preset = await screen.findByTestId('console-prompt-success');
    await user.click(preset);
    await screen.findByText(/Verified Verify Jordan Avery with a poll/i, {}, { timeout: 5000 });
    await user.click(await screen.findByRole('button', { name: /Expand step 2/ }));
    expect(screen.getByText('/v1/create-proof', { exact: false })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    expect(await screen.findByRole('link', { name: 'https://webverify.example.invalid/tx-mock' })).toBeTruthy();
    // Details preserves the selected hop and exposes its two detailed raw panes without another request.
    expect(screen.getByText('Request', { selector: 'h4' })).toBeTruthy();
    expect(screen.getByText('Response', { selector: 'h4' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Step 2 request' }).textContent).toContain('POST');
    expect(screen.getByRole('group', { name: 'Step 2 response' }).textContent).toContain('tx-mock');
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
  });

  it('Start over clears an unsent draft and the run without another prompt dispatch', async () => {
    const user = userEvent.setup();
    const calls = mockFetch();
    render(<App />);
    const input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'An unsent draft');
    await user.click(screen.getByTestId('reset'));
    await waitFor(() => expect(screen.getByTestId('composer-input').value).toBe(''));
    expect(screen.getByTestId('composer-send')).toBeTruthy();
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(0);
  });

  it('a continuation names its exact prior run and Reset drops that ownership', async () => {
    const user = userEvent.setup();
    const calls = mockFetch();
    render(<App />);
    let input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.click(await screen.findByTestId('console-prompt-success'));
    await screen.findByText(/Verified Verify Jordan Avery with a poll/);
    await user.clear(input);
    await user.type(input, 'poll again');
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(calls.filter((call) => call.url.endsWith('/api/chat') && call.init.method === 'POST')).toHaveLength(2));
    expect(JSON.parse(calls.at(-1).init.body)).toEqual({ text: 'poll again', runId: 'run-current-conversation' });
    await user.click(screen.getByTestId('reset'));
    input = screen.getByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'poll again');
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(calls.filter((call) => call.url.endsWith('/api/chat') && call.init.method === 'POST')).toHaveLength(3));
    expect(JSON.parse(calls.at(-1).init.body)).toEqual({ text: 'poll again' });
  });

  it('a prompt entered after Reset runs only after its server reset completes', async () => {
    const user = userEvent.setup();
    const order = [];
    let finishReset;
    const calls = mockFetch(MOCK_INFO, {
      reset: () => new Promise((resolve) => { finishReset = () => { order.push('reset-finished'); resolve({ reset: true }); }; }),
      chat: (_init, json) => { order.push('chat'); return json({ reply: { outcome: 'PERMIT', text: 'Fresh post-Reset reply' }, hops: RUN_HOPS }); },
    });
    render(<App />);
    await user.click(await screen.findByTestId('reset'));
    await user.type(screen.getByPlaceholderText(/verify Jordan Avery/i), 'New prompt while Reset is pending');
    fireEvent.submit(screen.getByPlaceholderText(/verify Jordan Avery/i).closest('form'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual([]);
    finishReset();
    expect(await screen.findByText('Fresh post-Reset reply')).toBeTruthy();
    expect(order).toEqual(['reset-finished', 'chat']);
    expect(calls.filter((call) => call.url.includes('/api/mode'))).toHaveLength(0);
  });

  it('Reset and its new conversation wait for an older queued mode transition', async () => {
    const user = userEvent.setup();
    const order = [];
    let finishMode;
    const calls = mockFetch({ ...MOCK_INFO, source: 'real', realAvailable: true, realMissing: [] }, {
      reset: () => { order.push('reset-request'); return Promise.resolve({ reset: true }); },
      chat: (_init, json) => { order.push('chat-request'); return json({ reply: { outcome: 'PERMIT', text: 'Reply after mode and Reset' }, hops: RUN_HOPS }); },
    });
    const baseFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const source = String(url).includes('/api/mode') ? JSON.parse(init.body).source : null;
      if (source === 'mock') {
        calls.push({ url: String(url), init });
        order.push('mode-request');
        await new Promise((resolve) => { finishMode = resolve; });
        order.push('mode-finished');
        return calls.json({ source: 'mock', switched: true });
      }
      return baseFetch(url, init);
    };
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    await user.click(screen.getByTestId('mode-mock'));
    await waitFor(() => expect(finishMode).toBeTypeOf('function'));
    await user.click(screen.getByTestId('reset'));
    await user.type(screen.getByPlaceholderText(/verify Jordan Avery/i), 'New after mode and Reset');
    fireEvent.submit(screen.getByPlaceholderText(/verify Jordan Avery/i).closest('form'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(['mode-request']);
    finishMode();
    await waitFor(() => expect(order).toEqual(['mode-request', 'mode-finished', 'reset-request', 'chat-request']));
    expect(await screen.findByText('Reply after mode and Reset')).toBeTruthy();
  });

  it('a prompt survives a queued mode change followed by a redundant committed-mode selection', async () => {
    const user = userEvent.setup();
    const order = [];
    let finishInfo;
    let finishMock;
    let source = 'real';
    const calls = mockFetch({ ...MOCK_INFO, source: 'real', realAvailable: true, realMissing: [] }, {
      info: () => ({ ...MOCK_INFO, source, realAvailable: true, realMissing: [] }),
      chat: (_init, json) => { order.push('chat'); return json({ reply: { outcome: 'PERMIT', text: 'Surviving Mock conversation' }, hops: RUN_HOPS }); },
    });
    const baseFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const next = String(url).includes('/api/mode') ? JSON.parse(init.body).source : null;
      if (String(url).includes('/api/info') && order.includes('mock-finished') && !order.includes('info-finished')) {
        return new Promise((resolve) => {
          finishInfo = () => {
            order.push('info-finished');
            resolve(calls.json({ ...MOCK_INFO, source: 'mock', realAvailable: true, realMissing: [] }));
          };
        });
      }
      if (next === 'mock') {
        order.push('mock-request');
        await new Promise((resolve) => { finishMock = () => { order.push('mock-finished'); source = 'mock'; resolve(); }; });
      }
      if (next === 'real') order.push('redundant-real-skipped');
      if (next) {
        calls.push({ url: String(url), init });
        return calls.json({ source: next, switched: true });
      }
      return baseFetch(url, init);
    };
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    await user.click(screen.getByTestId('mode-mock'));
    await waitFor(() => expect(finishMock).toBeTypeOf('function'));
    await user.click(screen.getByTestId('mode-real'));
    finishMock();
    await waitFor(() => expect(finishInfo).toBeTypeOf('function'));
    await user.type(screen.getByPlaceholderText(/verify Jordan Avery/i), 'Workspace survives the redundant selection');
    fireEvent.submit(screen.getByPlaceholderText(/verify Jordan Avery/i).closest('form'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(['mock-request', 'mock-finished']);
    finishInfo();
    expect(await screen.findByText('Surviving Mock conversation')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    expect(order).toEqual(['mock-request', 'mock-finished', 'info-finished', 'chat']);
    expect(calls.filter((call) => call.url.includes('/api/mode'))).toHaveLength(1);
    expect(calls.filter((call) => call.url.endsWith('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
  });

  it('Reset and a successful mode change visibly return from Details to Console', async () => {
    const user = userEvent.setup();
    mockFetch({ ...MOCK_INFO, source: 'real', realAvailable: true, realMissing: [] });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Show details' }));
    expect(screen.getByTestId('agent-evidence-view')).toBeTruthy();
    await user.click(screen.getByTestId('reset'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await screen.findByTestId('console-view')).toBeTruthy();
    expect(screen.queryByTestId('agent-evidence-view')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.getByTestId('agent-evidence-view')).toBeTruthy();
    await user.click(screen.getByTestId('mode-mock'));
    expect(await screen.findByTestId('console-view')).toBeTruthy();
    expect(screen.queryByTestId('agent-evidence-view')).toBeNull();
    expect(window.sessionStorage.getItem('agentRun.console:verify-transactions-lab')).toBe('"console"');
  });

  it('a failed Console run is visible and Retry restores the draft without resending', async () => {
    const user = userEvent.setup();
    const calls = mockFetch(MOCK_INFO, { chat: (_init, json) => json({ error: 'upstream-unreachable', message: 'Stubbed network blocked' }, 502) });
    render(<App />);
    const input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'Verify Jordan Avery');
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(screen.getAllByTestId('console-evidence-error').length).toBeGreaterThan(0));
    expect(screen.getAllByTestId('console-evidence-error')[0]).toHaveTextContent('Stubbed network blocked');
    expect(screen.getAllByTestId('console-evidence-error')[0].textContent).toContain('No token claims');
    await user.click(screen.getAllByRole('button', { name: 'Try evidence again' })[0]);
    expect(input.value).toBe('Verify Jordan Avery');
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
    expect(screen.queryByTestId('console-evidence-error')).toBeNull();
  });

  it('the committed mode suppresses a repeated Real click while a Mock selection is pending', async () => {
    const user = userEvent.setup();
    let source = 'real';
    let finishMock;
    const requested = [];
    const calls = mockFetch({ ...MOCK_INFO, source: 'real', realAvailable: true, realMissing: [] }, {
      info: () => ({ ...MOCK_INFO, source, realAvailable: true, realMissing: [] }),
    });
    const baseFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const next = String(url).includes('/api/mode') ? JSON.parse(init.body).source : null;
      if (next === 'mock') {
        calls.push({ url: String(url), init });
        requested.push(next);
        await new Promise((resolve) => { finishMock = resolve; });
        source = 'mock';
        return calls.json({ source: 'mock', switched: true });
      }
      if (next === 'real') {
        calls.push({ url: String(url), init });
        requested.push(next);
        return calls.json({ error: 'real-not-configured', message: 'Stubbed Real selection failed' }, 409);
      }
      return baseFetch(url, init);
    };
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    await user.click(screen.getByTestId('mode-mock'));
    await waitFor(() => expect(finishMock).toBeTypeOf('function'));
    await user.click(screen.getByTestId('mode-real'));
    finishMock();
    await waitFor(() => expect({ requested, source, modes: calls.filter((call) => call.url.includes('/api/mode')).map((call) => call.init.body) }).toEqual({ requested: ['mock'], source: 'mock', modes: ['{"source":"mock"}'] }));
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByText(/Stubbed Real selection failed/)).toBeNull();
    expect(screen.getByTestId('composer-input').value).toBe('');
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(0);
  });

  it('a failed Real selection after Mock preserves the existing Mock conversation', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({ ...MOCK_INFO, realAvailable: true, realMissing: [] });
    const baseFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).includes('/api/mode')) {
        calls.push({ url: String(url), init });
        return calls.json({ error: 'real-not-configured', message: 'Stubbed Real selection failed' }, 409);
      }
      return baseFetch(url, init);
    };
    render(<App />);
    const input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'Preserve this Mock conversation');
    fireEvent.submit(input.closest('form'));
    await screen.findByText('Verified Preserve this Mock conversation');
    await user.click(screen.getByTestId('mode-real'));
    await screen.findByText(/real-not-configured: Stubbed Real selection failed/);
    expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Verified Preserve this Mock conversation')).toBeTruthy();
    expect(screen.getByTestId('composer-input').value).toBe('Preserve this Mock conversation');
    expect(calls.filter((call) => call.url.includes('/api/mode'))).toHaveLength(1);
  });

  it('Retry after a retrieve failure edits a new request without hidden continuation ownership', async () => {
    const user = userEvent.setup();
    const calls = mockFetch(MOCK_INFO, { chat: (_init, json) => json({ reply: { outcome: 'ERROR', text: 'Stubbed retrieve failed' }, hops: RUN_HOPS, runId: 'failed-transaction-run' }) });
    render(<App />);
    let input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'Verify Jordan Avery with a poll');
    fireEvent.submit(input.closest('form'));
    await screen.findAllByText('Stubbed retrieve failed');
    await user.click(screen.getAllByRole('button', { name: 'Try evidence again' })[0]);
    input = screen.getByPlaceholderText(/verify Jordan Avery/i);
    await user.clear(input);
    await user.type(input, 'poll again');
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(calls.filter((call) => call.url.endsWith('/api/chat') && call.init.method === 'POST')).toHaveLength(2));
    expect(JSON.parse(calls.at(-1).init.body)).toEqual({ text: 'poll again' });
  });

  it('Reset invalidates a delayed response and a later reply owns the busy lock', async () => {
    const user = userEvent.setup();
    const replies = [];
    const calls = mockFetch(MOCK_INFO, { chat: (_init, json) => new Promise((resolve) => replies.push(() => resolve(json({ question: `Reply ${replies.length}` })))) });
    render(<App />);
    let input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'First request');
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(replies).toHaveLength(1));
    await user.click(screen.getByTestId('reset'));
    await waitFor(() => expect(screen.getByTestId('composer-send')).toBeEnabled());
    input = screen.getByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'Second request');
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(replies).toHaveLength(2));
    replies[0]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Reply 1')).toBeNull();
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    replies[1]();
    expect(await screen.findByText('Reply 2')).toBeTruthy();
    expect(screen.getByTestId('composer-send')).not.toHaveAttribute('aria-disabled');
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(2);
  });

  it('a successful mode change clears the old run and delayed response instead of relabelling it', async () => {
    const user = userEvent.setup();
    let finishChat;
    let source = 'real';
    const calls = mockFetch({ ...MOCK_INFO, source: 'real', realAvailable: true, realMissing: [] }, {
      chat: (_init, json) => new Promise((resolve) => { finishChat = () => resolve(json({ reply: { outcome: 'PERMIT', text: 'Old run' }, hops: RUN_HOPS })); }),
      info: () => ({ ...MOCK_INFO, source, realAvailable: true, realMissing: [] }),
      onMode: (next) => { source = next; },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    let input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'Old mode request');
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(finishChat).toBeTypeOf('function'));
    await user.click(await screen.findByTestId('mode-mock'));
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    input = screen.getByPlaceholderText(/verify Jordan Avery/i);
    await waitFor(() => expect(input.value).toBe(''));
    expect(window.sessionStorage.getItem('agentRun.console:verify-transactions-lab')).toBe('"console"');
    finishChat();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Old run')).toBeNull();
    expect(screen.queryByText('Retrieve the transaction')).toBeNull();
    await user.click(screen.getByTestId('mode-real'));
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(source).toBe('real');
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
  });

  it('one committed mode reset does not erase a prompt sent before delayed info resolves', async () => {
    const user = userEvent.setup();
    let source = 'real';
    let finishInfo;
    const calls = mockFetch({ ...MOCK_INFO, source: 'real', realAvailable: true, realMissing: [] }, {
      info: () => ({ ...MOCK_INFO, source, realAvailable: true, realMissing: [] }),
      onMode: (next) => { source = next; },
      chat: (_init, json) => json({ reply: { outcome: 'PERMIT', text: 'New-mode parent reply' }, hops: RUN_HOPS }),
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    let input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'Old mode draft');
    const fetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/api/info') && source === 'mock') {
        return new Promise((resolve) => { finishInfo = () => resolve(calls.json({ ...MOCK_INFO, source: 'mock', realAvailable: true, realMissing: [] })); });
      }
      return fetch(url, init);
    };
    await user.click(screen.getByTestId('mode-mock'));
    await waitFor(() => expect(finishInfo).toBeTypeOf('function'));
    // Reset changes the inner agent key: inspect the current composer, not its retired DOM node.
    await waitFor(() => expect(screen.getByTestId('composer-input').value).toBe(''));
    input = screen.getByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'New-mode parent prompt');
    expect(input.value).toBe('New-mode parent prompt');
    finishInfo();
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    // The already-reset Mock conversation keeps this new draft and caller when info resolves.
    input = screen.getByPlaceholderText(/verify Jordan Avery/i);
    expect(input.value).toBe('New-mode parent prompt');
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText('New-mode parent reply')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText('New-mode parent reply')).toBeTruthy();
    expect(calls.filter((call) => call.url.endsWith('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
  });

  it('a clarification after Reset does not attach an old reveal cursor to the next run', async () => {
    const user = userEvent.setup();
    let requestCount = 0;
    mockFetch(MOCK_INFO, { chat: (_init, json) => {
      requestCount += 1;
      return json(requestCount === 3
        ? { reply: { outcome: 'PERMIT', text: 'Fresh run complete' }, hops: RUN_HOPS }
        : { question: `Who should I verify? (${requestCount})` });
    } });
    render(<App />);
    let input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'What time is it?');
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText(/Who should I verify\? \(1\)/)).toBeTruthy();
    await user.click(screen.getByTestId('reset'));
    input = screen.getByPlaceholderText(/verify Jordan Avery/i);
    await user.type(input, 'What is the weather?');
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText(/Who should I verify\? \(2\)/)).toBeTruthy();
    await user.type(input, 'Verify Jordan Avery');
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText('Fresh run complete')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId(/^console-trace-/)).toHaveLength(3));
    expect(screen.getByTestId('console-progress-status')).toHaveAttribute('data-state', 'complete');
  });

  it('a fast prompt after Reset is not wiped by the later Start over bridge', async () => {
    const user = userEvent.setup();
    let finishReset;
    const resetPending = new Promise((resolve) => { finishReset = resolve; });
    const calls = mockFetch(MOCK_INFO, {
      reset: () => resetPending,
      chat: (_init, json) => json({ question: 'I can run a verification for a person. Who should I verify?' }),
    });
    render(<App />);
    const input = await screen.findByPlaceholderText(/verify Jordan Avery/i);
    await user.click(screen.getByTestId('reset'));
    await waitFor(() => expect(screen.getByTestId('composer-send')).toBeEnabled());
    const nextInput = screen.getByPlaceholderText(/verify Jordan Avery/i);
    expect(nextInput).not.toBe(input);
    await user.type(nextInput, 'What time is it?');
    // The form owns Enter, so this follows the same user path as pressing the key.
    fireEvent.submit(nextInput.closest('form'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(0);
    finishReset({ reset: true });
    expect(await screen.findByText(/I can run a verification for a person/i)).toBeTruthy();
    await waitFor(() => expect(calls.filter((call) => call.url.includes('/api/reset')).length).toBe(1));
    expect(calls.filter((call) => call.url.includes('/api/info')).length).toBe(1);
    expect(screen.getByTestId('composer-input').value).toBe('What time is it?');
    expect(screen.getByTestId('composer-send')).toBeTruthy();
    expect(screen.getByText(/I can run a verification for a person/i)).toBeTruthy();
    expect(calls.filter((call) => call.url.includes('/api/chat') && call.init.method === 'POST')).toHaveLength(1);
  });
});
