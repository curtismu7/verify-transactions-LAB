import React, { useCallback, useEffect, useMemo, useState } from 'react';
import TopMenu, { applyFontSize } from './top-menu/TopMenu.jsx';
import ModeModal from './mode-modal/ModeModal.jsx';
import TalkTrackDialog from './talk-track/TalkTrackDialog.jsx';
import { api, ApiError } from './api.js';
import RunIt from './views/RunIt.jsx';
import DiagramView from './views/DiagramView.jsx';
import WebVerifyView from './views/WebVerifyView.jsx';
import LearnView from './views/LearnView.jsx';
import ChatView from './views/ChatView.jsx';

const TABS = [
  { id: 'chat', label: 'Chat' },
  { id: 'run', label: 'Run it' },
  { id: 'diagram', label: 'Diagram' },
  { id: 'webverify', label: 'Web Verify' },
  { id: 'learn', label: 'Learn' },
];

export default function App() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('chat');
  const [theme, setTheme] = useState(() => localStorage.getItem('vtl.theme') || 'auto');
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('vtl.fontSize') || 'M');
  const [present, setPresent] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [talk, setTalk] = useState([]);
  const [vertical, setVertical] = useState(null);
  const [verticals, setVerticals] = useState([]);
  const [shelfUrl, setShelfUrl] = useState(null);
  const [version, setVersion] = useState(null);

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
      setError(null);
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

  const switchMode = useCallback(async (next) => {
    try {
      await api.setMode(next);
    } catch (e) {
      // 409 real-not-configured: keep the toggle honest; the tooltip already says why.
      if (!(e instanceof ApiError)) setError(String(e.message));
    }
    await loadInfo();
  }, [loadInfo]);

  const onReset = useCallback(async () => {
    try { await api.reset(); } catch { /* reset of a not-running lab is harmless */ }
    await loadInfo();
    window.dispatchEvent(new CustomEvent('vtl:reset'));
  }, [loadInfo]);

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
      <header className="shell-bar" data-testid="shell-bar">
        <div className="shell-bar__brand">
          <span className="shell-bar__name">Verify Transactions Lab</span>
          {!present && (
            <span className="chip" data-tone="info" title="The integration pattern this lab teaches">
              two API calls · poll or callback
            </span>
          )}
        </div>
        <TopMenu
          mode={{ value: mode, onChange: switchMode, realAvailable, realHint, realHintAlways: true }}
          vertical={verticals.length ? { value: vertical || verticals[0], onChange: setVertical, options: verticals } : undefined}
          theme={{ value: theme, onChange: setTheme }}
          fontSize={{ value: fontSize, onChange: setFontSize }}
          present={{ active: present, onToggle: () => setPresent((p) => !p), label: 'Present (P)' }}
          talkTrack={{ active: talkOpen, onToggle: () => setTalkOpen((t) => !t) }}
          shelfUrl={shelfUrl || undefined}
          version={version ? `v${version}` : undefined}
          onReset={onReset}
        >
          {/* The lab's nav rides the TopMenu children slot: one row from 900px, the phone menu sheet below 600px. */}
          <nav className="shell-nav shell-bar__nav" aria-label="Lab sections" data-testid="shell-nav">
            {TABS.map((t) => (
              <a
                key={t.id}
                href={`#${t.id}`}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={(e) => { e.preventDefault(); setTab(t.id); }}
              >
                {t.label}
              </a>
            ))}
          </nav>
        </TopMenu>
      </header>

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

      <main className="page" id="tabpanel">
        {!present && (
          <>
            <h1>Identity verification without the integration tax</h1>
            <p className="lede">
              A workflow that already owns its process adds PingOne identity verification with two API
              operations — create a Verify transaction, then retrieve it. The optional completion
              callback is a knock on the door, not the result: the GET is always the source of truth.
            </p>
          </>
        )}

        <div className="tabs" role="tablist" aria-label="Lab views">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {present && talk.length > 0 && (
          <aside className="presenter-say" data-testid="presenter-say" aria-label="Presenter notes">
            {talk.map((t) => <p key={t.id}><strong>{t.title}.</strong> {t.say}</p>)}
          </aside>
        )}

        {tab === 'chat' && <ChatView mode={mode} vertical={vertical || 'airlines'} present={present} />}
        {tab === 'run' && <RunIt mode={mode} vertical={vertical || 'airlines'} present={present} />}
        {tab === 'diagram' && <DiagramView vertical={vertical || 'airlines'} present={present} />}
        {tab === 'webverify' && <WebVerifyView mode={mode} />}
        {tab === 'learn' && <LearnView info={info} />}
      </main>

      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={talk} />
    </div>
  );
}
