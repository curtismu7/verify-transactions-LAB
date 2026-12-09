// One verification agent and one conversation, shared by Console and Agent + Evidence.
// The existing /api/chat engine remains the source of every reply, hop and continuation link.
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AgentColumn from '../agent-run/AgentColumn.jsx';
import ConsoleViews, { consoleViewKey, nextConsoleStep } from '../agent-run/ConsoleViews.jsx';
import EvidenceColumn from '../agent-run/EvidenceColumn.jsx';
import { nowOf } from '../agent-run/nowLine.js';
import useRevealedHops from '../agent-run/useRevealedHops.js';
import { api, ApiError } from '../api.js';
import JsonPane from '../components/JsonPane.jsx';
import '../agent-run/agent-run.css';
import '../console-local.css';

const CHAT_HOPS = (hops) => (Array.isArray(hops) ? hops : []);
function PersistentAgent({ lifespan, ...props }) {
  return <AgentColumn key={lifespan} {...props} />;
}

// The Diagram tab uses diagram-studio steps; TopologyView consumes graph edges.
// Use this lab's actual hop actors rather than treating its operation boxes as actors.
// Their labels and path come from the loaded studio document, not a second run model.
export function consoleGraphOf(doc) {
  if (!doc || !Array.isArray(doc.nodes) || !Array.isArray(doc.steps)) return null;
  const routesFor = (hops) => hops.filter((hop) => hop.from !== hop.to && hop.verdict !== 'skip').map((hop) => ({
    ...hop, source: hop.from, target: hop.to,
    // Console's two-actor operation mapping is `request/response`. Preserve the original
    // title in the fallback and raw hop: Activity/Details keep their full narrative and proof.
    kind: hop.kind === 'api-call' ? 'request' : hop.kind === 'api-result' ? 'response' : hop.kind,
    title: hop.title || 'Run step',
    label: hop.title || 'Run step', hop,
  }));
  const nodes = [
    { id: 'workflow', label: 'Workflow', sub: 'Owns the high-value process', kind: 'app', x: 0, y: 0 },
    { id: 'webverify', label: 'PingOne Verify', sub: 'Create and retrieve the transaction', kind: 'verify', x: 230, y: 0 },
    { id: 'person', label: 'Person', sub: 'Completes Web Verify', kind: 'person', x: 115, y: 60 },
  ];
  // The kit draws neutral future edges for these actors before the first run. Live hops add
  // their actual operations and proof without inventing a result on the default diagram.
  return { title: doc.title, intro: doc.intro, nodes,
    edges: [{ source: 'workflow', target: 'webverify', label: 'Create and retrieve verification' }],
    forRun: routesFor };
}

export function findUrl(o, depth = 0, seen = new Set()) {
  if (!o || typeof o !== 'object' || depth > 6 || seen.has(o)) return null;
  seen.add(o);
  for (const [k, v] of Object.entries(o)) {
    if (k === 'webVerificationUrl' && typeof v === 'string') return v;
    const found = findUrl(v, depth + 1, seen);
    if (found) return found;
  }
  return null;
}

export function RunContinuation({ hops = [], mode = 'mock' }) {
  // One latest run has the same request/response evidence in every shared view. This panel
  // replaces the removed custom hop list's continuation instruction, not its evidence.
  const verifyUrl = hops.map((hop) => findUrl(hop.response) || findUrl(hop.hopDetail?.response) || findUrl(hop.request) || findUrl(hop.hopDetail?.request)).filter(Boolean).at(-1);
  if (!verifyUrl) return null;
  return <div className="notice verify-continuation" data-tone="info"><p className="notice__body">
    {mode === 'real' ? 'Real Web Verify link' : 'Web Verify link'} — open it, complete the check, then ask me to poll again:{' '}
    <a href={verifyUrl} target="_blank" rel="noreferrer">{verifyUrl}</a>
  </p></div>;
}

export const CONSOLE_INTRO = {
  title: 'Identity verification without the integration tax',
  summary: 'Add PingOne identity verification to an existing workflow with two API operations, then inspect exactly what happened.',
  steps: [
    { label: '1. Ask', text: 'Choose a preset or type your request.' },
    { label: '2. Create', text: 'Create the transaction and its Web Verify link.' },
    { label: '3. Verify', text: 'Complete Web Verify, by polling or callback.' },
    { label: '4. Retrieve', text: 'GET preserves the raw verification proof.' },
  ],
  apis: [
    { term: 'Create a Verify transaction', description: 'The workflow sends the user, policy and notification choice.', example: 'POST https://api.pingone.example/v1/environments/{environmentId}/users/{userId}/verifyTransactions' },
    { term: 'Retrieve the Verify transaction', description: 'The same GET resolves both polling and callback flows. A callback carries no result.', example: 'GET https://api.pingone.example/v1/environments/{environmentId}/users/{userId}/verifyTransactions/{transactionId}' },
  ],
};

