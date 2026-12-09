// The Run-it view: the calling application's console. Start a run, create the Verify
// transaction (op 1), watch the states, complete via poll or callback, and see every raw hop.
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { api, ApiError } from '../api.js';
import JsonPane from '../components/JsonPane.jsx';
import RunObservability from '../run-observability/RunObservability.jsx';

const STATE_TONES = {
  AWAITING_VERIFICATION: 'warn', APPROVED: 'ok', REJECTED: 'bad', EXPIRED: 'info', ERROR: 'bad',
};
const TX_TONES = { REQUESTED: 'info', INITIATED: 'info', IN_PROGRESS: 'warn', SUCCESS: 'ok', FAIL: 'bad', EXPIRED: 'info' };
const SHAPES = { ok: '●', bad: '▲', warn: '◐', info: '○' };

export default function RunIt({ mode, vertical }) {
  const [scenarios, setScenarios] = useState({ scenarios: [], policies: [] });
  const [runs, setRuns] = useState([]);
  const [txs, setTxs] = useState([]);
  const [form, setForm] = useState({ userId: '', displayName: '', policyId: '', pollMode: 'poll' });
  const [lastError, setLastError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [record, setRecord] = useState(null);
  const [openTrace, setOpenTrace] = useState(null); // runId -> show trace
  const autoRef = useRef(null);
  const resetGeneration = useRef(0);

  const refresh = useCallback(async () => {
    const generation = resetGeneration.current;
    try {
      const [r, t] = await Promise.all([api.listRuns(), api.webverifyList()]);
      if (generation !== resetGeneration.current) return;
      setRuns(r.runs);
      setTxs(t.transactions);
      setLastError(null);
    } catch (e) {
      if (generation === resetGeneration.current) setLastError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
    }
  }, []);

  useEffect(() => {
    api.scenarios().then(setScenarios).catch(() => {});
    refresh();
    const onReset = (event) => {
      // Clear at Reset start and reject older polls; completion refreshes only after the server clears state.
      if (event.detail?.resetComplete) { refresh(); return; }
      resetGeneration.current += 1;
      setRuns([]); setTxs([]); setRecord(null); setOpenTrace(null); setLastError(null);
    };
    window.addEventListener('vtl:reset', onReset);
    return () => window.removeEventListener('vtl:reset', onReset);
  }, [refresh]);

  // A gentle auto-refresh so poll-mode progress appears without manual reloads.
  useEffect(() => {
    clearInterval(autoRef.current);
    autoRef.current = setInterval(refresh, 4000);
    return () => clearInterval(autoRef.current);
  }, [refresh]);

  const loadRecord = useCallback(async () => {
    const generation = resetGeneration.current;
    try {
      const next = await api.runRecord();
      if (generation === resetGeneration.current) setRecord(next);
    } catch { /* no run yet: the empty state shows */ }
  }, []);

  useEffect(() => { loadRecord(); }, [loadRecord, runs]);

  async function act(fn) {
    setBusy(true);
    try {
      await fn();
      await refresh();
      setLastError(null);
    } catch (e) {
      setLastError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
    } finally {
      setBusy(false);
    }
  }

  const startRun = () => act(async () => {
    const payload = {
      userId: form.userId.trim(),
      displayName: form.displayName.trim(),
      policyId: form.policyId || undefined,
      pollMode: form.pollMode,
    };
    await api.startRun(payload);
  });

  const txFor = (run) => txs.find((t) => t.id === run.transactionId);

  return (
    <div className="grid2">
      <section className="card" aria-label="Workflow runs">
        <h2>{'The calling application'}</h2>
        <form
          onSubmit={(e) => { e.preventDefault(); startRun(); }}
          aria-label="Start a workflow run"
        >
          <label className="field">
            <span>PingOne user id (the person to verify)</span>
            <input
              value={form.userId}
              onChange={(e) => setForm({ ...form, userId: e.target.value })}
              placeholder="user-…"
              maxLength={128}
              required
            />
          </label>
          <label className="field">
            <span>Display name (optional, inert text)</span>
            <input
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              placeholder="Jordan Avery"
              maxLength={200}
            />
          </label>
          <label className="field">
            <span>Verification policy</span>
            <select value={form.policyId} onChange={(e) => setForm({ ...form, policyId: e.target.value })}>
              <option value="">Environment default policy</option>
              {scenarios.policies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div className="field">
            <span role="group" aria-label="Completion style">Completion style</span>
            <div className="polltoggle" role="group">
              <button type="button" aria-pressed={form.pollMode === 'poll'} onClick={() => setForm({ ...form, pollMode: 'poll' })}>
                Poll the GET
              </button>
              <button type="button" aria-pressed={form.pollMode === 'callback'} onClick={() => setForm({ ...form, pollMode: 'callback' })}>
                Completion callback
              </button>
            </div>
          </div>
          <button className="primary" type="submit" disabled={busy || !form.userId.trim()}>
            Start run
          </button>
        </form>

        {lastError && (
          <div className="notice" data-tone="error" role="alert"><p className="errorPane">{lastError}</p></div>
        )}

        <h3>Runs</h3>
        {runs.length === 0 ? (
          <p className="empty">No runs yet. Start one above; the two API calls appear as they happen.</p>
        ) : (
          <div className="runlist">
            {runs.map((run) => {
              const tx = txFor(run);
              return (
                <article className="runrow" key={run.id} data-testid="run-row">
                  <header>
                    <span className="chip" data-tone={STATE_TONES[run.state] || 'info'}>
                      <span className="shape" aria-hidden="true">{SHAPES[STATE_TONES[run.state] || 'info']}</span>
                      {run.state}
                    </span>
                    <strong>{run.displayName || run.userId}</strong>
                    <span className="mono">{run.pollMode === 'callback' ? 'callback mode' : 'poll mode'}</span>
                    {run.callbackReceived && <span className="chip" data-tone="info">callback received</span>}
                  </header>
                  <dl className="kv">
                    <dt>run</dt><dd>{run.id}</dd>
                    <dt>reference</dt><dd>{run.verificationRef}</dd>
                    {run.transactionId && (<><dt>transaction</dt><dd>{run.transactionId}</dd></>)}
                    {run.lastStatus && (<><dt>last GET status</dt><dd>{run.lastStatus}</dd></>)}
                    {run.pollMode === 'poll' && (<><dt>polls</dt><dd>{run.pollCount}</dd></>)}
                  </dl>
                  <div className="actions">
                    {!run.transactionId && (
                      <button type="button" disabled={busy} onClick={() => act(() => api.createVerification(run.id))}>
                        Create Verify transaction (op 1)
                      </button>
                    )}
                    {run.transactionId && run.state === 'AWAITING_VERIFICATION' && run.pollMode === 'poll' && (
                      <button type="button" disabled={busy} onClick={() => act(() => api.poll(run.id))}>
                        Poll now (op 2)
                      </button>
                    )}
                    {run.transactionId && (
                      <button type="button" aria-expanded={openTrace === run.id} onClick={() => setOpenTrace(openTrace === run.id ? null : run.id)}>
                        {openTrace === run.id ? 'Hide raw calls' : 'Show raw calls'}
                      </button>
                    )}
                  </div>
                  {tx && (
                    <p>
                      <span className="chip" data-tone={TX_TONES[tx.status] || 'info'}>
                        <span className="shape" aria-hidden="true">{SHAPES[TX_TONES[tx.status] || 'info']}</span>
                        transaction {tx.status}
                      </span>
                      {' '}expires {new Date(tx.expiresAt).toLocaleTimeString()}
                    </p>
                  )}
                  {openTrace === run.id && run.result && (
                    <div className="tracePane">
                      <JsonPane
                        name="Last call"
                        value={{ request: run.result.request, response: run.result.response, traceparent: run.result.traceparent }}
                      />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="card" aria-label="What the run left behind">
        <h2>What this run left behind</h2>
        {record ? (
          <RunObservability record={record} source={mode} />
        ) : (
          <p className="empty">Start a run to see its log lines, layer by layer, with their origins.</p>
        )}
      </section>
    </div>
  );
}
