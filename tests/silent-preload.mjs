// Preload for the app server of bambu-silent-edge-test.mjs: the two waits of the Bambu connection (ask again after 60 s, notice after
// 180 s) pass in under a second, so the test does not wait for minutes.
const real = globalThis.setTimeout;
/** Shortened waits in ms. @type {Record<number, number>} */
const SHORT = { 60000: 400, 180000: 900 };
globalThis.setTimeout = /** @type {any} */ ((/** @type {any} */ fn, /** @type {number} */ ms, /** @type {any[]} */ ...args) => real(fn, SHORT[ms] ?? ms, ...args));
