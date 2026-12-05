# Verify Transactions API pattern lab spec

**Status:** draft
**Owner:** curtismu7 (approvals: repo creation, Real-mode credentials, any PR/merge/release)
**Tier:** Demo (declared in README; built under `~/Development/STANDALONE-RULES.md`)
**Port:** 7849 (allocator `--next`, 2026-12-04)
**Source:** Mike Simon, "Adding Identity Verification Without the Integration Tax: An API-Driven Integration Pattern for PingOne Verify" (product claims stay UNVERIFIED until the owner runs Real mode against a tenant)

## Goal

A standalone demo lab that teaches the article's pattern: an application that already owns its
workflow can add PingOne identity verification with **two API operations** — create a Verify
transaction, then retrieve it — because Web Verify hosts the capture experience. The lab shows a
calling application's workflow engine on one side and a simulated Web Verify experience on the
other, with every hop, state transition and raw payload visible.

The two teaching points the lab exists to land:

1. **Poll vs completion callback.** The callback is a *completion signal, not the result*: it
   carries no transaction id or status, so the calling app must correlate it through a reference
   it placed in `callback.headers`, then perform the GET anyway. On expiry, no callback fires at
   all.
2. **The transaction is the source of truth.** Whatever the transport, the app reads the outcome
   from `GET .../verifyTransactions/{transactionId}` — never from the callback.

Story: AirGuard Airlines' back-office workflow (the "calling platform") must verify a member's
identity before an agent may release a high-value account change (name change with travel-credit
payout). Cast tokens (`{{castBrand}}`, per rule 10) swap the scenario into retail, health and
finance verticals. Default vertical: airlines.

## Acceptance criteria (each one a runnable check)

### Pattern core (server)

1. `POST /api/workflow/requests` starts a workflow run that needs verification; the run gets a
   workflow id and a status of `AWAITING_VERIFICATION`.
2. Creating the verification calls the simulated Verify service exactly as the article's Step 1
   shows: `POST .../users/{userId}/verifyTransactions` with `verifyPolicy.id` and optional
   `sendNotification` (phone and/or email). The mock responds with the article's create shape:
   `id`, `transactionStatus.status: "REQUESTED"`, `qrUrl`, `webVerificationUrl`, `expiresAt`.
3. The run record stores the correlation triple the article describes: app-generated
   verification reference, PingOne `userId`, Verify transaction `id`.
4. `GET /api/workflow/requests/:id` returns the run with its current verification state, read
   from the transaction.
5. The transaction state machine moves `REQUESTED → INITIATED → IN_PROGRESS → SUCCESS | FAIL`
   and, if `expiresAt` passes without completion, to `EXPIRED`. Transitions are unit-tested
   directly (pure module, no HTTP).
