// W3C traceparent for every mock hop (rule 14). Pure helpers: build a traceparent pair for a hop,
// and a request logger that records the raw request/response pair on every route that calls it.
import crypto from 'node:crypto';

export function newTrace() {
  const traceId = crypto.randomBytes(16).toString('hex');
  const parentId = crypto.randomBytes(8).toString('hex');
  return { traceId, parentId, traceparent: `00-${traceId}-${parentId}-01` };
}

export function childOf(traceparent) {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/.exec(String(traceparent || ''));
  if (!m) return newTrace();
  return { traceId: m[1], parentId: crypto.randomBytes(8).toString('hex'), traceparent: `00-${m[1]}-${crypto.randomBytes(8).toString('hex')}-01` };
}

// Record one hop: raw request + response + decisions, each labelled. Nothing secret goes in:
// callers pass already-redacted bodies. Returned object is the trace record the UI renders.
export function recordHop({ flow, from, to, label, request, response, decisions = [], traceparent }) {
  return {
    at: new Date().toISOString(),
    flow, from, to, label, traceparent,
    request, response, decisions,
  };
}
