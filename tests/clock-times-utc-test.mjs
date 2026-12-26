// Process time zone (found 17.12.2026 in the Linux container: server.js gives the server the display zone Europe/Berlin only when TZ is
// unset; a process on TZ=UTC read other hours and days than the app's today()): the same scripts run with TZ=UTC for the child
// processes at 23:30 UTC (00:30 Berlin: day already the next, before 03:00), 00:30 UTC (01:30 Berlin) and 02:30 UTC (03:30 Berlin:
// start backup due in the display zone, although the process clock says 02:30).
import { runAtTimes } from './clock-times.mjs';

const now = new Date();
const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
runAtTimes([
  ['23:30 UTC with TZ=UTC', new Date(Date.UTC(y, m, d, 23, 30, 0)), 'UTC'],
  ['00:30 UTC with TZ=UTC', new Date(Date.UTC(y, m, d + 1, 0, 30, 0)), 'UTC'],
  ['02:30 UTC with TZ=UTC', new Date(Date.UTC(y, m, d + 1, 2, 30, 0)), 'UTC'],
]);
