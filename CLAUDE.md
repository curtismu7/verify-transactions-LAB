# verify-transactions-lab

Demo-tier standalone app: the PingOne **Verify Transactions API** pattern from Mike Simon's article
*"Adding Identity Verification Without the Integration Tax"* — a workflow that already owns its
process adds identity verification with **two API operations** (create the Verify transaction, then
retrieve it), because Web Verify hosts the capture experience.

- Default vertical: `airlines` (AirGuard Airlines, a high-value account change needs verification);
  four packs in `server/src/storyData.js` (airlines, retail, health, finance), switchable in the header.
- Run: `./scripts/run.sh` (http://localhost:7849). Test: `npm test` (server = `node --test test/*.test.js`,
  a glob; web = vitest; scripts = `node --test scripts/*.test.mjs`). Preflight: `npm run doctor`.
  Reset: `npm run reset`. Talk track: `npm run talk-track`. Content pack: `npm run content-pack`.
- Core: `server/src/verifySim.js` (the simulated Verify service: state machine, expiry, callback
  delivery), `workflow.js` (the calling application: correlation refs, poll, callback receiver — the
  outcome comes ONLY from the GET), `verifyClient.js` (the two operations, raw request/response
  capture), `realTransport.js` (Real mode: worker token + the same two ops, named errors, write-only
  secret), `runLog.js` (the RunObservability record over the shared six layers), `storyData.js`
  (vertical packs + talk track), `diagramData.js` (diagram-studio/1 data), `chatCases.js` (what the
  chat's words mean: five actionable readings, a person's name after a verb/preposition — the last
  marker wins, known non-person nouns are not names — and a question + nothing sent otherwise),
  `hopsOf.js` (lab events -> demo-hop/1 via the vendored hop-detail).
- Decision contract (do not weaken): the completion callback is a **signal, not the result** — it
  carries no transaction id and no status; the app correlates its reference and performs the GET.
  Expiry fires **no callback**; a wrong reference is refused 404 and changes no state. Tests pin all
  three, and mutation checks confirm a test dies with each.
- Rules that bite: loopback bind only; same-origin writes; netguard with an empty allowlist in Mock
  and exactly the two PingOne hosts in Real (owner-set `VTL_REAL_*` in the lab's `.env`); the worker
  client secret is write-only (never returned, logged or echoed); only `.invalid`/`.example` hosts in
  shipped text; one port, 7849; `POST /api/mode` is exactly `{ source: "mock"|"real" }` and switches at
  runtime (409 + reason when Real is not configured); runs/transactions/events are per workspace (rule 13).
- Honesty rule: the pattern is from the article (cited in the Learn tab); Mock simulates the Verify
  service, the states and Web Verify, every row in the observability panel is tagged `simulated`, and
  the product claims stay UNVERIFIED until the owner runs Real mode against a tenant.
- Web: `web/src/App.jsx` (five tabs, Chat first, presenter, Reset, runtime Mock/Real toggle), `views/`
  ChatView (criterion 21: greeting, composer.kind chat, Try-one chips, All-prompts picker; the reply
  comes only from the run — text with nothing to act on gets a question and sends nothing),
  RunIt, DiagramView (shared diagram-kit + StepperBar over diagram-studio/1 data), WebVerifyView,
  LearnView; the shared `mode-modal` (vendored and pinned), shared RunObservability, JsonPane,
  TopMenu, agent-run (AgentColumn + AgentRunLayout + TurnSteps), hop-detail (vendored hopDetail.mjs +
  hop-catalog.json; hops mapped in `server/src/hopsOf.js` with plain-English titles). Colours from
  `standalone-ui.css` tokens only.
- Generated, never hand-edited: `docs/talk-track.md` (`npm run talk-track`), `content-pack.json`
  (`npm run content-pack`).
- Attribution: patterns copied from intent-console-lab-LAB, hitl-mfa-lab-LAB and cimd-LAB per the fork
  rules; no cross-repo imports.
