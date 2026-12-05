// Safety tests: loopback bind, host guard, reserved hosts, netguard allowlist shape, trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  isLoopbackHost, hostAllowed, assertBindAllowed, resolvePort, portProblem,
  isReservedHost, scanHosts, inert, isValidId, pingOneApiHost,
} from '../src/safety.js';
import { installNetguard, realNetguardAllowlist } from '../src/netguard.js';
import { newTrace, childOf } from '../src/trace.js';

test('loopback hosts are loopback; others are not', () => {
  for (const h of ['localhost', '127.0.0.1', '127.9.9.9', '::1']) assert.ok(isLoopbackHost(h), h);
  for (const h of ['local.ping-devops.com', 'example.com', '0.0.0.0']) assert.ok(!isLoopbackHost(h), h);
});

test('host guard: lab-proxy + loopback allowed, random host refused at the middleware', async () => {
  const { createApp } = await import('../src/app.js');
  const app = createApp({});
  const ok = await request(app).get('/api/info').set('host', 'local.ping-devops.com');
  assert.equal(ok.status, 200);
  const loop = await request(app).get('/api/info').set('host', '127.0.0.1:7849');
  assert.equal(loop.status, 200);
  const bad = await request(app).get('/api/info').set('host', 'dns-rebind.example');
  assert.equal(bad.status, 403);
  assert.equal(bad.body.error, 'bad-host');
});

test('bind is loopback-only unless VTL_BIND opts in', () => {
  assert.throws(() => assertBindAllowed('0.0.0.0', {}));
  assert.equal(assertBindAllowed('127.0.0.1', {}), '127.0.0.1');
  assert.equal(assertBindAllowed('0.0.0.0', { VTL_BIND: '0.0.0.0' }), '0.0.0.0');
});

test('port 7849 default; forbidden ports refused', () => {
  assert.equal(resolvePort({}), 7849);
  assert.equal(resolvePort({ PORT: '7840' }), 7840);
  for (const p of [8080, 4000, 4400, 5173]) assert.ok(portProblem(p), String(p));
  assert.equal(portProblem(7849), null);
});

test('shipped hosts are reserved; the scanner flags anything else', () => {
  assert.ok(isReservedHost('verify.pingone.invalid'));
  assert.ok(isReservedHost('u.example.invalid'));
  assert.ok(!isReservedHost('pingone.com'));
  assert.deepEqual(scanHosts('see https://verify.pingone.invalid/x and mail u@ example.invalid'), []);
  assert.deepEqual(scanHosts('call https://real-host.test/api'), ['real-host.test']);
});

test('inert strips control characters and caps length', () => {
  assert.equal(inert('ok'), 'ok');
  assert.ok(!/[\n\r]/.test(inert('line1\nline2')));
  assert.equal(inert('x'.repeat(500), 10).length, 10);
  assert.equal(inert(undefined), '');
});

test('ids are strict; hostile ids refused', () => {
  for (const ok of ['user-1', 'abc_123.def', 'A'.repeat(128)]) assert.ok(isValidId(ok), ok);
  for (const bad of ['', ' spaces', '<x>', '../etc', 'a'.repeat(129), null, 42]) assert.ok(!isValidId(bad), String(bad));
});

test('PingOne API host derives from region; unknown region falls back safely', () => {
  assert.equal(pingOneApiHost('eu').host, 'api.eu.pingone.com');
  assert.equal(pingOneApiHost('').host, 'api.pingone.com');
  assert.equal(pingOneApiHost('eu').url, 'https://api.eu.pingone.com');
});

test('netguard allowlist for Real mode is exactly the two PingOne hosts; Mock passes none', () => {
  const real = realNetguardAllowlist({ VTL_REAL_REGION: 'eu' });
  assert.deepEqual(real.sort(), ['api.eu.pingone.com', 'auth.api.eu.pingone.com']);
  assert.deepEqual(realNetguardAllowlist({}), ['api.pingone.com', 'auth.api.pingone.com']);
});

test('netguard blocks an outbound attempt and records it', async () => {
  const guard = installNetguard(); // no allowlist
  const before = guard.attempts.length;
  await assert.rejects(() => fetch('http://blocked-host.example/', { signal: AbortSignal.timeout(1000) }), /network blocked/);
  assert.equal(guard.attempts.length, before + 1);
  assert.ok(guard.attempts[guard.attempts.length - 1].startsWith('fetch:'));
});

test('trace: traceparent format and child derivation', () => {
  const t = newTrace();
  assert.match(t.traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  const child = childOf(t.traceparent);
  assert.equal(child.traceId, t.traceId);
  assert.notEqual(child.parentId, t.parentId);
  assert.match(child.traceparent, new RegExp(`^00-${t.traceId}-[0-9a-f]{16}-01$`));
  const orphan = childOf('garbage');
  assert.match(orphan.traceparent, /^00-[0-9a-f]{32}-/);
});
