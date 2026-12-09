import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ShellBar from './top-menu/ShellBar.jsx';
import ModeModal from './mode-modal/ModeModal.jsx';
import TalkTrackDialog from './talk-track/TalkTrackDialog.jsx';
import { api, ApiError } from './api.js';
import RunIt from './views/RunIt.jsx';
import DiagramView from './views/DiagramView.jsx';
import WebVerifyView from './views/WebVerifyView.jsx';
import LearnView from './views/LearnView.jsx';
import ChatView from './views/ChatView.jsx';

const TABS = [
  { id: 'console', label: 'Console' },
  { id: 'run', label: 'Run it' },
  { id: 'diagram', label: 'Diagram' },
  { id: 'webverify', label: 'Web Verify' },
  { id: 'learn', label: 'Learn' },
];

export default function App() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('console');
  const [theme, setTheme] = useState(() => localStorage.getItem('vtl.theme') || 'auto');
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('vtl.fontSize') || 'M');
  const [present, setPresent] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [talk, setTalk] = useState([]);
  const [vertical, setVertical] = useState(null);
  const [verticals, setVerticals] = useState([]);
  const [shelfUrl, setShelfUrl] = useState(null);
  const [version, setVersion] = useState(null);
  const [kitExtra, setKitExtra] = useState(null);
  const kitDestination = useRef('console');
  const pendingKitScroll = useRef(false);
  const agentHost = useRef(null);
  const agentReset = useRef(null);
  const committedMode = useRef(null);
  const modeQueue = useRef(Promise.resolve());
  const retireQueue = useRef(Promise.resolve());
  const agentEpoch = useRef(0);
  const resetRequests = useRef(new Map());
  committedMode.current = info?.source || null;
  const advanceAgentEpoch = useCallback(() => {
    agentEpoch.current += 1;
    agentReset.current?.();
    return agentEpoch.current;
  }, []);
  const placeAgent = useCallback((node) => {
    if (node && agentHost.current && node.parentNode !== agentHost.current) agentHost.current.appendChild(node);
  }, []);
  const returnToConsole = useCallback(() => {
    const button = document.querySelector('[data-testid="extra-view-switch"], [data-testid="extra-view-switch-sheet"]');
    if (button?.textContent?.includes('Console view')) button.click();
  }, []);

  // Rule 29: the browser tab names what the demo shows (jsdom does not read index.html's title).
  useEffect(() => {
    document.title = 'Verify Transactions Lab — identity verification with two API calls';
  }, []);

  // Presenter mode: P toggles, Escape leaves (the cimd pattern). Keys with a modifier, auto-repeat
  // and keys typed into a field are ignored, so typing "p" in the user-id box never toggles it.
  useEffect(() => {
    const onKey = (event) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
      if (event.key === 'p' || event.key === 'P') setPresent((p) => !p);
      else if (event.key === 'Escape') setPresent(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadInfo = useCallback(async () => {
    try {
      const i = await api.info();
      setInfo(i);
      // A refresh reports mode availability; it must not erase a just-displayed operation failure.
    } catch (e) {
      setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
    }
  }, []);

  useEffect(() => { loadInfo(); }, [loadInfo]);

  useEffect(() => {
    api.verticals().then((v) => { setVerticals(v.verticals); setVertical((cur) => cur || v.default); }).catch(() => {});
    api.talkTrack().then((t) => setTalk(t.steps)).catch(() => {});
    api.shelf().then((s) => setShelfUrl(s.shelfUrl)).catch(() => {});
    fetch('/api/health').then((r) => r.json()).then((h) => setVersion(h?.demo?.version)).catch(() => {});
  }, []);

  useEffect(() => {
    const t = theme === 'dark' ? 'dark' : theme === 'light' ? 'light' : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = t;
    localStorage.setItem('vtl.theme', theme);
  }, [theme]);

  useEffect(() => {
    const sizes = { S: '14px', M: '16px', L: '18px' };
    document.documentElement.style.fontSize = sizes[fontSize] || '16px';
    localStorage.setItem('vtl.fontSize', fontSize);
  }, [fontSize]);

  const mode = info?.source || 'mock';
  const realAvailable = Boolean(info?.realAvailable);

  const retireWorkspace = useCallback((operation, { preserveOnFailure = false } = {}) => {
    const retire = () => {
      returnToConsole();
      const epoch = advanceAgentEpoch();
      window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete: false, epoch } }));
      return epoch;
    };
    if (!preserveOnFailure) retire();
    const requestedEpoch = agentEpoch.current;
    // Mode and Reset share one server operation queue. A Reset entered after a mode selection
    // cannot overtake that transition and let it erase the post-Reset conversation.
    const previous = retireQueue.current;
    const current = previous.catch(() => {}).then(async () => {
      const result = await operation();
      // A newer Reset owns the UI and has already cleared it. The earlier mode must not clear a
      // second time when it completes. A failure never retires the existing conversation.
      if (preserveOnFailure && requestedEpoch === agentEpoch.current
        && resetRequests.current.get(requestedEpoch) === current) retire();
      return result;
    });
    const epoch = agentEpoch.current;
    retireQueue.current = current;
    resetRequests.current.set(epoch, current);
    const notify = (resetComplete) => {
      window.dispatchEvent(new CustomEvent('vtl:reset', { detail: { resetComplete, epoch } }));
      if (resetRequests.current.get(epoch) === current) resetRequests.current.delete(epoch);
    };
    current.then(() => notify(true), () => notify(false));
    return current;
  }, [advanceAgentEpoch, returnToConsole]);

  const switchMode = useCallback((next) => {
    // Serialize selections from this browser; the server independently retires old transport runs.
    modeQueue.current = modeQueue.current.then(async () => {
      const beforeMode = committedMode.current;
      if (beforeMode === next) return;
      try {
        await retireWorkspace(() => api.setMode(next), { preserveOnFailure: true });
        // ChatView consumes this epoch rather than clearing the same successful transition twice.
      } catch (e) {
        // 409 real-not-configured: keep the existing run and toggle honest; the tooltip says why.
        setError(e instanceof ApiError ? `${e.error}: ${e.message}` : String(e.message));
      }
      await loadInfo();
    });
    return modeQueue.current;
  }, [loadInfo, retireWorkspace]);

  const onReset = useCallback(() => {
    // Clear first and bind the conversation epoch to this Reset. A prompt submitted now waits for
    // the server Reset, and a second Reset cannot be overtaken by the first one's slow completion.
    retireWorkspace(api.reset);
    // The shared Start over bridge also calls ChatView.reset; both invalidations are idempotent.
  }, [retireWorkspace]);

  const beforeChat = useCallback(async () => {
    // A second selection queued behind a successful first mode has no retireWorkspace gate yet.
    // Settle its server operation and info refresh before choosing the prompt's reset epoch: a
    // prompt typed in this window is invalidated by that mode instead of entering a soon-reset run.
    await modeQueue.current.catch(() => {});
    const epoch = agentEpoch.current;
    const request = resetRequests.current.get(epoch);
    if (!request) return true;
    try {
      await request;
      // A later Reset/queued mode change owns the conversation now; this prompt must not overtake it.
      return agentEpoch.current === epoch;
    } catch { return false; }
  }, []);
  const onConsoleViewChange = useCallback((next, extra) => {
    if (kitDestination.current !== next) pendingKitScroll.current = true;
    kitDestination.current = next;
    setKitExtra(extra);
  }, []);
  React.useLayoutEffect(() => {
    // Extra state is committed with the destination. Start at its heading after a deep Console
    // scroll; the mounted agent, conversation and run are not reset or reconstructed.
    if (!pendingKitScroll.current) return;
    pendingKitScroll.current = false;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [kitExtra]);
  const selectTab = useCallback((next) => {
    setTab(next);
    if (next !== 'console') setKitExtra(null);
  }, []);

  const realHint = useMemo(() => (
    info?.help || 'Real mode needs the owner\u2019s PingOne settings in this lab\u2019s .env (see the Learn tab).'
  ), [info]);

  if (error && !info) {
    return (
      <div className="page">
        <h1>Verify Transactions Lab</h1>
        <div className="notice" data-tone="error" role="alert">
          <p className="errorPane">{error}</p>
          <p>The lab API did not answer. Start it with <code>npm start</code>, then reload.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`app${present ? ' presenter' : ''}`} data-testid="app-root">
      <ShellBar
        brand={{ logo: { src: 'branding/ping-identity.svg', alt: 'Ping Identity', width: 138, height: 24 }, name: 'Verify Transactions Lab', href: '#console' }}
        nav={{ items: TABS, current: tab, onSelect: selectTab }}
        mode={{ value: mode, onChange: switchMode, realAvailable, realHint, realHintAlways: true }}
        vertical={verticals.length ? { value: vertical || verticals[0], onChange: setVertical, options: verticals } : undefined}
        theme={{ value: theme, onChange: setTheme }}
        fontSize={{ value: fontSize, onChange: setFontSize }}
        present={{ active: present, onToggle: () => setPresent((p) => !p), label: 'Present (P)' }}
        talkTrack={{ active: talkOpen, onToggle: () => setTalkOpen((t) => !t) }}
        shelfUrl={shelfUrl || undefined}
        version={version ? `v${version}` : undefined}
        onReset={onReset}
        extra={tab === 'console' ? kitExtra : null}
      />

      {/* The shared modal reads `mode` and `lines` (mode-modal/README.md). null while /api/info is in flight,
          so a lab started in Real never opens on MOCK. Own storageKey: every lab behind the proxy shares one origin. */}
      <ModeModal
        mode={info ? mode : null}
        storageKey="vtl-mode"
        lines={{
          mock: 'Everything here is simulated in this lab: the PingOne Verify service, the transaction states and Web Verify are in-process mocks. No outbound call leaves this machine.',
          real: 'Real mode calls your own PingOne environment with the two Verify operations. The person completes Web Verify in their own browser.',
        }}
      />

      <div id="tabpanel">
        {present && talk.length > 0 && (
          <aside className="presenter-say" data-testid="presenter-say" aria-label="Presenter notes">
            {talk.map((t) => <p key={t.id}><strong>{t.title}.</strong> {t.say}</p>)}
          </aside>
        )}

        {tab === 'run' && <main className="page"><RunIt mode={mode} vertical={vertical || 'airlines'} present={present} /></main>}
        {tab === 'diagram' && <main className="page"><DiagramView vertical={vertical || 'airlines'} present={present} /></main>}
        {tab === 'webverify' && <main className="page"><WebVerifyView mode={mode} /></main>}
        {tab === 'learn' && <main className="page"><LearnView info={info} /></main>}
      {error && info && <div className="page"><div className="notice" data-tone="error" role="alert"><p className="errorPane">{error}</p></div></div>}
      </div>
      {/* Above every workflow route: this React owner never unmounts. Workflow-only pages hide it accessibly. */}
      <div ref={agentHost} style={{ display: 'contents' }} data-testid="persistent-agent-host" />
      <ChatView mode={mode} previousMode={committedMode.current} agentEpoch={agentEpoch.current} vertical={vertical || 'airlines'} resetRef={agentReset} beforeChat={beforeChat} externalHeader onViewChange={onConsoleViewChange} active={tab === 'console'} onHost={placeAgent} />
      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={talk} />
    </div>
  );
}
