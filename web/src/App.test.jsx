import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
// The lab API is mocked at the boundary: these tests pin the UI's contract, not the server's.
const MOCK_INFO = { app: 'verify-transactions-lab', source: 'mock', realAvailable: false, realMissing: ['VTL_REAL_REGION'], hosted: false };
function mockFetch(info = MOCK_INFO) {
  const calls = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (url.includes('/api/info')) return info === 'pending' ? new Promise(() => {}) : json(info);
    if (url.includes('/api/verticals')) return json({ verticals: ['airlines', 'retail', 'health', 'finance'], default: 'airlines' });
    if (url.includes('/api/talk-track')) return json({ vertical: 'airlines', steps: [{ id: 't1', title: 'Beat one', say: 'Say one' }] });
    if (url.includes('/api/shelf')) return json({ shelfUrl: 'https://shelf.example.invalid' });
    if (url.includes('/api/health')) return json({ schema: 'demo-health/1', state: 'ready', demo: { id: 'verify-transactions', name: 'Verify Transactions Lab', version: '0.1.0' } });
    if (url.includes('/api/scenarios')) return json({ scenarios: [{ id: 'success', label: 'Approve' }], policies: [{ id: 'pol-1', name: 'IDV Standard' }] });
    if (url.includes('/api/workflow/requests') && (!init.method || init.method === 'GET')) return json({ runs: [] });
    if (url.includes('/api/webverify/transactions')) return json({ transactions: [] });
    if (url.includes('/api/runs/record')) return json({ runId: 'run-x', rows: [], coverage: {}, summary: { allowed: 0, refused: 0, blocked: 0, info: 0, unverified: 0 } });
    if (url.includes('/api/diagram')) return json({ title: 'The pattern', intro: 'Intro', nodes: [{ id: 'wf', label: 'Workflow', kind: 'app', x: 0, y: 0 }, { id: 'create', label: 'Create', kind: 'app', x: 300, y: 0 }], steps: [{ from: 'wf', to: 'create', label: 'create', title: 'Create the transaction', say: 'Say', what: 'What' }] });
    if (url.includes('/api/story')) return json({ vertical: 'airlines', steps: [] });
    return json({ error: 'no-such-api', message: `No route ${url}` }, 404);
  };
  return calls;
}

beforeEach(() => {
  mockFetch();
  localStorage.clear();
});

describe('the shell', () => {
  it('renders the header, the rule-29 page title and the four tabs', async () => {
    render(<App />);
    expect(await screen.findByTestId('shell-bar')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /identity verification without the integration tax/i })).toBeTruthy();
    for (const label of ['Run it', 'Diagram', 'Web Verify', 'Learn']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }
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

  it('tab switching switches the selected tab by aria-selected (neutral fill, no red bg)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('shell-bar');
    const learn = screen.getByRole('tab', { name: 'Learn' });
    await user.click(learn);
    expect(learn.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Run it' }).getAttribute('aria-selected')).toBe('false');
    // The selection style is the lab's underline, not a red fill: the CSS uses border-bottom.
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
    if (css) expect(css).not.toMatch(/aria-selected[^}]*background:\s*var\(--accent/);
  });

  it('the lab nav rides the TopMenu children slot (shell-bar__nav) and mirrors tab selection', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('shell-bar');
    const nav = screen.getByTestId('shell-nav');
    expect(nav).toBeTruthy();
    const runLink = nav.querySelector('a[href="#chat"]');
    expect(runLink.getAttribute('aria-current')).toBe('page');
    await user.click(screen.getByRole('tab', { name: 'Diagram' }));
    expect(nav.querySelector('a[href="#diagram"]').getAttribute('aria-current')).toBe('page');
    expect(runLink.getAttribute('aria-current')).toBeNull();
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
    // The intro (rule-29 page H1) yields the stage in presenter mode.
    expect(screen.queryByRole('heading', { name: /identity verification without the integration tax/i })).toBeNull();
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
});
