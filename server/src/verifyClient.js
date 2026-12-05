// The two Verify operations, as the app's client. In Mock it calls the in-process simulator;
// in Real it calls the real PingOne API (the only outbound the lab ever makes, netguard-allowlisted).
// The client records every raw request/response pair it sees (rule 14) with redaction applied.
import { newTrace, childOf } from './trace.js';

function redact(body) {
  if (!body || typeof body !== 'object') return body;
  const clone = { ...body };
  if (clone.sendNotification) {
    clone.sendNotification = {
      phone: clone.sendNotification.phone ? `${String(clone.sendNotification.phone).slice(0, 5)}•••` : undefined,
      email: clone.sendNotification.email ? `${String(clone.sendNotification.email).split('@')[0].slice(0, 2)}•••@…` : undefined,
    };
  }
  return clone;
}

export function createVerifyClient({ mode, simulator, real }) {
  return {
    /** Article Step 1. Returns { status, body, traceparent, raw }. */
    async createTransaction({ envId, userId, body, traceparent }) {
      const trace = traceparent ? childOf(traceparent) : newTrace();
      if (mode() === 'real') return real.createTransaction({ envId, userId, body, traceparent: trace.traceparent });
      const res = simulator.createTransaction({ envId, userId, body });
      return { ...res, traceparent: trace.traceparent, raw: { request: { method: 'POST', path: `/v1/environments/${envId}/users/${userId}/verifyTransactions`, body: redact(body) }, response: res.body } };
    },
    /** Article Step 2. Returns { status, body, traceparent, raw }. */
    async getTransaction({ envId, userId, transactionId, traceparent }) {
      const trace = traceparent ? childOf(traceparent) : newTrace();
      if (mode() === 'real') return real.getTransaction({ envId, userId, transactionId, traceparent: trace.traceparent });
      const res = simulator.getTransaction({ envId, userId, transactionId });
      return { ...res, traceparent: trace.traceparent, raw: { request: { method: 'GET', path: `/v1/environments/${envId}/users/${userId}/verifyTransactions/${transactionId}` }, response: res.body } };
    },
  };
}
