// Preload for the app server of scale-rest-firmware-test.mjs: the clock runs ahead by the milliseconds written to the file
// LAYERHOLM_TEST_CLOCK_FILE, so the test can let minutes pass (deadline of a job, limit per minute of the device key) within a second.
import fs from 'node:fs';
import os from 'node:os';

const MS_PER_S = 1000;

const file = process.env.LAYERHOLM_TEST_CLOCK_FILE;
if (file) {
  const Real = Date, realMono = performance.now.bind(performance), uptime = os.uptime;
  /** Offset written by the test, 0 while there is no file. @returns {number} */
  const offset = () => (fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) || 0 : 0);
  globalThis.Date = class extends Real {
    /** @param {...any} args */
    constructor(...args) { if (args.length === 0) super(Real.now() + offset()); else super(...args); }
    /** @returns {number} */
    static now() { return Real.now() + offset(); }
  };
  // the time really passes for the server: the monotonic clock and the uptime see it, or the app takes it for a clock that was set
  performance.now = () => realMono() + offset();
  os.uptime = () => uptime() + offset() / MS_PER_S;
}
