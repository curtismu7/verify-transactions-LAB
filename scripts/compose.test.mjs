import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

// Every published port must be bound to loopback on the host. A small line parser (no YAML dependency).
export function publishedPorts(text) {
  const out = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)ports:\s*$/.exec(lines[i]);
    if (!m) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const item = /^\s*-\s*["']?([^"'\s#]+)["']?/.exec(lines[j]);
      if (!item || lines[j].search(/\S/) <= m[1].length) break;
      out.push(item[1]);
    }
  }
  return out;
}
const here = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('docker-compose.yml publishes only on 127.0.0.1', () => {
  const ports = publishedPorts(here('docker-compose.yml'));
  assert.ok(ports.length > 0, 'the parser found the published port');
  for (const p of ports) assert.match(p, /^127\.0\.0\.1:/, `${p} must start with 127.0.0.1:`);
});

test('the parser flags an unbound or wildcard publish', () => {
  for (const bad of ['- "7849:7849"', '- "0.0.0.0:7849:7849"', '- 7849', '- "::1:7849:7849"']) {
    const yaml = `services:\n  x:\n    ports:\n      ${bad}`;
    assert.ok(!publishedPorts(yaml).every((p) => p.startsWith('127.0.0.1:')), bad);
  }
});

test('long-running services restart unless-stopped (rule 21)', () => {
  const yaml = here('docker-compose.yml');
  assert.match(yaml, /restart:\s*unless-stopped/);
});

test('the compose file never wires secrets into the image: env only, optional .env', () => {
  const yaml = here('docker-compose.yml');
  assert.ok(!/client_secret|clientSecret/i.test(yaml.replace(/#.*/g, '')), 'no secret-shaped name in compose');
});

test('the Dockerfile runs as non-root and ships no .env', () => {
  const df = here('Dockerfile');
  assert.match(df, /USER node/);
  assert.ok(!/COPY \.env|\.env\b/.test(df.replace(/#.*$/gm, '')), 'no .env copied into the image');
});
