// Tests that move Date.now() to let time pass: the monotonic clock and the uptime have to see it too, or the app takes it for a clock
// that was set. jump() is the other way round: only the wall clock moves.
import os from 'node:os';

const MS_PER_S = 1000;

/**
 * From now on performance.now() and os.uptime() follow Date.now(). Call after Date has been replaced.
 * @returns {{ now: () => number, jump: (ms: number) => void, stop: () => void }} now = the true time (without jumps), in ms since 1970
 */
export function followDate() {
  const real = performance.now, uptime = os.uptime, start = Date.now(), mono = real.call(performance), up = uptime() * MS_PER_S;
  let jumped = 0;
  /** Time that passed since the call. */
  const passed = () => Date.now() - jumped - start;
  performance.now = () => mono + passed();
  os.uptime = () => (up + passed()) / MS_PER_S;
  return {
    now: () => Date.now() - jumped,
    /** The clock is set: the caller has moved Date by this much. */
    jump(ms) { jumped += ms; },
    /** Back to the real ones. */
    stop() { performance.now = real; os.uptime = uptime; },
  };
}
