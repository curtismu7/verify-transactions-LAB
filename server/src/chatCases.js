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
const NOT_A_PERSON = /^(the )?(weather|verification|flow|callback|process|run|request|transaction|policy|clock)$/;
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

// Run one case end-to-end on the lab's own engine (the same calls the Run-it tab drives).
export async function runChatCase(lab, read, req) {
  const events = [];
  const mark = (e) => events.push(e);
  const origin = `http://127.0.0.1:${process.env.PORT || 7849}`;
  const modeOf = lab.mode ? lab.mode() : (req?.app?.locals?.mode ? req.app.locals.mode() : 'mock');
  const person = read.person || 'the person';
  // Real mode: the transaction must be created for the real configured user (a fabricated id is a
  // 400 against the tenant). Mock: the visitor's words name a synthetic person and that's the point.
  const isReal = lab.mode ? lab.mode() === 'real' : false;
  const userId = isReal ? (process.env.VTL_REAL_USER_ID || 'user-' + String(person).toLowerCase().replace(/[^a-z0-9]+/g, '-')) : `user-${String(person).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const displayName = isReal ? 'Verified person (real tenant user)' : inert(person.replace(/\b\w/g, (c) => c.toUpperCase()), 200);
  const pollMode = read.case === 'callback' ? 'callback' : 'poll';

  const started = lab.engine.startRun({ userId, displayName, pollMode });
  mark({ kind: 'run-started', runId: started.id, userId, pollMode });
  const created = await lab.engine.createVerification(started.id);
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

  lab.simulator.setScenario({ transactionId: txId, scenario: read.case === 'uncorrelated' ? 'uncorrelated' : read.case === 'fail' ? 'fail' : 'success' });
  for (let i = 0; i < 3; i += 1) {
    const r = lab.simulator.advance({ transactionId: txId });
    // The three Web Verify beats collapse to one row (the session walk is one step for the chat).
    if (i === 0) mark({ kind: 'transaction-advanced', transactionId: txId, status: r.status });
  }
  const finalStatus = lab.simulator.getTransactionRecord(txId)?.status;

  if (read.case === 'uncorrelated') {
    const sent = events.find((e) => e.kind === 'callback-sent' && e.mangled);
    const bogusRef = sent?.headers?.['x-verification-ref'] || 'ref_none';
    const handled = await lab.engine.handleCallback({ headers: { 'x-verification-ref': bogusRef } });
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

  if (pollMode === 'callback') {
    const ref = lab.engine.getRun(started.id)?.verificationRef;
    const handled = await lab.engine.handleCallback({ headers: { 'x-verification-ref': ref } });
    mark({ kind: 'callback-received', runId: started.id, status: handled.status });
    mark({ kind: 'transaction-retrieved', runId: started.id, transactionId: txId, status: handled.body?.transactionStatus?.status, via: 'callback', raw: { request: { method: 'GET', url: `/v1/environments/${lab.envId}/users/${userId}/verifyTransactions/${txId}` }, response: handled.body } });
  } else {
    const polled = await lab.engine.retrieveTransaction(started.id, { via: 'poll' });
    mark({ kind: 'transaction-retrieved', runId: started.id, transactionId: txId, status: polled.body?.transactionStatus?.status, via: 'poll', raw: { request: { method: 'GET', url: `/v1/environments/${lab.envId}/users/${userId}/verifyTransactions/${txId}` }, response: polled.body } });
  }  const run = lab.engine.getRun(started.id);
  if (run.state === 'APPROVED') mark({ kind: 'verification-succeeded', runId: started.id, transactionId: txId });
  if (run.state === 'REJECTED') mark({ kind: 'verification-failed', runId: started.id, transactionId: txId });
  if (run.state === 'EXPIRED') mark({ kind: 'verification-expired', runId: started.id, transactionId: txId });

  // The reply claims only what the run shows. A still-open transaction (Real: the person has not
  // done Web Verify yet) says exactly that, with the link, and is not an error.
  if (run.state === 'AWAITING_VERIFICATION') {
    const createHop = hopsOf(events, { mode: modeOf }).find((h) => h.title === 'Create the Verify transaction');
    let url = null;
    try { url = createHop?.hopDetail?.response?.webVerificationUrl || null; } catch { /* no hop detail */ }
    return {
      reply: {
        who: 'Verification workflow',
        outcome: 'HOLD',
        text: `The real Verify transaction is open (${txId}). ${cap(displayName)} has not completed Web Verify yet, so the GET still says REQUESTED — that is the honest state, not an error. ${url ? `Complete the verification at ${url} (or its QR on the Run-it tab), then ask me to poll again.` : 'Complete Web Verify, then ask me to poll again.'}`,
      },
      hops: hopsOf(events, { mode: modeOf }),
      runId: started.id,
      transactionId: txId,
      state: run.state,
    };
  }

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
