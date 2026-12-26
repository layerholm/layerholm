// german-all: allow legacy names (old page addresses of earlier versions are the test subject)
// The click part of route-names-edge-legacy-test.mjs as a script of its own (time limit per script).
process.argv[2] = 'clicks';
await import('./route-names-edge-legacy-test.mjs');