export default function Chat({ mode, previousMode = null, agentEpoch = 0, vertical, resetRef, beforeChat = async () => true, externalHeader = false, onViewChange, active = true, onHost = () => {} }) {
  const [starter, setStarter] = useState(null);
  const [graph, setGraph] = useState(null);
  const [consoleView, setConsoleView] = useState('console');
  const [turns, setTurns] = useState([]);
  const [draft, setDraft] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('ready');
  const [runKey, setRunKey] = useState(0);
  const inFlight = useRef(false);
  const inFlightGeneration = useRef(null);
  const lastId = useRef(0);
  const generation = useRef(0);
  const currentRunId = useRef(null);
  const previousModeRef = useRef(mode);
  const previousVertical = useRef(vertical);
  const handledRetireEpoch = useRef(agentEpoch);
  const beforeChatRef = useRef(beforeChat);
  beforeChatRef.current = beforeChat;
  const agentLifespan = useRef(0);
  const onHostRef = useRef(onHost);
  onHostRef.current = onHost;
  const placeInHost = useCallback((node) => { onHostRef.current(node); }, []);
  useLayoutEffect(() => () => onHostRef.current(null), []);
  const reset = useCallback(() => {
    inFlight.current = false;
    inFlightGeneration.current = null;
    generation.current += 1;
    currentRunId.current = null;
    agentLifespan.current += 1;
    lastId.current += 2;
    setRunning(false);
    setTurns([]);
    setDraft('');
    setError(null);
    setSelected(null);
    setStatus('ready');
    // Even a clarification is a new reveal generation: the following run never resumes the
    // cursor belonging to the conversation that Reset just retired.
    setRunKey(lastId.current);
    setConsoleView('console');
    try { sessionStorage.setItem(consoleViewKey('verify-transactions-lab'), JSON.stringify('console')); } catch { /* current page only */ }
  }, []);
  useImperativeHandle(resetRef, () => reset, [reset]);
  useEffect(() => {
    api.chatStarter(vertical).then((s) => { setStarter(s); setError(null); }).catch((e) => setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message)));
    api.diagram(vertical).then((doc) => setGraph(consoleGraphOf(doc))).catch(() => setGraph(null));
  }, [vertical]);
  // ConsoleViews routes the shared Start over bridge through layoutProps.onStartOver below.
  // App clears this conversation before its server Reset and waits before a new chat. Reset's later
  // vtl:reset completion is only for Run-it/Web Verify: it must not invalidate that new request.

  useLayoutEffect(() => {
    const changedMode = previousModeRef.current !== mode;
    const changedVertical = previousVertical.current !== vertical;
    if (!changedMode && !changedVertical) return;
    const alreadyReset = agentEpoch !== handledRetireEpoch.current;
    handledRetireEpoch.current = agentEpoch;
    previousModeRef.current = mode;
    previousVertical.current = vertical;
    if (!alreadyReset) reset();
    setConsoleView('console');
    try { sessionStorage.setItem(consoleViewKey('verify-transactions-lab'), JSON.stringify('console')); } catch { /* current page only */ }
  }, [mode, previousMode, agentEpoch, vertical, reset]);

  const send = useCallback(async (text) => {
    const said = String(text || '').trim();
    // Both the kit's busy lock and this immediate ref suppress a same-turn double dispatch.
    if (!said || inFlight.current) return;
    inFlight.current = true;
    const generationId = generation.current;
    inFlightGeneration.current = generationId;
    // A failed draft stays exactly as sent until the visitor chooses Retry and edits it.
    setDraft(said);
    const id = (lastId.current += 2);
    setTurns((t) => [...t, { id, you: said, mine: true, working: true }]);
    setRunning(true);
    setError(null);
    setStatus('running');
    const current = () => generation.current === generationId && inFlightGeneration.current === generationId;
    try {
      // Wait for the Reset epoch this prompt belongs to; do not submit into its soon-to-be-cleared run.
      if (!await beforeChatRef.current()) {
        if (current()) setTurns((t) => t.map((x) => (x.id === id ? { ...x, working: false } : x)));
        return;
      }
      if (!current()) return;
      const res = await api.chat(said, currentRunId.current);
      if (!current()) return;
      if (!res.question) currentRunId.current = res.runId || null;
      const failed = res.reply?.outcome === 'ERROR';
      const turnsFromRun = res.question ? null : CHAT_HOPS(res.hops);
      const reply = res.question ? { text: res.question, outcome: 'INFO' } : res.reply;
      setTurns((t) => [...t.map((x) => (x.id === id ? { ...x, working: false } : x)), { id: id + 1, reply, hops: turnsFromRun }]);
      setSelected(null);
      setError(failed ? `${res.reply.text} Select Try evidence again to edit and start a new request, or ask to poll again to retrieve this transaction.` : null);
      if (!res.question) setRunKey(id);
      setStatus(reply?.outcome === 'PERMIT' ? 'done' : reply?.outcome === 'HOLD' ? 'held' : reply?.outcome === 'DENY' ? 'refused' : 'ready');
    } catch (e) {
      if (!current()) return;
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, working: false } : x)));
      setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
      setStatus('ready');
    } finally {
      // An old request must not unlock the busy lock belonging to a later request.
      if (current()) {
        inFlight.current = false;
        inFlightGeneration.current = null;
        setRunning(false);
      }
    }
  }, []);

  const retryEdit = useCallback(() => {
    if (inFlight.current) return;
    const previous = [...turns].reverse().find((turn) => turn.mine);
    // Editing begins another request; only an explicit "poll again" in the failed conversation may continue its run.
    currentRunId.current = null;
    generation.current += 1;
    agentLifespan.current += 1;
    setDraft(previous?.you || draft);
    setTurns([]);
    setError(null);
    setSelected(null);
    setRunning(false);
    setStatus('ready');
    setRunKey((key) => key + 1);
  }, [turns, draft]);

  const turnsForColumn = useMemo(() => turns.flatMap((t, index) => {
    if (!t.mine) return [];
    const answer = turns[index + 1]?.mine ? null : turns[index + 1];
    return [{ id: t.id, you: t.you, working: t.working, ...answer?.reply, steps: answer?.hops }];
  }), [turns]);
  const lastHopTurn = [...turns].reverse().find((t) => Array.isArray(t.hops));
  const hops = lastHopTurn?.hops || [];
  const live = useRevealedHops({ hops, runKey });
  const prompts = useMemo(() => starter?.picker.flatMap((g) => g.items.map((p) => ({ ...p, category: g.label }))) || [], [starter]);
  const picker = useMemo(() => starter ? { heading: 'All prompts', label: 'All prompts', fillInput: true, groups: starter.picker.map((g) => ({ label: g.label, items: g.items.map((p) => ({ ...p })) })) } : undefined, [starter]);
  const stepEnabled = nextConsoleStep({ hops, live });
  // Only the shared Console receives display-shaped operation hops. Their titles, raw proof
  // and original `hop` stay unchanged; Details reads the original run in `evidence` below.
  const consoleHops = useMemo(() => graph ? graph.forRun(hops) : hops, [graph, hops]);
  const agent = <PersistentAgent lifespan={agentLifespan.current}
    agent={starter?.agent || { name: 'Verification agent', actingFor: 'the workflow' }}
    status={status} now={nowOf(live)} starter={null} turns={turnsForColumn} scrollKey={turns.length}
    picker={picker} live={live}
    composer={{ kind: 'chat', value: draft, onChange: setDraft, placeholder: 'Try: verify Jordan Avery', maxLength: 200, running,
      onSubmit: () => send(draft), history: turns.filter((t) => t.mine).map((t) => t.you),
      step: { disabled: !stepEnabled, onStep: () => live.stepForward(), title: stepEnabled ? 'Reveal one entry from the current run; sends nothing' : 'Available while a run has another entry to reveal' } }}
  />;
  // Ordinary view navigation reuses PersistentAgent; only a genuine Clear/Reset changes its inner key.
  const evidence = <>
    <EvidenceColumn hops={hops} shown={live.shown} selected={selected} onSelect={setSelected} onCloseDetail={() => setSelected(null)}
      graph={graph} JsonView={JsonPane} decision={lastHopTurn?.reply ? { outcome: lastHopTurn.reply.outcome, text: lastHopTurn.reply.text } : null}
      started={hops.length > 0} working={running} flowControls={live} runKey={runKey} active={active} onReplay={live.replay} onSkip={live.skip}
      starterCast={['workflow', 'webverify', 'person']}>
      <RunContinuation hops={hops} mode={mode} />
    </EvidenceColumn>
    {mode === 'real' && <p className="console-empty" data-testid="real-token-redaction">Real: the worker access token is used server-side and redacted from browser evidence. No browser-active token is exposed.</p>}
    {error && <div className="notice" data-tone="error" role="alert"><p className="errorPane">{error}</p></div>}
  </>;
  return <div className={`vtl-agent-route${!hops.length ? ' vtl-agent-route--starter' : ''}${active ? '' : ' vtl-agent-route--workflow'}`} aria-hidden={!active} ref={placeInHost}>
    <ConsoleViews labId="verify-transactions-lab" busy={running} prompts={prompts} usedPrompts={turns.filter((t) => t.mine).map((t) => t.you)}
      agent={agent} intro={CONSOLE_INTRO} graph={graph} externalHeader={externalHeader} onViewChange={(next, extra) => { setConsoleView(next); onViewChange?.(next, extra); }}
      run={{ hops: consoleHops, shown: live.shown, live, selected, onSelect: setSelected, runKey, JsonView: JsonPane, mode, decision: lastHopTurn?.reply?.outcome, error, retry: retryEdit }}
      layoutProps={{ onStartOver: reset, evidence }}
      details={(slot) => <main className="page vtl-details-page" data-testid="agent-evidence-view">{slot}</main>}
    />
  </div>;
}
