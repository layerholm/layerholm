// Preload (--import) that makes a server start slowly, like a busy machine does: before server.js runs, the process sleeps for
// LAYERHOLM_TEST_START_DELAY_S seconds (sleep, no CPU). Other node processes (the test itself, helpers) are not delayed.
const seconds = Number(process.env.LAYERHOLM_TEST_START_DELAY_S) || 0;
if (seconds > 0 && /server\.js$/.test(process.argv[1] || '')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);
