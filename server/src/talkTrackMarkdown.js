// Renders docs/talk-track.md from the talk-track data (so the doc and the header's Talk track
// dialog cannot drift). `npm run talk-track` rewrites the file.
import { castFor, fillDeep, talkTrack, storySteps, VERTICALS, DEFAULT_VERTICAL } from './storyData.js';

export function renderTalkTrackMarkdown(vertical = DEFAULT_VERTICAL) {
  const cast = castFor({ query: { vertical } });
  const talk = fillDeep(talkTrack(cast), cast);
  const steps = fillDeep(storySteps(cast), cast);
  const lines = [
    '# Talk track',
    '',
    '<!-- Generated from server/src/storyData.js by `npm run talk-track`. Do not edit by hand. -->',
    '',
    `## What this page is`,
    '',
    `${cast.castBrand} needs identity verification before ${cast.castHighValue} can complete.`,
    `${cast.castWorkflow} owns the business process and has no Verify connector — and needs none:`,
    'the PingOne Verify Transactions API is two operations, and Web Verify hosts the capture',
    'experience. This lab walks the pattern with every hop visible.',
    '',
    '## The two operations',
    '',
    '1. **Create the verification transaction** — `POST /v1/environments/{envId}/users/{userId}/verifyTransactions`',
    '2. **Retrieve it for the status** — `GET /v1/environments/{envId}/users/{userId}/verifyTransactions/{transactionId}`',
    '',
    '## The beats',
    '',
    ...talk.map((t, i) => `${i + 1}. **${t.title}.** ${t.say}`),
    '',
    '## The walk (Run it tab, in order)',
    '',
    ...steps.map((s, i) => `${i + 1}. **${s.title}.** ${s.say}`),
    '',
    '## Other verticals',
    '',
    `The same story retells as ${VERTICALS.map((v) => v).join(', ')} — pick one in the header. Every`,
    'claim about the product behaviour stays labelled UNVERIFIED until the owner runs Real mode',
    'against a tenant; Mock mode is a simulation with zero outbound calls.',
    '',
  ];
  return lines.join('\n');
}
