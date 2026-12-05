// The real PingOne transport (owner-run only). It makes exactly the two operations the article
// describes and nothing else: a worker-client access token, then create + GET on the Verify
// Transactions API. Errors are named JSON ({error, message}), never HTML, never a hang (rule 23).
// The client secret is write-only: it goes into the token request and is never stored, returned
// or logged.
import { pingOneApiHost, pingOneAuthHost } from './safety.js';

const TOKEN_TTL_MS = 55 * 60 * 1000; // ask for a new token just before expiry

export function createRealTransport(env = process.env, fetchImpl = globalThis.fetch) {
  const { host, url: apiBase } = pingOneApiHost(env.VTL_REAL_REGION);
  const authHost = env.VTL_REAL_AUTH_HOST || pingOneAuthHost(env.VTL_REAL_REGION);
  const envId = env.VTL_REAL_ENV_ID;
  const clientId = env.VTL_REAL_WORKER_CLIENT_ID;
  const clientSecret = env.VTL_REAL_WORKER_CLIENT_SECRET;
  let cached = { token: null, at: 0 };

  async function accessToken() {
    if (cached.token && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token;
    // PingOne workers reject client_secret_post here ("Unsupported authentication method"):
    // client_secret_basic is the working method (verified live 2026-12-05).
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const res = await fetchImpl(`https://${authHost}/${envId}/as/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`PingOne token request failed (${res.status})`);
      err.status = res.status; err.error = 'pingone-token-failed'; err.detail = text.slice(0, 300);
      throw err;
    }
    const body = await res.json();
    cached = { token: body.access_token, at: Date.now() };
    return cached.token;
  }

  async function call(method, path, payload) {
    const token = await accessToken();
    const res = await fetchImpl(`${apiBase}/v1/environments/${envId}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text().catch(() => '');
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text.slice(0, 500) }; }
    return { status: res.status, body: parsed };
  }

  return {
    async createTransaction({ envId: e, userId, body }) {
      try {
        const r = await call('POST', `/users/${userId}/verifyTransactions`, body);
        return { status: r.status, body: r.body };
      } catch (e2) {
        return mapNetworkError(e2);
      }
    },
    async getTransaction({ envId: e, userId, transactionId }) {
      try {
        const r = await call('GET', `/users/${userId}/verifyTransactions/${transactionId}`);
        return { status: r.status, body: r.body };
      } catch (e2) {
        return mapNetworkError(e2);
      }
    },
  };
}

export function mapNetworkError(e) {
  const refused = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|timeout|aborted|network blocked/i.test(`${e.message} ${e.detail || ''}`);
  return {
    status: 502,
    body: {
      error: refused ? 'upstream-unreachable' : 'upstream-error',
      message: `PingOne could not be reached or did not answer in time (${e.message}). No state was changed; retry when the connection returns.`,
    },
  };
}
