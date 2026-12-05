// Story data: the demo's narration, per vertical (rule 10). {{cast}}-style tokens are filled by
// castFor(); a test fails on an undefined token (fillDeep throws on a leftover {{...}}).
export const VERTICALS = ['airlines', 'retail', 'health', 'finance'];
export const DEFAULT_VERTICAL = 'airlines';

const CAST = {
  airlines: {
    castBrand: 'AirGuard Airlines',
    castPerson: 'Jordan Avery',
    castUserId: 'user-jordan-avery',
    castActor: 'membership operations',
    castHighValue: 'a name change with a 62,000-mile travel-credit transfer',
    castWorkflow: 'the membership operations workflow',
    castChannel: 'the member app',
  },
  retail: {
    castBrand: 'Meridian Retail',
    castPerson: 'Rowan Ellis',
    castUserId: 'user-rowan-ellis',
    castActor: 'loyalty operations',
    castHighValue: 'a loyalty-account consolidation worth 240,000 points',
    castWorkflow: 'the loyalty operations workflow',
    castChannel: 'the store portal',
  },
  health: {
    castBrand: 'Bluewater Health',
    castPerson: 'Priya Natt',
    castUserId: 'user-priya-natt',
    castActor: 'records administration',
    castHighValue: 'a records release to a new personal representative',
    castWorkflow: 'the records administration workflow',
    castChannel: 'the patient portal',
  },
  finance: {
    castBrand: 'Harborline Bank',
    castPerson: 'Sam Okafor',
    castUserId: 'user-sam-okafor',
    castActor: 'payments operations',
    castHighValue: 'a payee change on a savings account',
    castWorkflow: 'the payments operations workflow',
    castChannel: 'the online bank',
  },
};

export function castFor(req) {
  const requested = String((req?.query?.vertical) || req?.get?.('x-vertical') || '').toLowerCase();
  const vertical = VERTICALS.includes(requested) ? requested : DEFAULT_VERTICAL;
  return { vertical, ...CAST[vertical], ...(req?.app?.locals?.castOverrides || {}) };
}

// Deep-fills {{token}} occurrences in any string within the value tree. Throws on a token that
// has no cast value, so a typo can never ship (the rule-10 test rides on this).
export function fillDeep(value, cast) {
  if (typeof value === 'string') {
    return value.replace(/\{\{([a-zA-Z][A-Za-z0-9]*)\}\}/g, (whole, key) => {
      if (!(key in cast)) throw new Error(`undefined story token: ${whole}`);
      return cast[key];
    });
  }
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, cast));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillDeep(v, cast)]));
  }
  return value;
}

// The talk track (rule 3): one entry per beat, in presenter order. Generated data, presented by
// the shared TalkTrackDialog.
export function talkTrack(cast) {
  return [
    {
      id: 'tt-setup',
      title: `Why we are here`,
      say: `${cast.castBrand} needs identity verification before ${cast.castHighValue} can complete. The workflow that owns this process has no Verify connector and needs no orchestration layer: it will use two API operations on the Verify Transactions API.`,
    },
    {
      id: 'tt-create',
      title: 'Operation 1: create the transaction',
      say: `${cast.castWorkflow} POSTs a verify transaction for ${cast.castPerson} with a policy id and how to reach them. The response hands back the transaction id, a webVerificationUrl and an expiry time.`,
    },
    {
      id: 'tt-handoff',
      title: 'The hosted hand-off',
      say: `Web Verify is PingOne Verify's hosted experience: the branding, capture and retries live there, so the calling app never builds a document-and-selfie flow. The app shows the link; the person does the rest.`,
    },
    {
      id: 'tt-states',
      title: 'The states while they work',
      say: 'REQUESTED, then INITIATED, then IN_PROGRESS, and finally SUCCESS or FAIL. If the person never finishes, the transaction expires on its own.',
    },
    {
      id: 'tt-poll',
      title: 'Option A: poll',
      say: 'The simplest completion story: retrieve the transaction on a schedule until it is terminal. No inbound endpoint, no firewall change — the calling system already knows how to call an API on a timer.',
    },
    {
      id: 'tt-callback',
      title: 'Option B: the completion callback',
      say: 'For event-driven systems, Verify GETs your callback URL when the transaction first reaches SUCCESS or FAIL. It is a knock on the door, not the result: no transaction id, no status. The app put its own reference in the callback headers; it resolves that reference and performs the GET.',
    },
    {
      id: 'tt-silence',
      title: 'The quiet case: expiry',
      say: 'A transaction that expires fires no callback at all. The workflow finds out the same way it always does: it asks the transaction. The GET is the source of the result, whatever transport told you to look.',
    },
    {
      id: 'tt-close',
      title: 'Where the pattern fits',
      say: 'Any platform that can call an authenticated API and later consume an outcome can use this: HR suites, workflow engines, custom apps. The Verify side of the integration never changes: create, verify, retrieve.',
    },
  ];
}

// The story script for the web UI's guided walk (pop-over bubbles are a later slice; this powers
// the step list and the diagram walkthrough's narration).
export function storySteps(cast) {
  return [
    { key: 's1', title: 'The workflow needs verification', say: `${cast.castBrand}: ${cast.castHighValue} is requested through ${cast.castChannel}. ${cast.castWorkflow} starts a run that cannot finish until the person is verified.` },
    { key: 's2', title: 'Create the transaction', say: `Operation 1 of 2: POST the verify transaction for ${cast.castPerson}. The response carries the webVerificationUrl and an expiry.` },
    { key: 's3', title: 'The person is invited', say: `The link (or a notification) takes ${cast.castPerson} to Web Verify. The calling app never builds the capture experience.` },
    { key: 's4', title: 'The person verifies', say: 'Document and selfie per the policy; the transaction walks REQUESTED, INITIATED, IN_PROGRESS.' },
    { key: 's5', title: 'Poll or callback', say: 'Option A: poll the GET on a timer. Option B: a completion callback knocks — the app correlates its reference and does the GET anyway.' },
    { key: 's6', title: 'The result', say: 'SUCCESS, FAIL or EXPIRED, read from the GET. The workflow resumes; the app never trusted anything but the transaction.' },
  ];
}
