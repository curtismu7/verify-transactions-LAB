// The Chat view (criterion 21: the agent is a chat). The verification agent greets the visitor;
// the visitor types a request or picks a prompt; each turn runs the lab's real workflow (the same
// engine the Run-it tab drives) and the reply comes only from the run — its hops render through the
// shared TurnSteps. The evidence column on the right shows the raw calls.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AgentColumn from '../agent-run/AgentColumn.jsx';
import AgentRunLayout from '../agent-run/AgentRunLayout.jsx';
import TurnSteps from '../agent-run/TurnSteps.jsx';
import { api, ApiError } from '../api.js';
import JsonPane from '../components/JsonPane.jsx';
import '../agent-run/agent-run.css';

const CHAT_HOPS = (hops) => (Array.isArray(hops) ? hops : []);

// The evidence for one turn: the run's hops with their raw request/response.
function findUrl(o, depth = 0, seen = new Set()) {
  if (!o || typeof o !== 'object' || depth > 6 || seen.has(o)) return null;
  seen.add(o);
  for (const [k, v] of Object.entries(o)) {
    if (k === 'webVerificationUrl' && typeof v === 'string') return v;
    const found = findUrl(v, depth + 1, seen);
    if (found) return found;
  }
  return null;
}

function TurnEvidence({ hops, selected, onSelect }) {
  const list = CHAT_HOPS(hops);
  if (!list.length) return <p className="empty">No calls in this run yet.</p>;
  const hop = list.find((h) => String(h.n) === String(selected)) || list[list.length - 1];
  const raw = hop.hopDetail || {};
  const verifyUrl = findUrl(raw.response) || findUrl(raw.request);
  return (
    <div className="evidence-stack">
      {verifyUrl && (
        <div className="notice" data-tone="info">
          <p className="notice__body">
            Real Web Verify link — open it, complete the check, then ask me to poll again:{' '}
            <a href={verifyUrl} target="_blank" rel="noreferrer" className="ev-url">{verifyUrl}</a>
          </p>
        </div>
      )}
      <ol className="ev-hops" aria-label="Calls in this run">
        {list.map((h) => (
          <li key={h.n}>
            <button
              type="button"
              aria-pressed={String(h.n) === String(hop?.n)}
              onClick={() => onSelect(String(h.n))}
            >
              <span className="ev-n">{h.n}</span> {h.title} <span className="ev-who">{h.from} → {h.to}</span>
            </button>
          </li>
        ))}
      </ol>
      {hop && (
        <div className="hop-panes">
          <JsonPane name={`Hop ${hop.n} request — ${hop.title}`} value={raw.request ?? null} decode={false} />
          <JsonPane name={`Hop ${hop.n} response — ${hop.title}`} value={raw.response ?? null} hot={['webVerificationUrl', 'transactionStatus', 'status', 'expiresAt', 'id']} />
        </div>
      )}
    </div>
  );
}

export default function Chat({ mode, vertical }) {
  const [starter, setStarter] = useState(null);
  const [turns, setTurns] = useState([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('ready');
  const runKey = useRef(0);
  const scrollRef = useRef(null);

  useEffect(() => {
    api.chatStarter(vertical).then((s) => { setStarter(s); setError(null); }).catch((e) => setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message)));
  }, [vertical]);

  useEffect(() => {
    const onReset = () => { setTurns([]); setSelected(null); setStatus('ready'); runKey.current += 1; };
    window.addEventListener('vtl:reset', onReset);
    return () => window.removeEventListener('vtl:reset', onReset);
  }, []);

  const send = useCallback(async (text) => {
    const said = String(text || '').trim();
    if (!said || running) return;
    const id = Date.now();
    setTurns((t) => [...t, { id, you: said, mine: true, working: true }]);
    setRunning(true);
    setError(null);
    setStatus('running');
    try {
      const res = await api.chat(said);
      const turnsFromRun = res.question ? null : CHAT_HOPS(res.hops);
      // The visitor's turn stops working when its answer lands (a question turn answers immediately).
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, working: false } : x)));
      setTurns((t) => [...t, {
        id: id + 1,
        you: null,
        reply: res.question ? { text: res.question, outcome: 'INFO' } : res.reply,
        steps: turnsFromRun,
        hops: turnsFromRun,
      }]);
      setSelected(null);
      setStatus(res.reply?.outcome === 'PERMIT' ? 'done' : res.reply?.outcome === 'HOLD' ? 'held' : res.reply?.outcome === 'DENY' ? 'refused' : 'ready');
      setTimeout(() => scrollRef.current?.scrollTo?.({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }), 60);
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, working: false } : x)));
      setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
      setStatus('ready');
    } finally {
      setRunning(false);
    }
  }, [running]);

  const turnsForColumn = useMemo(() => turns.map((t) => {
    if (t.mine) return { id: t.id, you: t.you, working: t.working };
    return { id: t.id, you: null, ...t.reply, steps: t.steps };
  }), [turns]);

  const lastHopTurn = [...turns].reverse().find((t) => t.hops?.length);

  return (
    <AgentRunLayout
      agent={(
        <AgentColumn
          agent={starter?.agent || { name: 'Verification agent', actingFor: 'the workflow' }}
          status={status}
          starter={starter?.starter || { title: 'Loading…', blurb: '' }}
          turns={turnsForColumn}
          scrollKey={turns.length}
          chips={starter ? { label: 'Try one', items: starter.chips.map((c) => ({ id: c.id, text: c.text, onPick: () => send(c.text) })) } : undefined}
          picker={starter ? { heading: 'All prompts', label: 'All prompts', groups: starter.picker.map((g) => ({ label: g.label, items: g.items.map((c) => ({ id: c.id, text: c.text, onPick: () => send(c.text) })) })) } : undefined}
          composer={{ kind: 'chat', placeholder: 'Try: verify Jordan Avery', maxLength: 200, running, onSubmit: send, history: turns.filter((t) => t.mine).map((t) => t.you) }}
        />
      )}
      evidence={(
        <section className="card" aria-label="What this run did">
          <h2>What this run did</h2>
          {error && <div className="notice" data-tone="error" role="alert"><p className="errorPane">{error}</p></div>}
          {lastHopTurn ? (
            <TurnEvidence hops={lastHopTurn.hops} selected={selected} onSelect={setSelected} />
          ) : (
            <p className="empty">Pick a prompt or type a request. The run's calls appear here, raw.</p>
          )}
          {lastHopTurn?.reply?.outcome && (
            <p>
              <span className="chip" data-tone={lastHopTurn.reply.outcome === 'PERMIT' ? 'ok' : lastHopTurn.reply.outcome === 'DENY' ? 'bad' : 'info'}>
                {lastHopTurn.reply.outcome}
              </span>
            </p>
          )}
        </section>
      )}
    />
  );
}
