# Safety

- Loopback bind only (`VTL_BIND` is the explicit opt-in the container uses); the compose file publishes `127.0.0.1` only (a test pins it).
- Host header must be a loopback name, the shared lab-proxy name, or one in `VTL_ALLOWED_HOSTS`; writes must be same-origin.
- Netguard blocks every non-loopback outbound connection (fetch, socket, DNS, UDP) with a self-test, and a test asserts the refusals. ONE exception: when Real mode is configured (the six `VTL_REAL_*` settings from the lab's own `.env`, owner-set), exactly the two PingOne hosts derived from `VTL_REAL_REGION` are allowlisted for Real mode's two operations. Mock makes zero outbound calls in every configuration. The worker client secret is write-only: never returned by any API, never logged, never echoed.
- Real mode performs exactly the two operations the article documents — token, create, GET — and nothing else. The real `webVerificationUrl` is shown for the visitor to open in their own browser; the lab never iframes or proxies Web Verify.
- Input is bounded and validated on every route: `userId` must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$` and be a string, display names are stripped of control and bidirectional characters and capped at 200, JSON bodies are capped at 64 kb, workspace ids are inert and capped at 64. The transaction store is bounded per workspace; event feeds are capped at 2000. No `eval`, `Function` or `vm` anywhere.
- Everything is rendered as React text; never `dangerouslySetInnerHTML`. The shared JsonPane renders JSON with the family's escaping.
- Workspaces (rule 13) scope every store: runs, transactions, events, demo time. Reset clears exactly one workspace, and its registered callback references with it.
- Everything in mock mode is synthetic: hosts end in `.invalid`/`.example`, ids are made up, no real credential, key or token exists anywhere. `.env.example` lists names only, never values.
- No tenant, credential or customer identifier ships. The source article is cited by title and author; its product claims stay labelled UNVERIFIED until the owner runs Real mode.
