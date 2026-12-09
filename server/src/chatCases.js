// readIntent + runChatCase: what the chat does with the visitor's words. Nothing invented — the
// words choose among the lab's own beats (poll to approve, poll to fail, walk away, wrong
// reference, poll to expiry), or the agent asks. Typed names are read back as the person's name;
// a name the lab cannot use gets a question.
import { inert } from './safety.js';
import { hopsOf } from './hopsOf.js';

const MONEY = /\$(\d{1,3}(?:,\d{3})*|\d+)(?:\.\d{2})?/;

export function readIntent(text) {
  const low = String(text || '').trim().toLowerCase();
  if (!low) return { question: 'Tell me what to do, or pick one of the prompts below.' };
  const name = nameIn(low);
  const noName = !name;
  if (/\b(poll|retrieve|re-?check|get|check)\b.*\b(again|status|transaction|verification)\b|\b(poll|retrieve|re-?check)\s+again\b/.test(low)) {
    return { case: 'again', said: text.trim() };
  }
  if (/\b(expire|abandon|walk(ing)? away|never (finish|complete)|timeout|silent)\b/.test(low)) {
    return noName ? { question: 'Who should I verify? Add a name, for example: "let Jordan Avery abandon it".' } : { case: 'expire', person: name, said: text.trim() };
  }
  if (/\b(wrong|bad|bogus|stale|mismatch(ed)?|uncorrelated)\b.*\b(ref(erence)?|callback|knock|header)?\b|\buncorrelated\b/.test(low)) {
    return noName ? { question: 'Who is the run for? Add a name, for example: "send a wrong reference for Jordan Avery".' } : { case: 'uncorrelated', person: name, said: text.trim() };
  }
  if (/\b(fail|failing|failed|mismatch|rejected?|declin(e|ed|ing)|no match|denied?)\b/.test(low)) {
    // "the verification" is the subject, not a person: an explicit "for <name>" is required.
    return noName ? { question: 'Who should I verify? Add a name, for example: "let the verification fail for Jordan Avery".' } : { case: 'fail', person: name, said: text.trim() };
  }
  if (/\b(callback|knock|webhook|event)\b/.test(low) && !/\bfail|wrong|expire\b/.test(low)) {
    return noName ? { question: 'Who is the run for? Add a name, for example: "run the callback flow for Jordan Avery".' } : { case: 'callback', person: name, said: text.trim() };
  }  if (/\b(approve|approval|success|succeeed|verify|verified|verif(y|ication)|run|poll|do it|go ahead|name change|payout|transfer|high[- ]value)\b/.test(low)) {
    return noName
      ? { question: 'Who should I verify? Add a person\u2019s name, for example: "verify Jordan Avery with a poll". Every run I make is for a person.' }
      : { case: 'success', person: name, said: text.trim() };
  }
  if (name) return { case: 'success', person: name, said: text.trim() };
  return {
    question: 'I can run a verification for a person. Try: "verify Jordan Avery with a poll", '
      + '"run the callback flow", "let them abandon it", "send a wrong reference", or "let it expire".',
  };
}

// A person's name in the visitor's words: "verify Jordan Avery", "for Priya Natt". The name comes
// AFTER a verb or preposition ("verify X", "for X", "let X ...") — the LAST such marker wins, so
// "fail for Sam Okafor" reads Sam, not "the verification". A known non-person noun is not a name.
const NAME_MARKERS = /\b(?:verify|verifying|for|let|call(?:ed)?|named?|is|poll|checking?|re-?check(?:ing)?|abandon)\s+([a-z][a-z'-]*(?:\s+[a-z][a-z'-]*){0,1})/g;
const NOT_A_PERSON = /^(the )?(weather|verification|flow|callback|process|run|request|transaction|policy|clock|again|status)$/;
export function nameIn(low) {
  const markers = [...String(low || '').matchAll(NAME_MARKERS)];
  for (let i = markers.length - 1; i >= 0; i -= 1) {
    const candidate = markers[i][1].trim();
    if (!candidate || NOT_A_PERSON.test(candidate) || /^(it|them|the|a|an|itself|themself)$/.test(candidate)) continue;
    // One or two words, letters with internal apostrophes/hyphens, single spaces between words.
    if (/^([a-z][a-z'-]*)( [a-z][a-z'-]*)?$/.test(candidate)) return candidate;
  }
  return null;
}

