// Deployment configuration: the launch MODE switch (rule 18) and the Mock/Real toggle (rule 19).
// Mock is the only fully-offline mode. Real (owner-run) is configured via the lab's own .env
// beside the compose file: VTL_REAL_REGION, VTL_REAL_ENV_ID, VTL_REAL_WORKER_CLIENT_ID,
// VTL_REAL_WORKER_CLIENT_SECRET, VTL_REAL_USER_ID, VTL_REAL_POLICY_ID (owner-verified; agents
// never use live credentials). The secret is write-only: never returned, never logged.
// When Real is not configured, POST /api/mode answers 409 and the toggle is disabled with a how-to tooltip.

export const REAL_ENV_NAMES = ['VTL_REAL_REGION', 'VTL_REAL_ENV_ID', 'VTL_REAL_WORKER_CLIENT_ID', 'VTL_REAL_WORKER_CLIENT_SECRET', 'VTL_REAL_USER_ID', 'VTL_REAL_POLICY_ID'];

// Which real configuration exists (never the values — only whether they are present).
export function realAvailableFrom(env = process.env) {
  return REAL_ENV_NAMES.every((n) => Boolean(env[n]));
}

export function realMissing(env = process.env) {
  return REAL_ENV_NAMES.filter((n) => !env[n]);
}

// The launch mode (rule 18). Default: Real if configured, else Mock.
export function modeFrom(env = process.env) {
  if (env.MODE === undefined || env.MODE === '') return realAvailableFrom(env) ? 'real' : 'mock';
  const m = env.MODE;
  if (m !== 'mock' && m !== 'real') throw new Error(`MODE=${String(m).slice(0, 20)} is not available: this app has mock and real modes`);
  if (m === 'real' && !realAvailableFrom(env)) throw new Error('MODE=real requested but the Real configuration (VTL_REAL_* env) is not present');
  return m;
}

// VTL_HOSTED=1 marks an SE-style hosted build: the mode-modal says "Hosted simulation". Wording only, never behaviour.
export const hostedFrom = (env = process.env) => env.VTL_HOSTED === '1';

// The lab's own identity for /api/health and the shelf.
export const DEMO = { id: 'verify-transactions', name: 'Verify Transactions Lab', version: '0.1.0' };
