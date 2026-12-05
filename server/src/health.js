// GET /api/health — the demo-health/1 contract (see demo-shelf docs/health-contract.md).
// Public, GET only, no counts, no message text, under 4 KB.
import express from 'express';
import { DEMO, modeFrom } from './config.js';

let last = { state: 'unknown', at: null };

export function markHealth(state) { last = { state, at: new Date().toISOString() }; }
markHealth('ready');

export default function healthRouter(env = process.env, modeFn) {
  const router = express.Router();
  const runtimeMode = modeFn || (() => modeFrom(env));
  router.get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      schema: 'demo-health/1',
      at: last.at,
      state: last.state,
      // "live" only while the lab actually runs in Real mode (it can switch at runtime, rule 19).
      runtime: runtimeMode() === 'real' ? 'live' : 'offline',
      demo: DEMO,
    });
  });
  return router;
}
