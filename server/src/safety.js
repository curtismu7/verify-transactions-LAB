// Safety rules. Pure functions plus tiny middlewares. No I/O.
//  1. Loopback bind only unless VTL_BIND is set on purpose.
//  2. Host header must be a loopback name or a lab-proxy name (DNS-rebinding defence).
//  3. A write must be same-origin: a cross-origin Origin, or a cross-site Sec-Fetch-Site, is refused.
//  4. Every host in any shipped text is reserved (.invalid / .example / apex of example.com|net|org).
//  5. The port is 7849 (the shelf allocator's pick, 2026-12-04) and never one of the forbidden ones.
//  6. In Real mode, outbound is allowed only to the one PingOne API origin built from the .env region.

const LAB_PROXY_HOST = 'local.ping-devops.com';

export function isLoopbackHost(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || /^127(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(h);
}

// Hosts this lab may be reached on: loopback names, the shared lab-proxy, or an operator-set allowlist.
export function allowedHosts(env = process.env) {
  const extra = String(env.VTL_ALLOWED_HOSTS || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return [...new Set(['localhost', '127.0.0.1', LAB_PROXY_HOST, ...extra])];
}

export function hostAllowed(host, env = process.env) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '').replace(/:\d+$/, '');
  return isLoopbackHost(h) || allowedHosts(env).includes(h);
}

export function bindHost(env = process.env) { return env.VTL_BIND || '127.0.0.1'; }

export function assertBindAllowed(host, env = process.env) {
  if (isLoopbackHost(host) || env.VTL_BIND) return host;
  throw new Error(`refusing to bind ${host}: loopback only. Set VTL_BIND to opt in.`);
}

export const DEFAULT_PORT = 7849;
const FORBIDDEN_PORTS = new Set([8080, 5173, 3900, 4000, 4400, 4510, 4600, 4601, 4840, 18080, 19080, 19090]);
export function portProblem(port) {
  if (!Number.isInteger(port)) return 'PORT is not an integer';
  if (FORBIDDEN_PORTS.has(port)) return `port ${port} is reserved for something else`;
  return null;
}
export function resolvePort(env = process.env) {
  const port = env.PORT === undefined || env.PORT === '' ? DEFAULT_PORT : Number(env.PORT);
  const problem = portProblem(port);
  if (problem) throw new Error(problem);
  return port;
}

export function isReservedHost(host) {
  const h = String(host).toLowerCase().replace(/\.$/, '');
  return /(^|\.)(invalid|example)$/.test(h);
}

const NETWORK_URL = /\b(?:https?|wss?|ftp|sftp|ssh|smtp|tcp|udp):\/\/([^\s/?#"'<>\\]+)/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
const stripAuthority = (a) => a.replace(/^[^@]*@/, '').replace(/:\d+$/, '');

// Every hostname or IP in text that is not reserved. Loopback names in URLs are allowed. Empty = clean.
export function scanHosts(text) {
  const found = new Set();
  const s = String(text);
  for (const m of s.matchAll(NETWORK_URL)) found.add(stripAuthority(m[1]).toLowerCase());
  for (const m of s.matchAll(EMAIL)) found.add(m[1].toLowerCase());
  for (const m of s.matchAll(IPV4)) found.add(m[0]);
  return [...found].filter((h) => !isReservedHost(h) && !isLoopbackHost(h)).sort();
}

export function sameOriginWrite(req) {
  const origin = req.get('origin');
  const site = req.get('sec-fetch-site');
  if (origin) {
    try {
      const o = new URL(origin);
      if (!hostAllowed(o.hostname) && !isLoopbackHost(o.hostname)) return false;
    } catch { return false; }
  }
  if (site && site !== 'same-origin' && site !== 'none' && site !== 'same-site') return false;
  return true;
}

export function writeGuard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (!sameOriginWrite(req)) {
    return res.status(403).json({ error: 'cross-origin-write', message: 'Writes are same-origin only.' });
  }
  return next();
}

// Host header guard middleware. Public GETs (health, info) pass any allowed host; everything else must be allowed too.
export function hostGuard(req, res, next) {
  if (hostAllowed(req.get('host') || '', process.env)) return next();
  return res.status(403).json({ error: 'bad-host', message: 'This lab answers its own hosts only.' });
}

// User-supplied text is rendered inert: strip control characters and cap length.
export function inert(value, max = 200) {
  return String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .slice(0, max);
}

export function isValidId(value, max = 128) {
  return typeof value === 'string' && new RegExp(`^[A-Za-z0-9][A-Za-z0-9._-]{0,${max - 1}}$`).test(value);
}

// The one outbound origin Real mode may call, built from the .env region. Never a hardcoded tenant.
const REGION_HOSTS = {
  na: 'api.pingone.com', eu: 'api.eu.pingone.com', ca: 'api.ca.pingone.com',
  ap: 'api.apsoutheast.pingone.com', asia: 'api.apsoutheast.pingone.com',
};
// The token endpoint lives on auth.<cluster root>, not auth.<api host> (verified live 2026-12-05:
// auth.api.pingone.com does not resolve; auth.pingone.com does).
const REGION_AUTH_HOSTS = {
  na: 'auth.pingone.com', eu: 'auth.pingone.eu', ca: 'auth.pingone.ca',
  ap: 'auth.pingone.asia', asia: 'auth.pingone.asia',
};
export function pingOneApiHost(region) {
  const r = String(region || '').toLowerCase();
  const host = REGION_HOSTS[r] || 'api.pingone.com';
  return { host, url: `https://${host}` };
}
export function pingOneAuthHost(region) {
  const r = String(region || '').toLowerCase();
  return REGION_AUTH_HOSTS[r] || 'auth.pingone.com';
}
