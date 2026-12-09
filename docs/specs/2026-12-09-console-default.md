# Console-first Verify Transactions spec

**Status:** review candidate; blocked at 375×812 by shared-kit composer placement — **Owner:** curtismu7 — **Tier 2**

## Goal

Open on the shared Console and preserve one verification agent, draft and run when a visitor opens the existing Agent + Evidence workflow. Preserve Real create/retrieve evidence and the Web Verify continuation link. The supplied handoff says Agent + Evidence is already present, but origin/main `c422650` still has a custom hop list; this scoped change adopts the shared EvidenceColumn to satisfy that target.

## Acceptance criteria

1. `ConsoleViews` and its imported kits are byte-identical to AI-DEMO-Standalone origin/main, with kit SHA recorded and all relevant hash pins passing.
2. First load and Reset show the named diagram with no fabricated run state. Heading, explanation, exactly four steps and an API guide precede a visible prompt composer.
3. Preset selection fills the controlled prompt and submits once; typed messages require Send. Switching Console ↔ Details or workflow tabs does not re-run or recreate the agent.
4. Console uses the shared TokensView, separate activity Request/Response, collapsible/resizable panels; no lab CSS caps/overrides `.agentcol__dock`.
5. Existing Mock chat scenarios, failure text, refusal outcomes, raw verification proof and Web Verify continuation link remain. Details has all five shared evidence views.
6. Prompt and Send are fully in viewport at 1600×1000, 1600×800 and 375×812 in light and dark, initially and after Reset.
7. Existing Real stubs cover the Console/Details payload, actual Real badge, redacted credentials, raw create/retrieve proof and continuation link. Each new Real regression fails if its Real fixture/branch is removed; no live call.
8. Full tests, build, doctor, local gates and a no-env-file Docker Mock boot pass. Draft PR only, independent OpenCode review, status records updated.

## Unhappy paths

- Unknown prompt: a clarifying reply with no verification operation.
- Slow/repeated preset/Send: one in-flight run; no duplicate submission.
- Upstream failure: retain failed draft, restore it for editing on Retry without automatic resend.
- Mode change and Reset: clear run/draft, redraw neutral topology; neither starts an operation.
- Real access token: explicitly state that the obtained server-side worker token is redacted from browser evidence; no browser-active JWT exists or is invented.
- Long names and narrow view: bounded text, no clipped Send or sideways page scroll.

## Out of scope

Live tenant calls, Privilege objects, new credentials, kit modifications, workflow redesign, deployment, submodule pins and merging.

## Protected

Same-origin API boundaries, netguard, owner-only Real configuration, Web Verify URL, callback correlation and raw create/retrieve proof.

## Verification plan

Red/green UI regression tests, existing server Real transport stubs, Chromium production-Docker screenshots and interaction checks at both themes and sizes, full local gates and independent exact-diff review. Owner runs the documented live Real check or waives it.

## Current blocker (2026-12-09)

The shared kits are byte-identical to AI-DEMO-Standalone origin/main `de0411a02f52ea8b30bccdedda82f4ae31636a5f`; no vendored file was edited to fit this lab. Re-vendoring the published route correction resolved the former tiny desktop actors and diagram/activity pointer interception. Production-browser actor widths now measure 87–116px at 1600×800 and 116–156px at 1600×1000.

The completed light/dark production-Docker matrix passes 1600×1000 and 1600×800 on first load and after Reset. Both 375×812 cases fail acceptance criterion 6: the input starts at y=1337.3 (bottom 1379.3) and Send at the same y (bottom 1381.3), outside the 812px viewport. The shared phone layout stacks its introduction, diagram, chat and prompts; this lab's starter CSS also fixes the phone chat at 440px. That requires a reviewed compact-phone layout decision and subsequent lab re-vendor or scoped lab-owned starter adjustment, not a hidden fixed dock or a vendored-file edit. The phone runs, raw evidence, shared-menu Show details, one-agent invariant and Reset otherwise complete, with no page/console errors, external requests or horizontal page overflow. The six-case result is therefore **4 PASS / 2 FAIL**, and the branch is draft/review-only, not merge-ready.

