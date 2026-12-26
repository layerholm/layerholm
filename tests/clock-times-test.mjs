// Time-of-day and date tests: the scripts below that touch the backup folder, the day names of packages and the local day run
// at times that broke them before (found 17.12.2026: two tests were red from midnight to 03:00 local, green otherwise).
// The clock is moved with tests/fake-clock.mjs (one offset for the script and every server it starts):
//   23:59 local, 00:01 local, 02:59 local (still before the 03:00 start of the backups), 03:00 local, 23:30 UTC (00:30 in Central Europe),
//   and a day after the build date of the release (VERSION says 2026-12-16 for the 17.12. build; clock on 2026-12-18 midday).
// Process time zone UTC: clock-times-utc-test.mjs (split, together they came close to the time limit of the runner). Shared part: clock-times.mjs.
// Against the old tests (without the fixes of 17.12.) the first four fail; LAYERHOLM_CLOCK_SCRIPTS=<name,...> narrows the list.
import { runAtTimes } from './clock-times.mjs';

const now = new Date();
const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
runAtTimes([
  ['23:59 local', new Date(y, m, d, 23, 59, 0)],
  ['00:01 local', new Date(y, m, d + 1, 0, 1, 0)],
  ['02:59 local', new Date(y, m, d + 1, 2, 59, 0)],
  ['03:00 local', new Date(y, m, d + 1, 3, 0, 5)],
  ['23:30 UTC', new Date(Date.UTC(y, m, d, 23, 30, 0))],
  ['one day after the VERSION date', new Date(2026, 11, 18, 12, 0, 0)],
]);
