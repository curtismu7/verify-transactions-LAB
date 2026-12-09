// The Web Verify view: the person's side. In Mock this is the lab's simulated hosted experience
// (the scenario picker chooses what the person will do). It shows the transaction list the way
// the create response's link would land on it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api.js';

const TX_TONES = { REQUESTED: 'info', INITIATED: 'info', IN_PROGRESS: 'warn', SUCCESS: 'ok', FAIL: 'bad', EXPIRED: 'info' };
const SHAPES = { ok: '●', bad: '▲', warn: '◐', info: '○' };

export default function WebVerifyView({ mode }) {
  const [txs, setTxs] = useState([]);
  const [scenarios, setScenarios] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const resetGeneration = useRef(0);

  const refresh = useCallback(async () => {
    const generation = resetGeneration.current;
    try {
      const t = await api.webverifyList();
      if (generation !== resetGeneration.current) return;
      setTxs(t.transactions);
      setError(null);
    } catch (e) {
      if (generation === resetGeneration.current) setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
    }
  }, []);

  useEffect(() => {
    api.scenarios().then((s) => setScenarios(s.scenarios)).catch(() => {});
    refresh();
    const onReset = (event) => {
      if (event.detail?.resetComplete) { refresh(); return; }
      resetGeneration.current += 1;
      setTxs([]); setBusy(false); setError(null);
    };
    window.addEventListener('vtl:reset', onReset);
    const iv = setInterval(refresh, 4000);
    return () => { window.removeEventListener('vtl:reset', onReset); clearInterval(iv); };
  }, [refresh]);

  async function act(fn) {
    setBusy(true);
    try { await fn(); await refresh(); setError(null); } catch (e) {
      setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
    } finally { setBusy(false); }
  }

  return (
    <section className="card webverifyPanel" aria-label="Web Verify sessions">
      <h2>Web Verify {mode === 'mock' ? '(simulated in this lab)' : ''}</h2>
      <p className="lede">
        {mode === 'mock'
          ? 'This is the lab\u2019s stand-in for the hosted Web Verify experience. In Real mode the create response\u2019s webVerificationUrl opens in the person\u2019s own browser; this lab never embeds it.'
          : 'In Real mode the person opens the webVerificationUrl from the create response in their own browser. This lab never embeds or proxies Web Verify; the transactions below are what the GET returned.'}
      </p>

      {error && <div className="notice" data-tone="error" role="alert"><p className="errorPane">{error}</p></div>}

      {txs.length === 0 ? (
        <p className="empty">No Verify transactions yet. Create one from the Run it tab.</p>
      ) : (
        txs.map((tx) => (
          <article className="txrow" key={tx.id} data-testid="tx-row">
            <header style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span className="chip" data-tone={TX_TONES[tx.status] || 'info'}>
                <span className="shape" aria-hidden="true">{SHAPES[TX_TONES[tx.status] || 'info']}</span>
                {tx.status}
              </span>
              <span className="mono">{tx.id}</span>
              <span>policy {tx.policyId}</span>
              {tx.callbackArmed && <span className="chip" data-tone="info">callback armed</span>}
            </header>
            {mode === 'mock' && tx.status !== 'SUCCESS' && tx.status !== 'FAIL' && tx.status !== 'EXPIRED' && (
              <div className="actions">
                <label className="field" style={{ margin: 0 }}>
                  <span>What the person will do</span>
                  <select
                    value={tx.scenario || 'success'}
                    onChange={(e) => act(() => api.webverifyScenario(tx.id, e.target.value))}
                    aria-label={`Scenario for transaction ${tx.id}`}
                  >
                    {scenarios.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
                {/* ui-pattern: allow P9 the scenario-advance button is the only primary action of this view state (the person's next beat) */}
                <button type="button" className="primary" disabled={busy} onClick={() => act(() => api.webverifyAdvance(tx.id))}>
                  Advance Web Verify session
                </button>
                {tx.callbackArmed && tx.callbackRef && (
                  <button
                    type="button"
                    disabled={busy}
                    title="Demo-only: the simulator's callback transport delivers itself here. In Real, PingOne makes this GET against the app's callback URL."
                    onClick={() => act(() => api.deliverCallback(tx.callbackRef))}
                  >
                    Deliver completion callback
                  </button>
                )}
              </div>
            )}
            {tx.status === 'EXPIRED' && (
              <p className="notice" data-tone="info">
                Expired without completing. No callback fired (expiry is silent); the workflow learns this only from its GET.
              </p>
            )}
          </article>
        ))
      )}
    </section>
  );
}
