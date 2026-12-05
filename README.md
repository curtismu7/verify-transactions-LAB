# Verify Transactions Lab

**Tier: Demo** · Port 7849 (loopback only) · Repo: https://github.com/curtismu7/verify-transactions-LAB

Identity verification **without the integration tax**: a workflow that already owns its process adds
PingOne identity verification with two API operations — create a Verify transaction, then retrieve it —
because Web Verify hosts the capture experience. The optional completion callback is a knock on the
door, not the result: it carries no transaction id and no status, and on expiry it does not fire at
all. The GET is always the source of the result.

Source: Mike Simon, *"Adding Identity Verification Without the Integration Tax: An API-Driven
Integration Pattern for PingOne Verify"*. The pattern's product claims are labelled UNVERIFIED until
the owner runs Real mode against a tenant.

## What you see

- **Chat** (landing tab) — the verification agent greets you; type a request ("verify Jordan Avery with a poll", "run the callback flow for Priya Natt", "let them abandon it") or pick a prompt. Each turn runs the lab's real workflow and the reply comes only from the run: the steps render plain-English ("Create the Verify transaction", "The callback knocks", "Approve the request") with the raw calls one click away. Text with nothing to act on gets a question, and nothing is sent.
- **Run it** — the same engine without the persona: start a run, create the transaction (op 1), poll (op 2), raw request/response pairs plus the six-layer observability panel ("What each layer logged"), every row tagged `simulated` / `response` / `not-logged`.
- **Diagram** — the pattern as a ReactFlow diagram from diagram-studio/1 data: Simulate walks the two
  calls, the callback knock, the correlation and the GET; boxes drag, Reset restores.
- **Web Verify** — the person's side (simulated in Mock): pick what the person will do (approve,
  fail, abandon, wrong reference), advance the session, and — when a callback is armed — deliver the
  knock exactly as PingOne would.
- **Learn** — the pattern, the callback-vs-GET contract, the states, where the pattern fits, and the
  Real-mode setup.

Story: a member requests a high-value account change (name change with travel-credit payout); the
workflow cannot finish until the person is verified. Header switches the vertical: airlines (default),
retail, health, finance.## Run from a clone

Prerequisites: Node 26. Docker (OrbStack) only for the Docker form.

```sh
npm ci
npm run build        # builds web/
npm run doctor       # preflight: netguard self-test, scenario replay, port free
npm start            # http://127.0.0.1:7849
```

or one command: `./scripts/run.sh`

```sh
npm test             # 50 server (node --test) + 193 web (vitest) + script tests
npm run reset        # clear the running lab's state
```

Docker (OrbStack; publishes on 127.0.0.1 only):

```sh
HOST_PORT=7849 docker compose up --build -d
```

## Modes

- **Mock** (default, fully offline): the Verify service, its state machine, expiry and the callback
  are in-process mocks. Zero outbound network — the netguard refuses and records any attempt.
- **Real** (owner-run): set the six `VTL_REAL_*` values in this lab's own `.env` beside
  `docker-compose.yml` (see `.env.example`; the worker client secret is write-only). Real mode performs
  exactly the two operations against your PingOne environment; the person completes Web Verify in
  their own browser. `POST /api/mode` is exactly `{ source: "mock"|"real" }`; switching is refused 409
  while Real is unconfigured.

## Safety

See [docs/safety.md](docs/safety.md). Loopback-only bind, same-origin writes, netguard self-test,
bounded and inert input, per-workspace isolation, no secrets returned or logged, only
`.invalid`/`.example` hosts in shipped text.

## Attribution

Patterns copied from intent-console-lab-LAB, hitl-mfa-lab-LAB and cimd-LAB per the fork rules; the
Verify Transactions domain is this lab's own. No cross-repo imports.
