# Talk track

<!-- Generated from server/src/storyData.js by `npm run talk-track`. Do not edit by hand. -->

## What this page is

AirGuard Airlines needs identity verification before a name change with a 62,000-mile travel-credit transfer can complete.
the membership operations workflow owns the business process and has no Verify connector — and needs none:
the PingOne Verify Transactions API is two operations, and Web Verify hosts the capture
experience. This lab walks the pattern with every hop visible.

## The two operations

1. **Create the verification transaction** — `POST /v1/environments/{envId}/users/{userId}/verifyTransactions`
2. **Retrieve it for the status** — `GET /v1/environments/{envId}/users/{userId}/verifyTransactions/{transactionId}`

## The beats

1. **Why we are here.** AirGuard Airlines needs identity verification before a name change with a 62,000-mile travel-credit transfer can complete. The workflow that owns this process has no Verify connector and needs no orchestration layer: it will use two API operations on the Verify Transactions API.
2. **Operation 1: create the transaction.** the membership operations workflow POSTs a verify transaction for Jordan Avery with a policy id and how to reach them. The response hands back the transaction id, a webVerificationUrl and an expiry time.
3. **The hosted hand-off.** Web Verify is PingOne Verify's hosted experience: the branding, capture and retries live there, so the calling app never builds a document-and-selfie flow. The app shows the link; the person does the rest.
4. **The states while they work.** REQUESTED, then INITIATED, then IN_PROGRESS, and finally SUCCESS or FAIL. If the person never finishes, the transaction expires on its own.
5. **Option A: poll.** The simplest completion story: retrieve the transaction on a schedule until it is terminal. No inbound endpoint, no firewall change — the calling system already knows how to call an API on a timer.
6. **Option B: the completion callback.** For event-driven systems, Verify GETs your callback URL when the transaction first reaches SUCCESS or FAIL. It is a knock on the door, not the result: no transaction id, no status. The app put its own reference in the callback headers; it resolves that reference and performs the GET.
7. **The quiet case: expiry.** A transaction that expires fires no callback at all. The workflow finds out the same way it always does: it asks the transaction. The GET is the source of the result, whatever transport told you to look.
8. **Where the pattern fits.** Any platform that can call an authenticated API and later consume an outcome can use this: HR suites, workflow engines, custom apps. The Verify side of the integration never changes: create, verify, retrieve.

## The walk (Run it tab, in order)

1. **The workflow needs verification.** AirGuard Airlines: a name change with a 62,000-mile travel-credit transfer is requested through the member app. the membership operations workflow starts a run that cannot finish until the person is verified.
2. **Create the transaction.** Operation 1 of 2: POST the verify transaction for Jordan Avery. The response carries the webVerificationUrl and an expiry.
3. **The person is invited.** The link (or a notification) takes Jordan Avery to Web Verify. The calling app never builds the capture experience.
4. **The person verifies.** Document and selfie per the policy; the transaction walks REQUESTED, INITIATED, IN_PROGRESS.
5. **Poll or callback.** Option A: poll the GET on a timer. Option B: a completion callback knocks — the app correlates its reference and does the GET anyway.
6. **The result.** SUCCESS, FAIL or EXPIRED, read from the GET. The workflow resumes; the app never trusted anything but the transaction.

## Other verticals

The same story retells as airlines, retail, health, finance — pick one in the header. Every
claim about the product behaviour stays labelled UNVERIFIED until the owner runs Real mode
against a tenant; Mock mode is a simulation with zero outbound calls.
