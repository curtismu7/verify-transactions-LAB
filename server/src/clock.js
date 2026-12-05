// The lab clock. Demo time is real time plus an offset the demo can advance, so expiry can be
// shown live ("fast-forward past expiresAt") without waiting. Every timestamp the lab shows that
// depends on this clock is labelled demo time. Reset zeroes the offset.
let offsetMs = 0;

export function now() { return Date.now() + offsetMs; }
export function advance(ms) { offsetMs += Number(ms) || 0; return now(); }
export function reset() { offsetMs = 0; }
export function offset() { return offsetMs; }
