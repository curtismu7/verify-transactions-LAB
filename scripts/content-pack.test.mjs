import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildPack } from './pack.js';
import { validatePack } from './validate-content-pack.mjs';

const root = new URL('..', import.meta.url);
const committed = JSON.parse(fs.readFileSync(new URL('content-pack.json', root), 'utf8'));

test('the pack validates against the schema and its cross-references hold', () => {
  assert.deepEqual(validatePack(buildPack()), []);
});

test('the committed content-pack.json is exactly what the builder makes (no drift)', () => {
  assert.deepEqual(committed, buildPack());
});

test('every try-it card has a story and every story has a card', () => {
  const pack = buildPack();
  for (const s of pack.stories) {
    const card = pack.cards.find((c) => c.story === s.id);
    assert.ok(card, s.id);
    assert.equal(card.action.href, `/#${card.id}`);
  }
  for (const c of pack.cards) assert.ok(pack.stories.find((s) => s.id === c.story), c.id);
});

test('every card term is a glossary id', () => {
  const pack = buildPack();
  const ids = new Set(pack.glossary.map((g) => g.id));
  for (const c of pack.cards) for (const t of c.terms || []) assert.ok(ids.has(t), `${c.id}: ${t}`);
});
