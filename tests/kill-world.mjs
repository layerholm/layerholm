// World of the tests that end the app for real at a chosen statement (tests/kill-at.mjs): the app with a Bambu stand-in
// (tests/spool-slot-world.mjs) and a stand-in for ntfy that keeps what the app sends.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { waitUntil, TESTS } from './helpers.mjs';
import { slotWorld, must, close } from './spool-slot-world.mjs';
import { tempDir } from '../tools/temp-run.mjs';

/** Stand-in for ntfy: keep title and text. @param {string[]} got @returns {Promise<http.Server>} */
async function startNtfy(got) {
  const server = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d)).on('end', () => {
      const sent = JSON.parse(String(Buffer.concat(parts)));
      got.push(`${sent.title} ${sent.message}`);
      res.end('{}');
    });
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  return server;
}

/**
 * The app, ready to be ended: dieAt(expression) arms the end, gone() says whether it happened.
 * @returns {Promise<{ w: any, got: string[], dieAt: (at: string) => void, gone: () => boolean, waitGone: (ms: number) => Promise<boolean>,
 *   end: () => Promise<void> }>}
 */
export async function killWorld() {
  /** @type {string[]} */
  const got = [];
  const ntfy = await startNtfy(got);
  const killAt = path.join(tempDir('kill-'), 'kill-at');
  const w = await slotWorld({ args: ['--import', pathToFileURL(path.join(TESTS, 'kill-at.mjs')).href], env: { LH_KILL_AT: killAt } });
  const server = `http://127.0.0.1:${/** @type {any} */ (ntfy.address()).port}`;
  await must(w, 'PUT', 'notify/config', { channel: 'ntfy', ntfy_server: server, ntfy_topic: 'layerholm-test' });
  /** Has the app process ended? */
  const gone = () => w.app.srv.exitCode !== null || w.app.srv.signalCode !== null;
  /** End the app before the first statement that matches. @param {string} at */
  const dieAt = (at) => fs.writeFileSync(killAt, at);
  /** Wait until the app process has ended. @param {number} ms */
  const waitGone = (ms) => waitUntil(gone, ms);
  /** Stop everything. */
  const end = async () => { ntfy.close(); await close(w); };
  return { w, got, gone, dieAt, waitGone, end };
}
