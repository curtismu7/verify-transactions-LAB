// The Express app: API routes + static web. Wires the pure core (verifySim, workflow) to HTTP.
// Mode rules (19/2/26): GET /api/info, POST /api/mode with exactly {source}, 409 when Real is
// unconfigured. Every JSON error is named: {error, message} (rule 23).
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostGuard, writeGuard, inert, isValidId } from './safety.js';
import { modeFrom, realAvailableFrom, realMissing, hostedFrom } from './config.js';
import { newTrace } from './trace.js';
import { workspaceFrom, DEFAULT_WORKSPACE } from './workspaces.js';
import { workspaceState, createStores } from './stores.js';
import { createSimulator, SCENARIOS, defaultPolicies } from './verifySim.js';
import { createWorkflowEngine } from './workflow.js';
import { createVerifyClient } from './verifyClient.js';
import { createRealTransport } from './realTransport.js';
import healthRouter, { markHealth } from './health.js';
import { buildRunRecord, outcomeFor, messageFor, actorFor, LAYER_FOR } from './runLog.js';
import { buildDiagram, rawDiagram, DIAGRAM_NAMES } from './diagramData.js';
import { castFor, fillDeep, talkTrack, storySteps, VERTICALS, DEFAULT_VERTICAL } from './storyData.js';
import { shelfInfo } from './shelfLink.js';
import { CAST_OVERRIDES } from './customerConfig.js';
import { hopsOf } from './hopsOf.js';
import { readIntent, runChatCase } from './chatCases.js';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');

