// Process entry. Order matters: netguard first (nothing can open a socket before the guard),
// then .env, then doctor, then bind (loopback-only) and listen.
import { fileURLToPath } from 'node:url';
import { modeFrom, realAvailableFrom } from './config.js';

// The lab's own .env must be loaded BEFORE the netguard is installed: the Real-mode allowlist is
// derived from VTL_REAL_REGION. Loading it later would leave Real configured but network-blocked
// (found by the Step 1 review, 2026-12-04).
try { process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url))); } catch { /* no .env: Mock it is */ }

import { installNetguard, realNetguardAllowlist, netguardSelfTest } from './netguard.js';
import { assertBindAllowed, bindHost, resolvePort } from './safety.js';
import { startHttpServer } from './app.js';
import { runChecks, allPassed, format } from './doctor.js';

const env = process.env;

installNetguard(modeFrom(env) === 'real' && realAvailableFrom(env) ? realNetguardAllowlist(env) : []);

const checks = await runChecks();
if (!allPassed(checks)) {
  for (const c of checks.filter((x) => x.level === 'fail')) console.error(`[verify-transactions-lab] refusing to start: ${c.id}: ${c.detail}`);
  process.exit(1);
}

const guard = { attempts: () => installNetguard().attempts.length };
const selfTest = await netguardSelfTest();
if (!selfTest.ok) console.error(`[verify-transactions-lab] netguard self-test FAILED: ${selfTest.detail}`);

const host = assertBindAllowed(bindHost(), env);
const { url } = await startHttpServer({ port: resolvePort(), host, env });
console.log(`[verify-transactions-lab] lab at ${url} (${modeFrom(env)} mode${realAvailableFrom(env) ? ', Real configured' : ', Mock only — zero outbound'})`);
console.log(`[verify-transactions-lab] health: ${url}api/health`);
setInterval(() => {
  const n = guard.attempts();
  if (n > 0) console.warn(`[verify-transactions-lab] netguard blocked ${n} outbound attempt(s)`);
}, 60_000).unref();
