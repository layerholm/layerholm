// The double-tap mode over the stock (tests/every-button-double.mjs).
process.env.SWEEP_DOUBLE = '1';
await import('./every-button-edge-test.mjs');
