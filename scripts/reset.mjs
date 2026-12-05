// Reset: clears the running lab's state for the calling workspace (or "default" when no header
// is given). State is in-memory, so a stopped lab holds nothing; this talks to a running one.
const base = process.env.VTL_URL || 'http://127.0.0.1:7849';
const workspace = process.env.VTL_WORKSPACE || 'default';
try {
  const res = await fetch(`${base}/api/reset`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'sec-fetch-site': 'same-origin', 'x-workspace': workspace },
    body: '{}',
    signal: AbortSignal.timeout(5000),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.reset) {
    console.log(`reset: workspace ${body.workspace} cleared`);
  } else {
    console.error(`reset failed: ${res.status} ${JSON.stringify(body)}`);
    process.exit(1);
  }
} catch (e) {
  console.error(`reset failed: the lab at ${base} did not answer (${e.message}). Nothing to reset if it is not running.`);
  process.exit(1);
}