// A continuation retrieves the run this conversation just opened, never a different tab's run.

function addRetrieval(lab, events, run, retrieved, via) {
  const request = { method: 'GET', url: `/v1/environments/${lab.envId}/users/${run.userId}/verifyTransactions/${run.transactionId}` };
  events.push({ kind: 'transaction-retrieved', runId: run.id, transactionId: run.transactionId,
    status: retrieved.status === 200 ? retrieved.body?.transactionStatus?.status : undefined,
    outcome: retrieved.status === 200 ? 'info' : 'refused', via,
    raw: { request, response: retrieved.status === 200 ? retrieved.body : { httpStatus: retrieved.status, ...retrieved.body } } });
}

async function retrieveAgain(lab, read, events) {
  const run = read.runId ? lab.engine.getRun(read.runId) : null;
  if (!run?.transactionId || run.state !== 'AWAITING_VERIFICATION') return { readOnly: true, reply: { text: 'There is no open verification from this conversation to poll. Start a new verification first.', outcome: 'INFO' }, hops: [] };
  const retrieved = await lab.engine.retrieveTransaction(run.id, { via: 'poll' });
  if (retrieved.body?.error === 'run-reset') return retrieved;
  addRetrieval(lab, events, run, retrieved, 'poll');
  if (retrieved.status !== 200) return retrievalFailure(lab, events, run, retrieved, read);
  const current = lab.engine.getRun(run.id);
  const finalStatus = retrieved.body?.transactionStatus?.status;
  if (current.state === 'APPROVED') events.push({ kind: 'verification-succeeded', runId: run.id, transactionId: run.transactionId });
  if (current.state === 'REJECTED') events.push({ kind: 'verification-failed', runId: run.id, transactionId: run.transactionId });
  if (current.state === 'EXPIRED') events.push({ kind: 'verification-expired', runId: run.id, transactionId: run.transactionId });
  if (current.state === 'AWAITING_VERIFICATION') return openVerification(lab, events, run, finalStatus);
  return { reply: replyFor('success', current.state, finalStatus, run.displayName, 'poll'), hops: hopsOf(events, { mode: lab.mode?.() || 'mock' }), runId: run.id, transactionId: run.transactionId, state: current.state };
}

function retrievalFailure(lab, events, run, retrieved, read) {
  const detail = retrieved.body?.message || retrieved.body?.error || 'no upstream detail';
  return { reply: { who: 'Verification workflow', outcome: 'ERROR',
    text: `The Verify retrieve failed (${retrieved.status}): ${detail}. No verification result is established; no new transaction was created. Check the connection or configuration, then ask me to poll again.` },
    hops: hopsOf(events, { mode: lab.mode?.() || 'mock' }), runId: run?.id || read.runId, transactionId: run?.transactionId || read.transactionId || null };
}

function openVerification(lab, events, run, finalStatus) {
  const hops = hopsOf(events, { mode: lab.mode?.() || 'mock' });
  const url = findVerificationUrl(hops);
  const real = lab.mode?.() === 'real';
  return { reply: { who: 'Verification workflow', outcome: 'HOLD',
    text: `The ${real ? 'real ' : ''}Verify transaction is open (${run.transactionId}). ${run.displayName || 'The person'} has not completed Web Verify yet, so the GET says ${finalStatus || 'the transaction is still open'} — that is the reported state, not an error. ${url ? `Complete the verification at ${url} (or its QR on the Run-it tab), then ask me to poll again.` : 'Complete Web Verify, then ask me to poll again.'}` },
    hops, runId: run.id, transactionId: run.transactionId, state: run.state };
}

function findVerificationUrl(hops) {
  const seen = new Set();
  function visit(value) {
    if (!value || typeof value !== 'object' || seen.has(value)) return null;
    seen.add(value);
    if (typeof value.webVerificationUrl === 'string') return value.webVerificationUrl;
    for (const child of Object.values(value)) { const url = visit(child); if (url) return url; }
    return null;
  }
  return visit(hops);
}

