// The RunObservability record contract (rule 27): six layers, honest origins, no invented rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRunRecord, outcomeFor, messageFor, actorFor, LAYER_FOR } from '../src/runLog.js';
import { assertRunObservability } from '../src/runObservability.js';

const at = (s) => `2026-12-05T01:00:0${s}.000Z`;

test('a mock success run builds a record that passes the shared assert', async () => {
  const events = [
    { at: at('0'), kind: 'run-started', runId: 'run-1', userId: 'user-1', pollMode: 'poll' },
    { at: at('1'), kind: 'transaction-created', runId: 'run-1', userId: 'user-1', transactionId: 'tx-1' },
    { at: at('2'), kind: 'transaction-created', userId: 'user-1', transactionId: 'tx-1', status: 'REQUESTED' },
    { at: at('3'), kind: 'transaction-advanced', transactionId: 'tx-1', status: 'INITIATED' },
    { at: at('4'), kind: 'transaction-completed', transactionId: 'tx-1', status: 'SUCCESS' },
    { at: at('5'), kind: 'transaction-retrieved', runId: 'run-1', transactionId: 'tx-1', status: 'SUCCESS', via: 'poll' },
    { at: at('6'), kind: 'verification-succeeded', runId: 'run-1', transactionId: 'tx-1' },
  ];
  const rows = events.map((e) => ({ ...e, actor: actorFor(e), message: messageFor(e), layer: LAYER_FOR[e.kind], outcome: outcomeFor(e.kind) }));
  const record = await buildRunRecord({ events: rows, runId: 'run-1', source: 'mock' });
  assert.equal(record.source, 'mock');
  assert.equal(record.excerpt, true);
  assert.deepEqual(assertRunObservability(record), [], `assert problems: ${JSON.stringify(assertRunObservability(record))}`);
  assert.ok(record.rows.length >= events.length);
  const layers = new Set(record.rows.map((r) => r.layer));
  for (const l of ['person', 'gateway', 'resource']) assert.ok(layers.has(l), `layer ${l} present`);
  // No raw event kinds leak through as messages.
  for (const r of record.rows) assert.ok(!/^(transaction|callback|webverify|run)-?\w*$/.test(r.message), `raw kind leaked: ${r.message}`);
  // The outcome lands in the resource layer as allowed.
  const outcome = record.rows.find((r) => r.layer === 'resource' && r.origin !== 'not-logged');
  assert.ok(outcome, 'resource row present');
  assert.equal(outcome.outcome, 'allowed');
  // The person layer's rows are the simulated Web Verify session.
  assert.equal(record.coverage.person, 'simulated');
});

test('a real-source record has response rows, never simulated', async () => {
  const events = [
    { at: at('0'), kind: 'run-started', runId: 'run-2', userId: 'user-2', pollMode: 'poll' },
    { at: at('1'), kind: 'transaction-retrieved', runId: 'run-2', status: 'SUCCESS', via: 'poll' },
    { at: at('2'), kind: 'verification-succeeded', runId: 'run-2' },
  ];
  const rows = events.map((e) => ({ ...e, actor: actorFor(e), message: messageFor(e), layer: LAYER_FOR[e.kind], outcome: outcomeFor(e.kind) }));
  const record = await buildRunRecord({ events: rows, runId: 'run-2', source: 'real' });
  assert.equal(record.source, 'real');
  assert.deepEqual(assertRunObservability(record), []);
  for (const r of record.rows) assert.notEqual(r.origin, 'simulated', 'a real record never holds a simulated row');
  assert.equal(record.coverage.gateway, 'response');
});

test('every event kind has a message, an actor, a layer and a named outcome', () => {
  const kinds = Object.keys(LAYER_FOR);
  assert.ok(kinds.includes('transaction-created') && kinds.includes('verification-failed'));
  for (const kind of kinds) {
    const e = { kind, userId: 'u', status: 'SUCCESS', transactionId: 'tx', scenario: 'success', pollMode: 'poll', delivery: 1, via: 'poll' };
    const msg = messageFor(e);
    assert.equal(typeof msg, 'string');
    assert.ok(msg.length > 8, `message for ${kind}: "${msg}"`);
    assert.ok(msg !== kind, `message for ${kind} must not be the raw kind`);
    assert.ok(['allowed', 'refused', 'blocked', 'info'].includes(outcomeFor(kind)));
    assert.ok(['workflow', 'person', 'webverify'].includes(actorFor(kind && e)));
  }
});