6. **Poll path:** with polling selected, the workflow engine's poller calls the GET op on an
   interval (driven by the lab's tick clock, accelerated in demo time) until a terminal state,
   then completes or fails the workflow run. A test drives a full SUCCESS poll cycle and asserts
   the run finished with the transaction as the result source.
7. **Callback path:** with callback selected, the create request includes the article's
   `callback` object: `url` plus `headers` carrying the app's correlation reference
   (`x-verification-ref`). When the simulated transaction first reaches SUCCESS or FAIL, the
   simulator makes a GET to the callback URL with those headers. A test drives a full SUCCESS
   callback cycle: callback arrives with the ref but no transaction id or status; the engine
   resolves ref → (userId, transactionId), performs the GET, and completes the run.
8. **Callback = signal, not result (negative):** a test asserts the callback payload contains no
   transaction id and no transaction status field, and that the engine never treats callback
   arrival as an outcome — outcome comes only from the subsequent GET.
9. **Uncorrelated callback (negative):** a callback whose `x-verification-ref` matches no run is
   answered 404 and logged as uncorrelated; no run changes state.
10. **Expiry silences the callback (negative):** a transaction that reaches EXPIRED (per the
    article, "except when the transaction fails because it expired") produces **no** callback.
    The workflow run ends in a named expired state via its own poll/expiry check, and the UI
    shows that the callback never fired.
11. **FAIL path:** a scenario whose evidence fails ends with `transactionStatus.status: "FAIL"`,
    the callback (if armed) fires once, and the workflow run records a named verification-failed
    outcome.

### Mode rules (19 / 2 / 26)

12. `GET /api/info` returns `source` and `realAvailable`; `POST /api/mode` accepts exactly
    `{source: "mock"|"real"}` and 409s Real when unconfigured; the header toggle switches without
    restart and reloads data; the app opens on the shared mode-modal; the mode shown is the mode
    that runs.
13. **Mock** works fully offline (netguard self-test asserts zero outbound attempts); the Verify
    simulator, workflow engine and Web Verify pages are all in-process.
14. **Real** (owner-run, credentials in the lab's own `.env` beside the compose file, never in
    the repo): the lab performs exactly the two article operations against a real PingOne
    environment (worker client access token; env id, user id and policy id owner-supplied). The
    real `webVerificationUrl`/`qrUrl` from the create response is shown for the *visitor* to open
    in their own browser — the lab never iframes or proxies it, and makes no call the article's
    pattern does not make. Real is not offered where it would make a different call.

### Web (final UI standard, rules 22/24/24b/27/29/30)

15. First page of the walk-through carries the rule-29 header naming the demo, e.g. "Identity
    verification without an orchestration layer: the two-call Verify Transactions pattern".
16. Every JSON pane renders through the vendored shared `JsonPane` (Form/JSON toggle, no caps,
    hot keys); whole JWTs in panes show decoded Header/Payload/Signature via the shared decode
    path; colours come from the vendored `standalone-ui.css` tokens only.
17. The ReactFlow diagram is loaded by name from diagram-studio data (rule 17), with movable
    boxes, Simulate, Reset (restores positions) and speed control.
18. RunObservability panel (vendored, pinned) shows the run's log lines with timestamps and
    logged/simulated/not-logged tags; the lab's server writes one timestamped decision line per
    decision.
19. Trace envelope: W3C `traceparent` on every mock hop; raw request and response shown for the
    two API operations in both modes.
20. TopMenu vendored whole-directory with sha256 pin; page usable at 375px in dark and light;
    red reserved for the primary action and deny; selected tab = neutral fill + red underline +
    bold.

### Safety and ship gates

21. Loopback-only bind, Host allowlist, same-origin writes; Docker publishes `127.0.0.1:7849:`
    only, pinned by a test; container non-root, `restart: unless-stopped`.
22. User-supplied text (names, refs, ids) rendered inert; hostile input bounded; no
    `eval`/`Function`/`vm`; zero real outbound calls in Mock; only `.example`/`.invalid` hosts
    anywhere in the repo.
23. `GET /api/health` returns `demo-health/1`; doctor passes from a clean clone; Reset restores
    runs, simulator state and diagram box positions.
24. Tests: `node --test test/*.test.js` glob (server) and vitest (web) with real counts pasted;
    a test fails on an undefined `{{cast}}` token; tests portable (no author paths).
25. History scan 0; gitleaks clean; no forbidden identifiers; no AI attribution anywhere.
26. `node ~/Development/demo-kit-base/scripts/conformance.mjs <repo> --new --tier=Demo` → 0 FAIL.
27. `content-pack.json` validates; `docs/talk-track.md` generated; shelf entry
    `docs/shelf-entry.json` with port 7849.

## Unhappy paths (each needs a check too)

- **Expired transaction, callback armed:** no callback fires; poll/expiry check names the run
  expired; UI explains the silence (article: callback fires on SUCCESS/FAIL only, not expiry).
- **Callback before correlation is possible** (create response lost / engine restart in demo
  terms): uncorrelated callback → 404, logged, no state change; the run's poller still resolves
  the true state.
- **Wrong reference / forged callback:** ref matches nothing → same 404 path; a ref that matches
  a *different* run is still 404 (refs are single-use per run, one active run per ref).
- **Duplicate callback** (PingOne retries): idempotent — the engine re-GETs and returns the same
  result; run state does not regress (no transition out of a terminal state).
- **Real unconfigured:** Real disabled with a how-to tooltip; `POST /api/mode {source:"real"}` →
  409 with reason.
- **Real configured but PingOne unreachable:** named JSON error `{error, message}` (rule 23) in
  the result pane — never an HTML error page, hang or empty 200; fail-closed: no invented state.
- **Real configured but token/credentials refused (401):** same named-JSON error path, message
  names the failing hop.
- **Hostile input:** `userId`, policy id, ref and display names are inert strings with length
  caps; long/odd input in the create form cannot break state or rendering.
- **Duplicate create:** two creates produce two distinct transactions; the run keeps the one it
  created (no silent reuse) — creating again is a new attempt, shown as such.
- **Empty states:** no runs yet → explanatory empty state, not a blank pane.

## Out of scope

- The article's part 2 and 3: PingOne Verify **Web SDK** and **Native SDK** integration (noted
  as the next labs in the series; a seam comment in code marks where they'd plug in).
- Building an actual capture experience: Web Verify is simulated in Mock mode and *linked* (never
  embedded) in Real mode.
- verifiedData / metaData retrieval (article mentions them; the lab stays on the two core ops —
  a "go deeper" link cites the article).
- DaVinci / Journeys orchestration comparisons (referenced, not demonstrated).
- Any tenant provisioning: environment, user, policy creation are owner pre-steps documented in
  README's Real-mode section.
- No Privilege objects are created, so rule 28 does not apply.

## Protected / must not break

- Decision contract: outcome comes **only** from the transaction GET; the callback never carries
  or substitutes an outcome. This is the article's core distinction — tests 8-10 pin it, and no
  later change may weaken it.
- Mode honesty (rules 19/2/26): the mode shown is the mode that runs; Mock/Real toggle never
  removed; Real not offered where it would make a call the pattern doesn't make.
- Zero real outbound in Mock; secrets write-only (the worker client secret is never returned by
  any API or logged).
- Loopback-only bind + Host check + same-origin writes; Docker `127.0.0.1:` publish only.
- Fork/scaffold attribution line honest in README; no identifiers copied from any source repo.

## Verification plan

1. Server: `node --test test/*.test.js` on Node 26 — unit tests for the state machine,
   correlation, callback silence on expiry, idempotent duplicate callback; API tests for the two
   ops, mode 409, health, traceparent, named errors. Mutation spot-checks: flip the
   callback-carries-result bug in, watch a test fail.
2. Web: vitest + RTL with mocked fetch; palette/UI checks (`check-ui-patterns.mjs`,
   `check-css.sh`); 375px + both themes browser check.
3. Browser proof (Playwright): drive a full Mock SUCCESS run end-to-end through the proxy URL
   `https://local.ping-devops.com:8443/verify-transactions/` once shipped; drive FAIL, EXPIRED
   and uncorrelated-callback scenarios; screenshot evidence in the PR.
4. Clean-clone reviewer per build step (independent, skeptical): reruns from clean clone on
   Node 26, mutates key behaviours, hostile-inputs the forms, drives the real browser.
5. Conformance `--new --tier=Demo` 0 FAIL; history scan 0; gitleaks clean — before any repo
   creation request to the owner.
6. Real mode: owner-run only, after the owner supplies the tenant settings; verification evidence
   (a real create + GET pair) recorded by the owner; nothing deployed or published before the
   owner's go in-conversation.