// Run one case end-to-end on the lab's own engine (the same calls the Run-it tab drives).
export async function runChatCase(lab, read, req) {
  const events = [];
  if (read.case === 'again') return retrieveAgain(lab, read, events);
  const mark = (e) => events.push(e);
  const origin = `http://127.0.0.1:${process.env.PORT || 7849}`;
  const modeOf = lab.mode ? lab.mode() : (req?.app?.locals?.mode ? req.app.locals.mode() : 'mock');
  const person = read.person || 'the person';
  // Real mode: the transaction must be created for the real configured user (a fabricated id is a
  // 400 against the tenant). Mock: the visitor's words name a synthetic person and that's the point.
  const isReal = lab.mode ? lab.mode() === 'real' : false;
  const userId = isReal ? (lab.realConfig?.userId || process.env.VTL_REAL_USER_ID || 'user-' + String(person).toLowerCase().replace(/[^a-z0-9]+/g, '-')) : `user-${String(person).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const displayName = isReal ? 'Verified person (real tenant user)' : inert(person.replace(/\b\w/g, (c) => c.toUpperCase()), 200);
  const pollMode = read.case === 'callback' ? 'callback' : 'poll';
  const started = lab.engine.startRun({ userId, displayName, pollMode, policyId: isReal ? lab.realConfig?.policyId : null });
  read.onStart?.(started);
  mark({ kind: 'run-started', runId: started.id, userId, pollMode });
  const created = await lab.engine.createVerification(started.id);
  if (created.body?.error === 'run-reset') return created;
  const txId = lab.engine.getRun(started.id)?.transactionId;
  // Real mode also gets the create-response teaching hop with the real webVerificationUrl. The
  // engine stores the raw pair on the run only on success; a refusal carries it on `created.body`.
  const createSource = (txId && lab.engine.getRun(started.id)?.result) || (created.status !== 201 ? { request: created.raw?.request, response: created.body } : null);
  const createBody = createSource ? { request: createSource.request, response: createSource.response } : null;
  mark({ kind: 'transaction-created', runId: started.id, transactionId: txId, userId, raw: createBody });

  if (!txId) {
    const body = created.body || {};
    const detail = body.message || body.error || body.detail || JSON.stringify(body).slice(0, 200) || 'no detail';
    return { reply: { text: `The Verify service refused the create (${created.status}): ${detail}`, outcome: 'ERROR' }, hops: hopsOf(events, { mode: modeOf }), runId: started.id };
  }

  if (isReal && read.case === 'expire') {
    // Real has no simulated person or demo clock: ask for an operation instead of inventing one.
    return { reply: { text: 'In Real, use a poll to retrieve the actual transaction; expiry must come from the Verify service.', outcome: 'INFO' }, hops: hopsOf(events, { mode: modeOf }), runId: started.id };
  }

  if (read.case === 'expire') {
    lab.simulator.setScenario({ transactionId: txId, scenario: 'expire' });
    lab.simulator.advance({ transactionId: txId });
    mark({ kind: 'webverify-abandoned', transactionId: txId });
    // The clock in the lab is real time; expiry is 5 minutes out. For the chat we surface the state
    // as it stands (still IN_PROGRESS, expiresAt armed) and say what will happen — the Run-it tab's
    // demo clock shows the expiry live.
    const t = lab.simulator.getTransactionRecord(txId);
    mark({ kind: 'transaction-expired', transactionId: txId, note: 'pending' });
    return {
      reply: {
        text: `${cap(displayName)} opened Web Verify and walked away. The transaction stays open until ${new Date(t.expiresAt).toLocaleTimeString()} and then expires on its own — and nothing fires a callback. The workflow finds out only when it asks. Watch it expire on the Run-it tab (the clock there is the demo clock).`,
        outcome: 'HOLD',
      },
      hops: hopsOf(events, { mode: modeOf }),
      runId: started.id,
      transactionId: txId,
    };
  }

  let finalStatus = null;
  if (!isReal) {
    lab.simulator.setScenario({ transactionId: txId, scenario: read.case === 'uncorrelated' ? 'uncorrelated' : read.case === 'fail' ? 'fail' : 'success' });
    for (let i = 0; i < 3; i += 1) {
      const r = lab.simulator.advance({ transactionId: txId });
      // The three Web Verify beats collapse to one row (the session walk is one step for the chat).
      if (i === 0) mark({ kind: 'transaction-advanced', transactionId: txId, status: r.status });
    }
    finalStatus = lab.simulator.getTransactionRecord(txId)?.status;
  }

  if (read.case === 'uncorrelated' && !isReal) {
    const sent = events.find((e) => e.kind === 'callback-sent' && e.mangled);
    const bogusRef = sent?.headers?.['x-verification-ref'] || 'ref_none';
    const handled = await lab.engine.handleCallback({ headers: { 'x-verification-ref': bogusRef } });
    if (handled.body?.error === 'run-reset') return handled;
    mark({ kind: 'callback-uncorrelated', status: handled.status });
    const done = lab.simulator.getTransaction({ envId: lab.envId, userId, transactionId: txId });
    mark({ kind: 'transaction-retrieved', runId: started.id, status: done.body?.transactionStatus?.status, via: 'poll', raw: { request: { method: 'GET', url: `/v1/environments/${lab.envId}/users/${userId}/verifyTransactions/${txId}` }, response: done.body } });
    return {
      reply: {
        text: `The callback arrived carrying a reference nothing in this app sent. I refused it (404) and changed nothing. ${cap(displayName)}'s verification itself ${finalStatus === 'SUCCESS' ? 'succeeded' : 'ended'}, and I read that from the GET — the transaction, not the knock, is the source of the result.`,
        outcome: finalStatus === 'SUCCESS' ? 'INFO' : 'DENY',
      },
      hops: hopsOf(events, { mode: modeOf }),
      runId: started.id,
      transactionId: txId,
    };
  }

  let retrieved;
  if (pollMode === 'callback') {
    const run = lab.engine.getRun(started.id);
    if (isReal) {
      // Real PingOne owns callback delivery. Never inject a local knock or manufacture its GET.
      return { reply: { who: 'Verification workflow', outcome: 'HOLD',
        text: `The real Verify transaction is open (${txId}) and its callback reference is registered. PingOne must send the completion callback before this app retrieves the result; I have not simulated that signal. Ask me to poll again only if you want a direct GET without waiting.` },
        hops: hopsOf(events, { mode: modeOf }), runId: started.id, transactionId: txId, state: run.state };
    }
    const handled = await lab.engine.handleCallback({ headers: { 'x-verification-ref': run.verificationRef } });
    if (handled.body?.error === 'run-reset') return handled;
    mark({ kind: 'callback-received', runId: started.id, status: handled.status });
    retrieved = handled;
    addRetrieval(lab, events, run, handled, 'callback');
  } else {
    retrieved = await lab.engine.retrieveTransaction(started.id, { via: 'poll' });
    if (retrieved.body?.error === 'run-reset') return retrieved;
    addRetrieval(lab, events, lab.engine.getRun(started.id), retrieved, 'poll');
  }
  if (retrieved.status !== 200) return retrievalFailure(lab, events, started, retrieved, read);
  const run = lab.engine.getRun(started.id);
  if (run.state === 'APPROVED') mark({ kind: 'verification-succeeded', runId: started.id, transactionId: txId });
  if (run.state === 'REJECTED') mark({ kind: 'verification-failed', runId: started.id, transactionId: txId });
  if (run.state === 'EXPIRED') mark({ kind: 'verification-expired', runId: started.id, transactionId: txId });

  // The reply claims only what the run shows. A still-open transaction (Real: the person has not
  // done Web Verify yet) says exactly that, with the link, and is not an error.
  if (run.state === 'AWAITING_VERIFICATION') return openVerification(lab, events, run, finalStatus);

  const reply = replyFor(read.case, run.state, finalStatus, displayName, pollMode);
  return { reply, hops: hopsOf(events, { mode: modeOf }), runId: started.id, transactionId: txId, state: run.state };
}

function replyFor(caseId, state, finalStatus, displayName, pollMode) {
  const who = 'Verification workflow';
  if (state === 'APPROVED') {
    return { who, outcome: 'PERMIT', text: `Done — ${displayName}'s identity is verified (the transaction reached SUCCESS). I read that from the GET${pollMode === 'callback' ? ' after the callback knocked' : ' on the poll'}${caseId === 'uncorrelated' ? '' : ''}, and the high-value change can proceed.` };
  }
  if (state === 'REJECTED') {
    return { who, outcome: 'DENY', text: `The verification came back FAIL for ${displayName} — the evidence did not match. The workflow rejects the request; nothing was released.` };
  }
  return { who, outcome: 'ERROR', text: `The transaction ended in ${finalStatus || 'an unknown state'}; I claim only what the GET returned.` };
}

const cap = (s) => String(s || '').replace(/^\w/, (c) => c.toUpperCase());
