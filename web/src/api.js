// The lab's API client. Every call sends the workspace id and same-origin markers; every error
// is a named JSON {error, message} (rule 23) and is surfaced, never swallowed.
const WS_KEY = 'vtl.workspace';

export function workspaceGet() {
  try { return localStorage.getItem(WS_KEY) || 'default'; } catch { return 'default'; }
}
export function workspaceSet(ws) {
  try { localStorage.setItem(WS_KEY, ws); } catch { /* private mode: keep the default */ }
}

export function headers() {
  return {
    'content-type': 'application/json',
    'x-workspace': workspaceGet(),
  };
}

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || `API error ${status}`);
    this.status = status;
    this.error = body?.error || 'api-error';
    this.body = body;
  }
}

async function call(path, options = {}) {
  const res = await fetch(path, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { error: 'bad-json', message: text.slice(0, 200) }; }
  if (!res.ok) throw new ApiError(res.status, body);
  return body;
}

export const api = {
  info: () => call('/api/info'),
  setMode: (source) => call('/api/mode', { method: 'POST', body: JSON.stringify({ source }) }),
  scenarios: () => call('/api/scenarios'),
  verticals: () => call('/api/verticals'),
  story: (vertical) => call(`/api/story${vertical ? `?vertical=${encodeURIComponent(vertical)}` : ''}`),
  talkTrack: (vertical) => call(`/api/talk-track${vertical ? `?vertical=${encodeURIComponent(vertical)}` : ''}`),
  diagram: (vertical) => call(`/api/diagram${vertical ? `?vertical=${encodeURIComponent(vertical)}` : ''}`),
  shelf: () => call('/api/shelf'),
  startRun: (payload) => call('/api/workflow/requests', { method: 'POST', body: JSON.stringify(payload) }),
  listRuns: () => call('/api/workflow/requests'),
  getRun: (id) => call(`/api/workflow/requests/${encodeURIComponent(id)}`),
  createVerification: (id) => call(`/api/workflow/requests/${encodeURIComponent(id)}/create-verification`, { method: 'POST', body: '{}' }),
  poll: (id) => call(`/api/workflow/requests/${encodeURIComponent(id)}/poll`, { method: 'POST', body: '{}' }),
  webverifyList: () => call('/api/webverify/transactions'),
  webverifyAdvance: (id) => call(`/api/webverify/transactions/${encodeURIComponent(id)}/advance`, { method: 'POST', body: '{}' }),
  webverifyScenario: (id, scenario) => call(`/api/webverify/transactions/${encodeURIComponent(id)}/scenario`, { method: 'POST', body: JSON.stringify({ scenario }) }),
  // Demo-only affordance: the simulator's callback transport, so the callback path can be walked
  // without a second browser. In Real, PingOne itself makes this GET against the app's URL.
  deliverCallback: (ref) => call('/api/workflow/callback', { headers: { 'x-verification-ref': ref } }),
  chat: (text, runId) => call('/api/chat', { method: 'POST', body: JSON.stringify({ text, runId: runId || undefined }) }),
  chatStarter: (vertical) => call(`/api/chat/starter${vertical ? `?vertical=${encodeURIComponent(vertical)}` : ''}`),
  runRecord: () => call('/api/runs/record'),
  reset: () => call('/api/reset', { method: 'POST', body: '{}' }),
};
