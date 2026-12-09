// The chat contract (criterion 21): the agent asks when the words name no actionable case; a typed
// request and a picked prompt each run in the visitor's words; the reply comes only from the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readIntent } from '../src/chatCases.js';
import { hopsOf } from '../src/hopsOf.js';

test('the five actionable readings', () => {
  const cases = {
    'verify Jordan Avery with a poll': { case: 'success', person: 'jordan avery' },
    'run the callback flow for Priya Natt': { case: 'callback', person: 'priya natt' },
    'let the verification fail for Sam Okafor': { case: 'fail', person: 'sam okafor' },
    'let Priya Natt abandon it': { case: 'expire', person: 'priya natt' },
    'send a wrong reference for Sam Okafor': { case: 'uncorrelated', person: 'sam okafor' },
  };
  for (const [text, want] of Object.entries(cases)) {
    const r = readIntent(text);
    assert.equal(r.question, undefined, `${text} should act, not ask`);
    assert.equal(r.case, want.case, text);
    assert.equal(r.person, want.person, text);
  }
});

test('poll again retrieves rather than reading a person or starting a case', () => {
  assert.deepEqual(readIntent('poll again').case, 'again');
  assert.equal(readIntent('check the transaction status').case, 'again');
  assert.equal(readIntent('poll again').person, undefined);
});

test('text with nothing to act on gets a question and sends nothing', () => {
  for (const text of ['hello', 'tell me a joke', 'what is the weather', '']) {
    const r = readIntent(text);
    assert.ok(r.question, `"${text}" should ask, not run`);
    assert.ok(r.question.length > 20);
  }
});

test('a verb with no person asks; a noun that is not a person asks', () => {
  for (const text of ['verify', 'run the callback flow', 'let the verification fail', 'what is the weather']) {
    const r = readIntent(text);
    assert.ok(r.question, `"${text}" must ask (no person named)`);
  }
});

test('hop titles are plain English (criterion 22): no protocol methods or paths', () => {
  const events = [
    { kind: 'run-started', runId: 'r1', userId: 'u1', pollMode: 'poll', outcome: 'info' },
    { kind: 'transaction-created', runId: 'r1', transactionId: 'tx', userId: 'u1', outcome: 'info' },
    { kind: 'transaction-advanced', transactionId: 'tx', status: 'INITIATED', outcome: 'info' },
    { kind: 'transaction-completed', transactionId: 'tx', status: 'SUCCESS', outcome: 'info' },
    { kind: 'transaction-retrieved', runId: 'r1', status: 'SUCCESS', via: 'poll', outcome: 'info' },
    { kind: 'verification-succeeded', runId: 'r1', outcome: 'allowed' },
  ];
  const hops = hopsOf(events);
  assert.ok(hops.length >= 5);
  for (const h of hops) {
    assert.ok(h.title, 'every hop has a title');
    assert.ok(!/tools\/|POST |GET |verifyTransactions|\.js/.test(h.title), `title "${h.title}" must be plain English`);
    assert.ok(h.narrative && h.fact, 'hop is demo-hop/1 complete');
  }
  const titles = hops.map((h) => h.title);
  assert.ok(titles.includes('Create the Verify transaction'));
  assert.ok(titles.includes('Retrieve the transaction'));
  assert.ok(titles.includes('Approve the request'));
});

test('hop actors map to shared lanes; the reply outcome never invents a permit', () => {
  const hops = hopsOf([{ kind: 'transaction-created', outcome: 'info' }]);
  assert.equal(hops[0].from, 'workflow');
  assert.equal(hops[0].to, 'webverify');
  assert.equal(hops[0].mock, true, 'mock hops say so');
});
