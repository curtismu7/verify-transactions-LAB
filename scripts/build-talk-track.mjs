#!/usr/bin/env node
// Writes docs/talk-track.md from the talk-track data (so the doc and the header's Talk track
// dialog cannot drift).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderTalkTrackMarkdown } from '../server/src/talkTrackMarkdown.js';

const file = fileURLToPath(new URL('../docs/talk-track.md', import.meta.url));
fs.writeFileSync(file, renderTalkTrackMarkdown());
console.log('wrote docs/talk-track.md');
