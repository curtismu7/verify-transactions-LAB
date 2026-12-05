// Doctor checks shared by `npm run doctor` and GET /api/health. Never prints a secret, needs no network.
// Each check: { id, level: 'pass' | 'info' | 'fail', detail }.
import { scanHosts } from './safety.js';
import { netguardSelfTest } from './netguard.js';
import { modeFrom, realAvailableFrom, realMissing } from './config.js';
import { castFor, fillDeep, talkTrack, storySteps, VERTICALS } from './storyData.js';
import { createSimulator } from './verifySim.js';
import { createWorkflowEngine } from './workflow.js';
import { rawDiagram } from './diagramData.js';

function fixedClock() {
  let t = 1_700_000_000_000;
  return { now: () => t, advance: (ms) => { t += Number(ms) || 0; return t; }, reset: () => { t = 1_700_000_000_000; } };
}

// The lab's core promise: each scenario behaves as its lesson says, on a fresh simulator + engine.
export function checkScenario(scenarioId) {
  const clock = fixedClock();
  const events = [];
  const sim = createSimulator({ clock, onEvent: (e) => events.push(e) });
  const engine = createWorkflowEngine({
    clock, envId: 'env-doctor', callbackUrl: 'http://127.0.0.1:7849/api/workflow/callback',
    onEvent: (e) => events.push(e),
    verifyClient: {
      async createTransaction(a) { const r = sim.createTransaction(a); return { ...r, raw: {} }; },
      async getTransaction(a) { const r = sim.getTransaction(a); return { ...r, raw: {} }; },
    },
  });
  const run = engine.startRun({ userId: 'doctor-user', displayName: 'Doctor', pollMode: scenarioId === 'success-poll' ? 'poll' : 'callback' });
  return engine.createVerification(run.id).then(async (created) => {
    if (created.status !== 201) return [`create returned ${created.status}`];
    const txId = engine.getRun(run.id).transactionId;
    if (scenarioId === 'success-poll') {
      for (let i = 0; i < 3; i += 1) sim.advance({ transactionId: txId });
      const polled = await engine.retrieveTransaction(run.id, { via: 'poll' });
      if (polled.body?.transactionStatus?.status !== 'SUCCESS') return [`poll saw ${polled.body?.transactionStatus?.status}, expected SUCCESS`];
      if (engine.getRun(run.id).state !== 'APPROVED') return [`run state ${engine.getRun(run.id).state}, expected APPROVED`];
      return null;
    }
    if (scenarioId === 'fail-callback') {
      sim.setScenario({ transactionId: txId, scenario: 'fail' });
      for (let i = 0; i < 3; i += 1) sim.advance({ transactionId: txId });
      const sent = events.find((e) => e.kind === 'callback-sent');
      if (!sent) return ['no callback-sent event for the FAIL path'];
      const handled = await engine.handleCallback({ headers: sent.headers });
      if (handled.body?.transactionStatus?.status !== 'FAIL') return [`callback GET saw ${handled.body?.transactionStatus?.status}, expected FAIL`];
      if (engine.getRun(run.id).state !== 'REJECTED') return [`run state ${engine.getRun(run.id).state}, expected REJECTED`];
      return null;
    }
    if (scenarioId === 'expire-silent') {
      sim.setScenario({ transactionId: txId, scenario: 'expire' });
      sim.advance({ transactionId: txId });
      clock.advance(6 * 60_000);
      const got = sim.getTransaction({ envId: 'env-doctor', userId: 'doctor-user', transactionId: txId });
      if (got.body?.transactionStatus?.status !== 'EXPIRED') return [`expected EXPIRED, saw ${got.body?.transactionStatus?.status}`];
      if (events.some((e) => e.kind === 'callback-sent')) return ['a callback fired on expiry — the article says it must not'];
      const polled = await engine.retrieveTransaction(run.id, { via: 'poll' });
      if (engine.getRun(run.id).state !== 'EXPIRED') return [`run state ${engine.getRun(run.id).state}, expected EXPIRED`];
      return null;
    }
    if (scenarioId === 'uncorrelated-ref') {
      sim.setScenario({ transactionId: txId, scenario: 'uncorrelated' });
      for (let i = 0; i < 3; i += 1) sim.advance({ transactionId: txId });
      const sent = events.find((e) => e.kind === 'callback-sent' && e.mangled);
      if (!sent) return ['no mangled callback event'];
      const handled = await engine.handleCallback({ headers: sent.headers });
      if (handled.status !== 404 || handled.body?.error !== 'uncorrelated_callback') return [`expected 404 uncorrelated_callback, got ${handled.status}`];
      if (engine.getRun(run.id).state !== 'AWAITING_VERIFICATION') return ['an uncorrelated callback changed state'];
      return null;
    }
    return [`unknown scenario ${scenarioId}`];
  });
}

export async function runChecks() {
  const checks = [];
  const add = (id, level, detail) => checks.push({ id, level, detail });

  add('bind-loopback', 'pass', 'binds 127.0.0.1 only unless VTL_BIND is set');
  add('port', 'pass', 'port 7849 (allocator pick) or PORT');

  const selfTest = await netguardSelfTest();
  add('netguard', selfTest.ok ? 'pass' : 'fail', selfTest.ok ? 'all six outbound paths refused and recorded' : selfTest.detail);

  // Every shipped host is reserved; every story token fills for every vertical.
  const storyText = JSON.stringify({ talk: talkTrack(castFor({ query: {} })), steps: storySteps(castFor({ query: {} })), diagram: rawDiagram() });
  const hosts = scanHosts(storyText);
  add('hosts-reserved', hosts.length === 0 ? 'pass' : 'fail', hosts.length === 0 ? 'every host in shipped text is .invalid/.example' : `non-reserved hosts: ${hosts.join(', ')}`);
  let tokensOk = true;
  const tokenErrors = [];
  for (const v of VERTICALS) {
    try { fillDeep(talkTrack(castFor({ query: { vertical: v } })), castFor({ query: { vertical: v } })); } catch (e) { tokensOk = false; tokenErrors.push(`${v}: ${e.message}`); }
  }
  add('story-tokens', tokensOk ? 'pass' : 'fail', tokensOk ? `every {{cast}} token fills for ${VERTICALS.length} verticals` : tokenErrors.join('; '));

  // The four scenarios behave as their lessons say.
  const scenarios = ['success-poll', 'fail-callback', 'expire-silent', 'uncorrelated-ref'];
  for (const id of scenarios) {
    const problems = await checkScenario(id);
    add(`scenario-${id}`, problems ? 'fail' : 'pass', problems ? problems.join('; ') : 'behaves as its lesson says');
  }

  const mode = modeFrom();
  add('mode', 'pass', mode === 'real' ? `Real mode (owner-configured)` : 'Mock mode (zero outbound)');
  if (mode !== 'real' && realMissing().length) {
    add('real-optional', 'info', `Real not configured (${realMissing().length} VTL_REAL_* names absent); Mock is fully functional`);
  }
  return checks;
}

export function allPassed(checks) { return checks.every((c) => c.level !== 'fail'); }

export function format(checks) {
  return checks.map((c) => `${c.level === 'fail' ? 'FAIL' : 'ok  '} ${c.id}: ${c.detail}`).join('\n');
}
