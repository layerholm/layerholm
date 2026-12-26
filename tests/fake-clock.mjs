// Preload for test processes (node --import): moves the clock by LAYERHOLM_TEST_CLOCK_OFFSET_MS milliseconds.
// Date.now() and new Date() see the shifted time, so an app server started with this preload thinks it is, say, 23:59 or
// 00:01 local time. File times written by the operating system stay real. The runner computes ONE offset and passes it on,
// so test process and servers agree on the clock (NODE_OPTIONS and the variable reach the child processes).
const offset = Number(process.env.LAYERHOLM_TEST_CLOCK_OFFSET_MS || 0);
if (offset) {
  const Real = Date;
  globalThis.Date = class extends Real {
    /** @param {...any} args */
    constructor(...args) { if (args.length === 0) super(Real.now() + offset); else super(...args); }
    /** @returns {number} */
    static now() { return Real.now() + offset; }
  };
}
