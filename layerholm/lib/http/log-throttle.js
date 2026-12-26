// Throttle for log lines that an outside client can trigger with every request (s12d2-4): per kind at most one line per window,
// the line after a quiet window carries the number of suppressed lines. The gateway keeps its own copy of this rule in gateway/lib/log.js
// (the gateway imports nothing from the app).
// Entry point: createLineThrottle({ everyMs, now }) → (kind) => number|null.

const WINDOW_MS = 60000;

/**
 * Throttle per kind of line.
 * @param {{ everyMs?: number, now?: () => number }} [options] window length, clock for tests
 * @returns {(kind: string) => number|null} null = do not write this line; otherwise the number of lines suppressed since the last written one
 */
export function createLineThrottle({ everyMs = WINDOW_MS, now = Date.now } = {}) {
  /** @type {Map<string, { from: number, suppressed: number }>} */
  const kinds = new Map();
  return (kind) => {
    const at = now();
    const state = kinds.get(kind);
    if (!state) { kinds.set(kind, { from: at, suppressed: 0 }); return 0; }
    if (at - state.from < everyMs) { state.suppressed++; return null; }
    const more = state.suppressed;
    state.from = at;
    state.suppressed = 0;
    return more;
  };
}
