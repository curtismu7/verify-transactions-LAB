import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Vendored shared files are byte-identical to the pin (rules 22/24/25/27/30). A hand-edited copy fails CI.
const labRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('vendored shared files match vendor.sha256', () => {
  const out = execFileSync('shasum', ['-a', '256', '-c', 'web/src/vendor.sha256'], { cwd: labRoot, encoding: 'utf8' });
  const bad = out.split('\n').filter((l) => l.includes(': FAILED') || l.includes(': FAILED open or read'));
  assert.deepEqual(bad, [], `drifted vendored files:\n${bad.join('\n')}`);
});
