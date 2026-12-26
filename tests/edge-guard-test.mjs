// A test whose Edge stops answering ends at once and says why (tests/edge-guard.mjs): the answer never comes, a window of the browser
// holds the page, the page crashes, Edge is ended, the server stays silent. Each case is staged for real in an own process. Run: node tests/edge-guard-test.mjs
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { ok, skip, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeStop } from './edge-cdp.mjs';
import path from 'node:path';
import { endEdgeNamed } from '../tools/temp-run.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PFAD setzen)'); process.exit(0); }

// next to seven other scripts Edge needs long to start: the limits are wide enough for that
const SHORT_MS = 15000, LONG_MS = 60000, SCRIPT_MS = 150000, KILL_AFTER_MS = 1000;
const NEVER = 'new Promise(() => {})';
/** A command that is never answered. @param {any} edge */
const swallowed = (edge) => edge.evalInPage(NEVER);
/** A window of the browser that nobody closes. @param {any} edge */
const dialog = (edge) => edge.evalInPage("alert('Halt')");
/** The page crashes while a command waits. @param {any} edge */
async function crashed(edge) {
  edge.dispatch('Page.crash').catch(() => { /* never answered: the crash is what is reported */ });
  return edge.evalInPage(NEVER);
}
/** Every process of this profile ends: Edge may have handed over to another one than the one the test started. @param {any} edge @param {any} start */
function ended(edge, start) {
  setTimeout(() => endEdgeNamed(path.basename(start.profileDir)), KILL_AFTER_MS);
  return edge.evalInPage(NEVER);
}
/** A page with a service worker (without a fetch handler), then an address the server never answers. @param {any} edge */
async function silent(edge) {
  const server = http.createServer((req, res) => {
    if (req.url === '/sw.js') res.writeHead(200, { 'content-type': 'text/javascript' }).end('');
    else if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html' }).end("<script>navigator.serviceWorker.register('/sw.js')</script>");
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  try {
    await edge.dispatch('Page.navigate', { url: `${base}/` });
    await waitUntil(() => edge.evalInPage('navigator.serviceWorker.getRegistration().then((r) => !!r?.active)'), LONG_MS, 100);
    await edge.dispatch('Page.navigate', { url: `${base}/never` });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
/** What goes wrong, per case. @type {Record<string, (edge: any, start: any) => Promise<any>>} */
const FAILURES = { swallowed, dialog, crashed, ended, silent };

/** Stage one case in this process. @param {string} name */
async function stage(name) {
  const { start, edge } = await edgeBegin('edge-guard-');
  try {
    await edge.dispatch('Page.navigate', { url: 'data:text/html,<p>guard</p>' });
    // the answer to Page.navigate can come before the event that names the new page
    await waitUntil(() => edge.evalInPage("document.body?.textContent === 'guard'"), LONG_MS, 100);
    ok(true, `case ${name} begins`);
    await FAILURES[name](edge, start);
  } catch (e) {
    console.log(`caught: ${e.message.split('\n')[0]}`);
  } finally {
    edge.closeEdge();
    await edgeStop(start);
  }
}

/** Run one case in its own process. @param {string} name @param {number} limit answer time limit */
function runCase(name, limit) {
  const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name],
    { encoding: 'utf8', timeout: SCRIPT_MS, env: { ...process.env, LH_EDGE_ANSWER_MS: String(limit) } });
  const lines = run.stdout.split('\n').filter((l) => l.startsWith('FEHLER'));
  return { run, line: lines[0] || '', page: lines.find((l) => l.includes('the page ') && l.includes('a new ')) || '',
    server: lines.find((l) => l.includes('the server ')) || '' };
}

/** What a new command gets from the page afterwards: a lost answer and a held page read differently. @type {Record<string, RegExp>} */
const PAGE_AFTER = { swallowed: /the page answers a new Runtime\.evaluate/, dialog: /the page gives no answer to a new Runtime\.evaluate/ };

/** Run one case and check what it says. @param {string} name @param {number} limit answer time limit @param {RegExp} reason */
function proof(name, limit, reason) {
  const { run, line, page } = runCase(name, limit);
  if (PAGE_AFTER[name]) ok(PAGE_AFTER[name].test(page), `${name}: fragt die Seite noch einmal (${page})`);
  ok(run.status === 1, `${name}: das Skript endet selbst mit Code 1 (${run.status} ${run.signal || ''})`);
  ok(reason.test(line), `${name}: nennt den Grund (${line.slice(0, 160)})`);
  ok(/page data:text\/html.*last checks: case/.test(line) && /Runtime\.evaluate|Page\.crash/.test(line), `${name}: nennt Seite, letzte Prüfungen und Befehl (${line})`);
  ok(run.stdout.includes('caught: Edge'), `${name}: der wartende Befehl bricht ab`);
}

/** A navigation that never arrives: the report says how far the request got, what the service worker does and whether the server answers. */
function proofSilent() {
  const { line, server } = runCase('silent', SHORT_MS);
  ok(/no answer to Page\.navigate .*\/never within 15 s/.test(line), `silent: nennt den Befehl (${line.slice(0, 160)})`);
  ok(/Document http:\S+\/never \[\d+ s, sent, no answer\]/.test(line), `silent: die Anfrage ist raus und unbeantwortet, mit Alter (${line.slice(-160)})`);
  ok(/service worker: activated \w+/.test(line), 'silent: nennt den Zustand des Service Workers');
  ok(/the server gives no answer \(TimeoutError\) to the test itself for http:\S+\/never/.test(server), `silent: fragt selbst beim Server nach (${server.slice(0, 160)})`);
}

if (process.argv[2]) await stage(process.argv[2]);
else {
  proof('swallowed', SHORT_MS, /no answer to Runtime\.evaluate new Promise.* within 15 s/);
  proof('dialog', SHORT_MS, /no answer to .*alert.*open window: alert 'Halt'/);
  proof('crashed', LONG_MS, /page of Edge crashed/);
  proof('ended', LONG_MS, /closed the DevTools connection/);
  proofSilent();
}