Mode and Reset share one server-operation queue. A pending mode cannot overtake a newer Reset or clear its conversation, while failed mode selections retain the existing evidence. The Run-it poll HTTP route propagates a retired GET's 409 instead of a successful 200, and the engine records callback receipt only after its GET succeeds. Reset retires in-flight workflow create/GET continuations and workspace-late replies without resurrecting retired runs, events, callback references or evidence. One mounted agent survives navigation, Console errors retain the failed draft, and Retry restores it for editing without resending. Fully stubbed Real chat uses the configured user/policy, performs only create/GET operations, preserves failed-GET raw responses and continuation, redacts credentials, and never calls simulator-driven person activity. The full suite is 68 server, 1,163 web with one shared skip, and 13 script tests, with production build, doctor, attribution, immutable-revision standalone CSS and run-observability pins passing. Direct red/green mutations killed the poll-status, callback-receipt and full original Reset/mode block, then restored them to green; the Real-operation mutation also failed. The second independent review then identified a prompt between queued mode transitions and stale Run-it evidence after Reset. The final prompt gate waits for queued mode work; its regression fails without `beforeChat` awaiting `modeQueue`, and passes when the second transition returns to the already committed mode without discarding the conversation. The Run-it regression resolves the fresh record before the stale pre-Reset response: removing the `resetGeneration` check visibly replaces the fresh evidence with the stale record, and restoring that one guard rejects it. The first review's claimed ERROR-body Reset bug did not reproduce: mutating the candidate condition passed its new continuation test because `!lab.current()` already returns false normally and optional chaining handles a top-level result with no body. That candidate reorder was rejected and its regression test retained. The fresh independent exact-diff review of SHA-256 `ded9dfc259dceba60d9ac44a6d53ca3a8b565ea896759c298b612471513c1517` found no actionable correctness or regression defect, accepted both corrections and confirmed the vendored-file boundary. It did not rerun the supplied tests/browser evidence or approve merging; the phone acceptance blocker remains open.

## Story pin qualification (2026-12-09)

This change also carries the canonical browser Story source as an imported shared dependency, but the lab does not adopt or render Story mode. Every one of the 158 shared source files is byte-identical to `de0411a02f52ea8b30bccdedda82f4ae31636a5f`. The relevant agent-run, diagram-kit, animation, evidence, JsonPane, top-menu and vendor manifests all pass. The copied Story manifest is **not a passing lab conformance pin**: it expects four server-side Story files absent from this lab and does not cover additional browser-side canonical Story files. Do not reclassify those as hash mismatches or claim a green Story pin. A future Story adoption/removal decision must use a canonical, complete vendor/pin profile rather than editing the shared checker locally. The current detector checks the vendored Story source itself (24.story PASS), which is distinct from this lab conformance qualification.

Other dispositions: vendored `consumer.css` deliberately retains its canonical terminal blank line (`git diff --check` reports this one inherited byte); conformance Rule 25 requests Privilege GatewayTrace scaffolding that is not applicable to this two-operation PingOne Verify lab. Deferred SE k8s manifests remain an advisory under the standalone rulebook. Heavy checks ran locally and sequentially because the Air's SSH connection timed out. The final no-env production Docker boot is Mock, isolated from `.env`, and runs as uid 1000 on `127.0.0.1:17849`; `/api/health` is `demo-health/1` ready/offline and `/api/info` reports Real unavailable with its six settings absent. The rebuilt browser proof is the 4/6 matrix above. Current `check-agent-standard` criteria 24–28 all pass, with 28.extra a NOTE because the kit's ViewSwitch is composed through `kitExtra`. `check-ui-patterns` reports five advisory DRIFT pages (H1/T5 on all five, S1 on chat), zero enforced or failing pages. All eight conformance pins pass canonical-history validation, but the copied Story manifest remains subject to the qualification above, not a lab pin-pass claim. The broad legacy `check-css.sh` also FLAGS vendored agent-run/evidence colors and `prefers-color-scheme` rules and three vendored `!important` hits in console.css/top-menu.css; those canonical shared files are pinned and unchanged, so they are not locally rewritten in this Console branch. Live Real verification remains owner-run-or-waived; this branch has made no tenant or gateway calls.