export function createApp(env = process.env, { fetchImpl = globalThis.fetch } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  // customer.config.json (optional, git-ignored) overrides the cast values; read once at boot.
  app.locals.castOverrides = CAST_OVERRIDES(process.env.CUSTOMER_CONFIG
    || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../customer.config.json'));

  const stores = createStores();
  // Rule 19: the mode is a runtime switch (the toggle must work without a restart). It starts at
  // the launch mode (MODE env; default Real if configured, else Mock) and POST /api/mode changes
  // it. Switching to Real is refused 409 while the VTL_REAL_* configuration is absent.
  let currentMode = modeFrom(env);
  const mode = () => currentMode;
  const realAvailable = () => realAvailableFrom(env);
  // Callback correlation crosses workspaces: PingOne's completion callback carries only the
  // app's x-verification-ref (no workspace, no transaction id). The ref -> workspace registry is
  // lab-global; refs are 192-bit random values minted by this lab, so one workspace's ref never
  // collides with another's. Found by the Step 1 review (2026-12-04).
  const refWorkspaces = new Map(); // verificationRef -> workspace name

  // The pieces. Each workspace gets its own simulator + engine so visitors never collide (rule 13).
  function labFor(req, { workspace } = {}) {
    const wsName = workspace || workspaceFrom(req);
    const ws = workspaceState(stores, wsName);
    const events = ws.get('events', () => []);
    const pushEvent = (e) => {
      events.push(e);
      if (events.length > 2000) events.splice(0, events.length - 2000); // bounded memory, rule 27 feed
      return e;
    };
    // The same workspace may be visited in several browser tabs. A captured epoch lets one Reset
    // retire this request's work without letting an older request disable that later Reset.
    if (!ws.has('epoch')) ws.set('epoch', 0);
    const epoch = ws.get('epoch', () => 0);
    const current = () => ws.get('epoch', () => 0) === epoch;
    if (!ws.has('lab')) {
      const clock = { offsetMs: 0 };
      clock.now = () => clock.offsetMs + Date.now();
      clock.advance = (ms) => { clock.offsetMs += Number(ms) || 0; return clock.offsetMs + Date.now(); };
      clock.reset = () => { clock.offsetMs = 0; };
      const simulator = createSimulator({ clock, onEvent: (e) => {
        if (current()) pushEvent({ at: new Date(clock.now()).toISOString(), ...e });
      } });
      const realTransport = createRealTransport(env, fetchImpl);
      const verifyClient = createVerifyClient({ mode, simulator, real: realTransport });
      const callbackUrl = `http://127.0.0.1:${env.PORT || 7849}/api/workflow/callback`;
      const engine = createWorkflowEngine({
        verifyClient, clock, envId: env.VTL_REAL_ENV_ID || 'env-lab', callbackUrl,
        onEvent: (e) => { if (current()) pushEvent(e); },
        real: () => mode() === 'real',
      });
      ws.set('lab', { clock, simulator, engine, verifyClient, realConfig: { userId: env.VTL_REAL_USER_ID, policyId: env.VTL_REAL_POLICY_ID } });
    }
    return { wsName, mode, current, epoch, envId: env.VTL_REAL_ENV_ID || 'env-lab', ...ws.get('lab') };
  }

  const api = express.Router();

  function resetWorkspace(ws, wsName) {
    // Invalidate awaits before clearing their objects. Accepted upstream work cannot be recalled,
    // but its late answer cannot restore a transaction owned by the old mode or generation.
    if (ws.has('epoch')) ws.set('epoch', ws.get('epoch', () => 0) + 1);
    if (ws.has('lab')) {
      const lab = ws.get('lab');
      lab.simulator.reset();
      lab.engine.reset();
      lab.clock.reset();
    }
    ws.reset();
    for (const [ref, name] of [...refWorkspaces]) if (name === wsName) refWorkspaces.delete(ref);
  }

  // ---- Mode (rules 19 / 2 / 26) ----
  api.get('/info', (_req, res) => {
    res.json({
      app: 'verify-transactions-lab',
      source: mode(),
      realAvailable: realAvailable(),
      realMissing: realMissing(env),
      hosted: hostedFrom(env),
      workspace: DEFAULT_WORKSPACE,
      help: realAvailable() ? undefined : 'Real mode needs the lab\u2019s own .env beside docker-compose.yml: VTL_REAL_REGION, VTL_REAL_ENV_ID, VTL_REAL_WORKER_CLIENT_ID, VTL_REAL_WORKER_CLIENT_SECRET, VTL_REAL_USER_ID, VTL_REAL_POLICY_ID (owner sets these; never committed).',
    });
  });

  api.post('/mode', (req, res) => {
    if (req.body === null || typeof req.body !== 'object' || !('source' in req.body) || Object.keys(req.body).length !== 1) {
      return res.status(400).json({ error: 'bad-request', message: 'Body must be exactly {source: "mock"|"real"}.' });
    }
    const source = req.body.source;
    if (source !== 'mock' && source !== 'real') {
      return res.status(400).json({ error: 'bad-request', message: 'source must be "mock" or "real".' });
    }
    if (source === 'real' && !realAvailable()) {
      return res.status(409).json({ error: 'real-not-configured', message: 'Real mode is not configured. Add the VTL_REAL_* settings to this lab\u2019s .env (see /api/info help).', missing: realMissing(env) });
    }
    // A run must never execute create under one transport and retrieve under another. A genuine
    // mode change retires every workspace's demo transactions; selecting the active mode is a no-op.
    if (source !== currentMode) {
      currentMode = source; // the toggle switches at runtime; no restart (rule 19)
      for (const [wsName, ws] of stores.workspaces) resetWorkspace(workspaceState(stores, wsName), wsName);
    }
    return res.json({ source: currentMode, switched: true });
  });

  // ---- Scenario + policy catalogs ----
  api.get('/scenarios', (_req, res) => {
    res.json({ scenarios: Object.values(SCENARIOS), policies: defaultPolicies() });
  });

  // ---- Workflow runs (the calling application) ----
  api.post('/workflow/requests', (req, res) => {
    const lab = labFor(req);
    const { userId, displayName, policyId, notify, pollMode } = req.body || {};
    if (typeof userId !== 'string' || !isValidId(userId)) {
      return res.status(400).json({ error: 'bad-user-id', message: 'userId must be a string PingOne user id (letters, digits, dots, dashes).' });
    }
    const run = lab.engine.startRun({
      userId: String(userId), displayName: inert(displayName || '', 200),
      policyId: policyId ? String(policyId) : null,
      notify: notify !== false,
      pollMode: pollMode === 'callback' ? 'callback' : 'poll',
    });
    // Register the run's correlation reference lab-globally so PingOne's workspace-blind callback
    // can find it (see refWorkspaces above).
    refWorkspaces.set(run.verificationRef, lab.wsName);
    markHealth('ready');
    res.status(201).json({ run });
  });

  api.post('/workflow/requests/:id/create-verification', async (req, res) => {
    const lab = labFor(req);
    const trace = newTrace();
    const result = await lab.engine.createVerification(req.params.id);
    if (result.status !== 201) return res.status(result.status).json(result.body);
    res.status(201).json({ ...result.body, traceparent: trace.traceparent });
  });

  api.post('/workflow/requests/:id/poll', async (req, res) => {
    const lab = labFor(req);
    const result = await lab.engine.retrieveTransaction(req.params.id, { via: 'poll' });
    const run = lab.engine.getRun(req.params.id);
    if (result.status !== 200) return res.status(result.status).json(result.body);
    res.json({ run, transaction: result.body, traceparent: result.traceparent || null });
  });

  // The completion callback receiver. PingOne makes a GET with the correlation header; it is a
  // signal, not a result. Returns 404 for uncorrelated references. The workspace comes from the
  // lab-global ref registry, not from the request: the callback carries no workspace.
  api.get('/workflow/callback', async (req, res) => {
    const ref = String(req.headers['x-verification-ref'] || '');
    const wsName = refWorkspaces.get(ref);
    const lab = labFor(req, { workspace: wsName || undefined });
    const result = await lab.engine.handleCallback({ headers: req.headers });
    return res.status(result.status).json(result.body);
  });

  api.get('/workflow/requests', (req, res) => {
    const lab = labFor(req);
    res.json({ runs: lab.engine.listRuns() });
  });

  api.get('/workflow/requests/:id', (req, res) => {
    const lab = labFor(req);
    const run = lab.engine.getRun(req.params.id);
    if (!run) return res.status(404).json({ error: 'not_found', message: 'No such workflow run.' });
    res.json({ run });
  });

  // ---- Web Verify (the person's side, simulated in Mock) ----
  api.get('/webverify/transactions', (req, res) => {
    const lab = labFor(req);
    const all = lab.simulator.list();
    res.json({
      transactions: all.map((t) => ({
        id: t.id, userId: t.userId, policyId: t.policyId, status: t.status,
        createdAt: t.createdAt, expiresAt: t.expiresAt, scenario: t.scenario, callbackArmed: Boolean(t.callback),
        // Demo-only: the reference the armed callback carries, so the UI can deliver the knock
        // (in Real, PingOne itself makes that GET against the app's callback URL).
        callbackRef: t.callback?.headers?.['x-verification-ref'] || null,
      })),
    });
  });

  api.post('/webverify/transactions/:id/scenario', (req, res) => {
    const lab = labFor(req);
    const ok = lab.simulator.setScenario({ transactionId: req.params.id, scenario: String(req.body?.scenario || '') });
    if (!ok) return res.status(400).json({ error: 'bad-scenario', message: `scenario must be one of ${Object.keys(SCENARIOS).join(', ')}.` });
    const t = lab.simulator.getTransactionRecord(req.params.id);
    res.json({ id: t.id, scenario: t.scenario });
  });

  api.post('/webverify/transactions/:id/advance', (req, res) => {
    const lab = labFor(req);
    const r = lab.simulator.advance({ transactionId: req.params.id });
    if (!r.ok) return res.status(404).json({ error: 'not_found', message: 'No such Verify transaction.' });
    const t = lab.simulator.getTransactionRecord(req.params.id);
    res.json({ id: t.id, status: r.status, changed: r.changed });
  });

  // ---- Run observability (rule 27): what a run leaves behind ----
  api.get('/runs/events', (req, res) => {
    const { wsName, clock } = labFor(req);
    const ws = workspaceState(stores, wsName);
    const events = ws.get('events', () => []);
    res.json({ events: events.slice(-500), demoTimeOffsetMs: clock ? clock.now() - Date.now() : 0 });
  });

  // The shared RunObservability record for the latest run (rule 27): six layers, honest origins.
  api.get('/runs/record', async (req, res) => {
    const { wsName } = labFor(req);
    const ws = workspaceState(stores, wsName);
    const raw = ws.get('events', () => []);
    const source = mode();
    // Map the lab's raw events onto panel rows (layer, outcome, message, actor) once, in time order.
    const events = raw.map((e) => ({
      ...e,
      actor: actorFor(e),
      message: messageFor(e),
      layer: LAYER_FOR[e.kind] || 'gateway',
      outcome: outcomeFor(e.kind),
    }));
    const latest = [...events].reverse().find((e) => e.kind === 'run-started');
    const runId = latest ? latest.runId : 'no-run-yet';
    const since = latest ? latest.at : null;
    const scoped = since ? events.filter((e) => e.at >= since) : [];
    try {
      const record = await buildRunRecord({ events: scoped, runId, source });
      res.set('Cache-Control', 'no-store');
      res.json(record);
    } catch (e) {
      res.status(500).json({ error: 'record-failed', message: String(e.message || e).slice(0, 300) });
    }
  });

  // ---- Diagram (rule 17): diagram-studio/1 data loaded by name, cast-filled ----
  api.get('/diagram', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const name = DIAGRAM_NAMES.includes(req.query.name) ? req.query.name : DIAGRAM_NAMES[0];
    try {
      res.json(buildDiagram(castFor(req), name));
    } catch (e) {
      res.status(500).json({ error: 'diagram-invalid', message: String(e.message || e).slice(0, 200) });
    }
  });

  // ---- Story + talk track + verticals (rules 3 / 10 / 12) ----
  api.get('/verticals', (_req, res) => {
    res.json({ verticals: VERTICALS, default: DEFAULT_VERTICAL });
  });

  api.get('/story', (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const cast = castFor(req);
      res.json({ vertical: cast.vertical, steps: fillDeep(storySteps(cast), cast), diagram: rawDiagram().id });
    } catch (e) {
      res.status(500).json({ error: 'story-token', message: String(e.message || e).slice(0, 200) });
    }
  });

  api.get('/talk-track', (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const cast = castFor(req);
      res.json({ vertical: cast.vertical, steps: fillDeep(talkTrack(cast), cast) });
    } catch (e) {
      res.status(500).json({ error: 'talk-track-token', message: String(e.message || e).slice(0, 200) });
    }
  });

  // ---- Shelf link (the header's Shelf button; null when unconfigured) ----
  api.get('/shelf', (_req, res) => {
    res.json(shelfInfo(env));
  });

  // ---- The chat (criterion 21): one endpoint the agent's turn runs. It executes the same workflow
  // run the Run-it tab drives — create the transaction, complete Web Verify per the request's
  // wording, and resolve by poll or callback — and answers with the run's hops (demo-hop/1) and a
  // reply derived from what actually happened. The visitor's words choose the scenario; the reply
  // comes only from the run. Text the lab cannot act on gets a question and sends nothing.
  api.post('/chat', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const lab = labFor(req);
    const said = String(req.body?.text || '').trim();
    if (!said) return res.status(400).json({ error: 'bad-request', message: 'Type a request first.' });
    const read = readIntent(said);
    // A continuation names its own workspace-limited run; never guess another conversation's run.
    if (read.case === 'again') read.runId = isValidId(req.body?.runId) ? req.body.runId : null;
    // Chat runs need the same workspace-blind receiver correlation as Run-it runs.
    read.onStart = (run) => { if (lab.current()) refWorkspaces.set(run.verificationRef, lab.wsName); };
    if (read.question) return res.json({ question: read.question });
    try {
      const result = await runChatCase(lab, read, req);
      if (!lab.current() || result.body?.error === 'run-reset') return res.status(409).json({ error: 'run-reset', message: 'Reset retired this request. No state was changed; start a new verification.' });
      return res.json(result);
    } catch (e) {
      res.status(502).json({ error: 'run-failed', message: String(e.message || e).slice(0, 300) });
    }
  });

  // The chat's greeting data (criterion 21): the starter card's words, the Try-one chips and the
  // All-prompts picker, all from the story data.
  api.get('/chat/starter', (req, res) => {
    const cast = castFor(req);
    const cap = (s) => String(s || '').replace(/^\w/, (c) => c.toUpperCase());
    res.json({
      agent: { name: `${cast.castBrand} verification agent`, actingFor: `${cast.castPerson || 'a person'} · ${cast.castActor}` },
      starter: {
        title: `Ask me to verify ${cast.castPerson || 'someone'}`,
        blurb: `Type it in your own words, or pick a prompt below. ${cap(cast.castBrand)}'s workflow verifies identity before ${cast.castHighValue} can proceed — I run the two Verify operations and the result comes only from the GET.`,
      },
      chips: [
        { id: 'success', text: 'Verify Jordan Avery with a poll' },
        { id: 'callback', text: 'Run the callback flow' },
        { id: 'fail', text: 'Let the verification fail' },
      ],
      picker: [
        { label: 'Runs here', items: [
          { id: 'success', text: 'Verify Jordan Avery with a poll' },
          { id: 'callback', text: 'Run the callback flow' },
        ] },
        { label: 'The hard cases', items: [
          { id: 'fail', text: 'Let the verification fail' },
          { id: 'expire', text: 'Let them abandon it (expiry, no callback)' },
          { id: 'uncorrelated', text: 'Send a wrong reference' },
        ] },
      ],
    });
  });

  // ---- Reset (restores runs, simulator, events and demo time) ----
  api.post('/reset', (req, res) => {
    const { wsName } = labFor(req);
    const ws = workspaceState(stores, wsName);
    resetWorkspace(ws, wsName);
    res.json({ reset: true, workspace: wsName });
  });

  app.use('/api', hostGuard, writeGuard, api);
  app.use('/api/health', hostGuard, healthRouter(env, mode));

  // Unknown API routes and unsupported methods answer named JSON, never Express's HTML page (rule 23).
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'no-such-api', message: `No API route ${req.method} ${req.path}.` });
  });

  // Static web (built by the web workspace; absent in a server-only checkout).
  app.use(express.static(webRoot));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(webRoot, 'index.html'), (err) => {
      if (err) res.status(404).json({ error: 'no-web-build', message: 'The web workspace is not built yet (npm run build -w web).' });
    });
  });

  // Named JSON errors, never HTML (rule 23). Oversized or too-deep bodies are 400, not 500.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof RangeError || err.type === 'entity.parse.failed' || err.type === 'entity.too.large' || err.type === 'parameters.too.many') {
      return res.status(400).json({ error: 'bad-json', message: 'Request body is not valid JSON, or is too large or too deeply nested.' });
    }
    return res.status(500).json({ error: 'internal', message: 'Unexpected server error.' });
  });

  return app;
}

export async function startHttpServer({ port, host, env = process.env }) {
  const app = createApp(env);
  const server = app.listen(port, host);
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  return { server, url: `http://${host}:${port}/` };
}
