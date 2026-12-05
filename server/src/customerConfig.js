// customer.config.json (optional, git-ignored) overrides the cast values that brand the story.
// Only these four are read: brand, person, userId, highValue (short plain strings; everything else
// in the file is ignored). The default vertical is airlines; the packs stay selectable in the header.
import fs from 'node:fs';

const NAME = /^[A-Za-z0-9][A-Za-z0-9 .,'&()/-]{0,79}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export const CAST_OVERRIDES = (file) => {
  if (!file) return {};
  try {
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    const out = {};
    for (const [short, key, re] of [
      ['brand', 'castBrand', NAME],
      ['person', 'castPerson', NAME],
      ['userId', 'castUserId', ID],
      ['highValue', 'castHighValue', NAME],
    ]) {
      const v = cfg?.cast?.[short];
      if (typeof v === 'string' && v.trim() && re.test(v.trim())) out[key] = v.trim();
    }
    return out;
  } catch { /* unreadable or invalid: the pack defaults stand */ return {}; }
};
