// The Learn view: what the pattern is, where it fits, what is simulated, and the Real-mode setup
// the owner does. Product claims cite the source article; anything measured only in Mock is labelled.
import React from 'react';
import JsonPane from '../components/JsonPane.jsx';

export default function LearnView({ info }) {
  return (
    <div className="grid2">
      <section className="card" aria-label="The pattern">
        <h2>The pattern</h2>
        <p>
          PingOne Verify handles identity verification as a hosted experience (Web Verify) plus a
          small API. An application that already owns its workflow — an HR suite, a low-code
          platform, a custom app — needs exactly two operations:
        </p>
        <ol>
          <li><strong>Create the verification transaction</strong> — <code>POST /v1/environments/&#123;envId&#125;/users/&#123;userId&#125;/verifyTransactions</code></li>
          <li><strong>Retrieve it for the status</strong> — <code>GET /v1/environments/&#123;envId&#125;/users/&#123;userId&#125;/verifyTransactions/&#123;transactionId&#125;</code></li>
        </ol>
        <h3>The callback is a knock, not the result</h3>
        <p>
          For event-driven integrations the create request can arm a completion callback: Verify
          GETs the app's URL when the transaction first reaches SUCCESS or FAIL. The callback
          carries <em>no transaction id and no status</em> — only the correlation header the app
          itself put there. The app resolves that reference and performs the same GET. And when a
          transaction expires, no callback fires at all: the GET is the only source of the result.
        </p>
        <h3>States</h3>
        <p>REQUESTED → INITIATED → IN_PROGRESS → SUCCESS | FAIL, with EXPIRED when the deadline passes unmet.</p>
        <h3>Where it fits</h3>
        <p>
          Any platform that can call an authenticated API on a schedule (or receive a webhook) and
          later consume an outcome. The article names Workday Orchestrate, Greenhouse, BambooHR and
          SAP SuccessFactors as examples; the Verify side never changes.
        </p>
        <p className="notice" data-tone="info">
          Source: Mike Simon, &ldquo;Adding Identity Verification Without the Integration Tax: An
          API-Driven Integration Pattern for PingOne Verify&rdquo;. Behaviour shown here is the lab&apos;s
          simulation of the documented pattern, labelled simulated in Mock; the pattern&apos;s product
          claims are UNVERIFIED until the owner runs Real mode against a tenant.
        </p>
      </section>

      <section className="card" aria-label="Modes and setup">
        <h2>Mock and Real</h2>
        <p>
          <strong>Mock</strong> (default): everything is in-process — the Verify service, the state
          machine, expiry and the callback. Zero outbound network; the netguard refuses and records
          any attempt.
        </p>
        <p>
          <strong>Real</strong> (owner-run): the lab performs exactly the two operations against
          your own PingOne environment with a worker client. The person completes Web Verify in
          their own browser; this lab never embeds it.
        </p>
        {info?.realAvailable ? (
          <div className="notice" data-tone="ok">Real is configured (VTL_REAL_* present in this lab&apos;s .env).</div>
        ) : (
          <div className="notice" data-tone="info">
            Real is not configured. The owner adds these to the lab&apos;s .env (beside
            docker-compose.yml; never committed):
            <JsonPane name="Missing settings" value={info?.realMissing || []} decode={false} />
          </div>
        )}
        <h3>What is simulated</h3>
        <ul>
          <li>The Verify service and its state machine (in Mock)</li>
          <li>Web Verify — the capture experience (in Mock; linked, never embedded, in Real)</li>
          <li>Phone/email values (the lab never sends a real SMS or email)</li>
        </ul>
      </section>
    </div>
  );
}
