// The content pack builder, pure: buildPack() returns the Learning Hub pack from the story data, so
// the pack cannot drift from the lab. `node scripts/build-content-pack.mjs` writes content-pack.json;
// scripts/content-pack.test.mjs asserts the committed file matches this exactly.
import { castFor, fillDeep, talkTrack, storySteps } from '../server/src/storyData.js';
import { rawDiagram } from '../server/src/diagramData.js';

export function buildPack() {
  const cast = castFor({ query: {} });
  const talk = fillDeep(talkTrack(cast), cast);
  const steps = fillDeep(storySteps(cast), cast);
  const diagram = rawDiagram();
  return {
    schema: 'demo-content-pack/1',
    id: 'verify-transactions-lab',
    title: 'Verify Transactions Lab',
    version: '0.1.0',
    demo: {
      id: 'verify-transactions-lab',
      name: 'Verify Transactions Lab',
      catalog: 'D150',
      baseUrl: 'http://localhost:7849',
      doctor: '/api/health',
      tags: ['pingone', 'ai-agent-security', 'simulated', 'learning'],
    },
    glossary: [
      { id: 'verify-transaction', term: 'Verify transaction', definition: 'One identity-verification attempt in PingOne Verify, created per user and policy. Its status walks REQUESTED, INITIATED, IN_PROGRESS, then SUCCESS or FAIL — and EXPIRED when the deadline passes unmet.', aliases: ['transaction'] },
      { id: 'web-verify', term: 'Web Verify', definition: 'PingOne Verify\u2019s hosted, browser-based capture experience: the calling application hands off with a link (or QR) and never builds the document-and-selfie flow itself.', aliases: ['hosted verification'] },
      { id: 'completion-callback', term: 'Completion callback', definition: 'An optional GET PingOne Verify makes to the calling application\u2019s URL when a transaction first reaches SUCCESS or FAIL. It carries no transaction id and no status — only the correlation headers the app itself put there — so it is a completion signal, never the result.', aliases: ['callback'] },
      { id: 'correlation-reference', term: 'Correlation reference', definition: 'An application-generated value sent in callback.headers at create time and matched against stored runs when the callback arrives. Uncorrelated callbacks are refused.', aliases: ['x-verification-ref'] },
      { id: 'integration-tax', term: 'Integration tax', definition: 'The extra orchestration layer a product-specific connector is assumed to need. The Verify Transactions pattern avoids it: any platform that can call an authenticated API can add verification with two operations.', aliases: [] },
    ],
    sources: [
      {
        id: 'verify-article',
        title: 'Adding Identity Verification Without the Integration Tax: An API-Driven Integration Pattern for PingOne Verify (Mike Simon)',
        url: 'https://developer.pingidentity.com/pingone-api/verify/verify-transactions/index.html',
        kind: 'product-doc',
        use: 'The pattern this lab teaches: the two operations, the create/response shape, the state names, the callback\u2019s completion-signal-only contract, and the no-callback-on-expiry exception.',
        status: 'read',
        checked: '2026-12-04',
      },
    ],
    cards: [
      { id: 'concept-two-calls', label: 'The pattern: two API calls', description: 'Create the transaction, then retrieve it. The workflow keeps ownership of its process; Web Verify hosts the capture.', group: 'concept', action: { type: 'route', href: '/#concept-two-calls' }, terms: ['verify-transaction', 'integration-tax'], story: 'S01' },
      { id: 'concept-handoff', label: 'The hosted hand-off', description: 'The create response\u2019s webVerificationUrl (or a notification) takes the person to Web Verify — branding, capture and retries live there.', group: 'concept', action: { type: 'route', href: '/#concept-handoff' }, terms: ['web-verify'], story: 'S02' },
      { id: 'try-poll', label: 'Try it: poll to a decision', description: 'Start a run, create the transaction, complete Web Verify, and poll the GET until the run is approved — no inbound endpoint anywhere.', group: 'try-it', action: { type: 'route', href: '/#try-poll' }, terms: ['verify-transaction'], story: 'S03' },
      { id: 'try-callback', label: 'Try it: the completion callback', description: 'Arm the callback at create time, complete Web Verify, deliver the knock, and watch the app correlate its reference and do the GET anyway.', group: 'try-it', action: { type: 'route', href: '/#try-callback' }, terms: ['completion-callback', 'correlation-reference'], story: 'S04' },
      { id: 'try-expiry', label: 'Try it: the quiet expiry', description: 'Abandon Web Verify and let the clock pass expiresAt: no callback fires, and the workflow learns the outcome only from its GET.', group: 'try-it', action: { type: 'route', href: '/#try-expiry' }, terms: ['completion-callback'], story: 'S05' },
      { id: 'try-uncorrelated', label: 'Try it: a wrong reference', description: 'A callback whose reference matches no run is refused 404 and changes nothing — the GET is still the only source of the result.', group: 'try-it', action: { type: 'route', href: '/#try-uncorrelated' }, terms: ['correlation-reference'], story: 'S06' },
      { id: 'concept-states', label: 'The transaction states', description: 'REQUESTED, INITIATED, IN_PROGRESS, then SUCCESS or FAIL — and EXPIRED when the deadline passes unmet.', group: 'concept', action: { type: 'route', href: '/#concept-states' }, terms: ['verify-transaction'], story: 'S07' },
      { id: 'setup-run', label: 'Run the lab', description: './scripts/run.sh (port 7849), then open http://localhost:7849. Mock needs no tenant and no credentials; Real is owner-configured in the lab\u2019s .env.', group: 'setup', action: { type: 'route', href: '/#setup-run' }, terms: [], story: 'S08' },
    ],
    stories: [
      { id: 'S01', title: 'The pattern: two API calls', say: 'A workflow that already owns its process adds identity verification with two operations: create the transaction, then retrieve it. No orchestration layer, no connector.' },
      { id: 'S02', title: 'The hosted hand-off', say: 'Web Verify is PingOne Verify\u2019s hosted experience: the app shows a link and the person does the rest. The calling app never builds document-and-selfie capture.' },
      { id: 'S03', title: 'Poll to a decision', say: 'The workflow retrieves the transaction until it is terminal — the simplest completion story, and no inbound endpoint is needed.' },
      { id: 'S04', title: 'The completion callback', say: 'On first SUCCESS or FAIL Verify GETs the app\u2019s callback URL. It is a knock on the door, not the result: the app correlates its reference and performs the same GET as the poller.' },
      { id: 'S05', title: 'The quiet expiry', say: 'A transaction that expires fires no callback at all. The workflow finds out the same way it always does: it asks the transaction.' },
      { id: 'S06', title: 'A wrong reference', say: 'A callback carrying a reference no run owns is refused and changes nothing. The GET remains the only source of the result.' },
      { id: 'S07', title: 'The transaction states', say: 'REQUESTED, INITIATED, IN_PROGRESS, SUCCESS or FAIL, and EXPIRED on the deadline. The diagram walks them in order.' },
      { id: 'S08', title: 'Run the lab', say: 'One port, mock by default, zero outbound calls. Real mode is the owner\u2019s: two PingOne settings files and the same two operations against a real environment.' },
    ],
  };
}
