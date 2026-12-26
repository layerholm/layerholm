// No DevTools command of a test waits for ever. A command without an answer (the page hangs, a window of the browser holds it), a
// dropped connection or a crashed page ends the script at once and says which command, which page, which window is open and what
// was checked last. Used by tests/edge-cdp.mjs.
import { inspect } from 'node:util';
import { step, lastChecks } from './exit-report.mjs';

/** Longest wait for an answer. A command of the tests takes seconds, under heavy load a screenshot of a long page some tens of seconds. */
const ANSWER_MS = Number(process.env.LH_EDGE_ANSWER_MS) || 120000;
const NAME_CHARS = 100, REQUESTS_SHOWN = 8, PROBE_MS = 5000;

/** A request of the page without an end yet. @typedef {{ type: string, url: string, loader: string, since: number, network: boolean, answered: boolean }} Open */

/**
 * What each event of the browser does to the open requests.
 * @param {Map<string, Open>} open requests without an end
 * @returns {Record<string, (p: any) => any>}
 */
function openEvents(open) {
  /** Note how far a request got. @param {string} id @param {'network'|'answered'} key */
  const mark = (id, key) => { const r = open.get(id); if (r) r[key] = true; };
  /** A request is over. @param {any} p */
  const done = (p) => open.delete(p.requestId);
  return {
    'Network.requestWillBeSent': (p) => open.set(p.requestId,
      { type: p.type, url: p.request.url, loader: p.loaderId, since: Date.now(), network: false, answered: false }),
    'Network.requestWillBeSentExtraInfo': (p) => mark(p.requestId, 'network'),
    'Network.responseReceived': (p) => mark(p.requestId, 'answered'),
    'Network.loadingFinished': done,
    'Network.loadingFailed': done,
    /** The main frame has its new document. @param {any} p */
    'Page.frameNavigated': ({ frame }) => {
      if (frame.parentId) return;
      for (const [id, r] of open) if (r.type !== 'Document' && r.loader !== frame.loaderId) open.delete(id);
    },
  };
}

/**
 * The requests without an end. A page that is left does not report the end of every request: what belongs to the document before is dropped,
 * or old requests would read like a server that does not answer. A document request is the next page on its way and stays.
 * @returns {{ seen: (method: string, params: any) => void, say: () => string }}
 */
function requestWatch() {
  /** @type {Map<string, Open>} */
  const open = new Map();
  const events = openEvents(open);
  /** How far a request got. @param {Open} r */
  const how = (r) => {
    if (r.answered) return 'answered, body not finished';
    return r.network ? 'sent, no answer' : 'not on the network (waiting in Edge or with the service worker)';
  };
  /** The newest requests, each with its age. */
  const say = () => [...open.values()].slice(-REQUESTS_SHOWN)
    .map((r) => `${r.type} ${r.url} [${Math.round((Date.now() - r.since) / 1000)} s, ${how(r)}]`).join(' | ') || 'none';
  return { seen: (method, params) => events[method]?.(params), say };
}

/**
 * What the page is, which window of the browser is open and what its service worker does, as its events say.
 * @returns {{ seen: (message: any) => void, say: () => string }}
 */
function pageWatch() {
  let url = 'about:blank', dialog = '';
  /** @type {Map<string, string>} state per version of a service worker */
  const workers = new Map();
  const requests = requestWatch();
  /** Note the workers of pages; the browser's own ones say nothing about the app. @param {any[]} versions */
  const workerNote = (versions) => {
    for (const v of versions) if (v.scriptURL.startsWith('http')) workers.set(v.versionId, `${v.status} ${v.runningStatus}`);
  };
  /** Follow one event. @param {{ method?: string, params?: any }} message */
  const seen = ({ method = '', params }) => {
    if (method === 'Page.frameNavigated' && !params.frame.parentId) url = params.frame.url;
    if (method === 'Page.javascriptDialogOpening') dialog = `${params.type} ${inspect(params.message)}`;
    if (method === 'Page.javascriptDialogClosed') dialog = '';
    if (method === 'ServiceWorker.workerVersionUpdated') workerNote(params.versions);
    requests.seen(method, params);
  };
  /** The page as far as it is known. */
  const say = () => `page ${url}; open window: ${dialog || 'none'}; service worker: ${[...workers.values()].join(', ') || 'none'}; `
    + `last checks: ${lastChecks().join(' · ') || 'none'}; open requests: ${requests.say()}`;
  return { seen, say };
}

/** Name of a command for a report. @param {string} method @param {any} params @returns {string} */
const commandName = (method, params) => `${method} ${String(params.expression || params.url || '').replace(/\s+/g, ' ')}`.trim().slice(0, NAME_CHARS);

/**
 * The page did not arrive: does the server answer the same address to the test itself? Tells a silent server from a browser that does not ask.
 * @param {string} url address of the last Page.navigate
 * @returns {Promise<void>}
 */
async function serverProbe(url) {
  if (!url.startsWith('http://127.0.0.1:')) return;
  const from = Date.now();
  const said = await fetch(url, { signal: AbortSignal.timeout(PROBE_MS) }).then((r) => `answers ${r.status}`, (e) => `gives no answer (${e.cause?.code || e.name})`);
  console.log(`FEHLER  the server ${said} to the test itself for ${url} (${Date.now() - from} ms)`);
}

/**
 * Does the page still take a new command? Tells a lost answer from a page whose script runs on and on or that a window holds.
 * @param {(data: string) => void} transmit send over the socket
 * @param {Map<number, any>} waiting calls without an answer, the probe joins them
 * @param {number} id a number no command of the test has
 * @returns {Promise<void>}
 */
async function pageProbe(transmit, waiting, id) {
  const said = await new Promise((done) => {
    const timer = setTimeout(() => done('gives no answer to'), PROBE_MS);
    waiting.set(id, { ok: () => done('answers'), reject: () => done('refuses'), what: 'probe', timer });
    transmit(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: '1' } }));
  });
  clearTimeout(waiting.get(id)?.timer);
  waiting.delete(id);
  console.log(`FEHLER  the page ${said} a new Runtime.evaluate`);
}

/**
 * The commands of one DevTools connection.
 * @param {(data: string) => void} transmit send over the socket
 * @param {() => boolean} isOpen is the socket still open?
 * @returns {{ send: (method: string, params?: any) => Promise<any>, message: (m: any) => void, lost: (why: string) => Promise<void> }}
 */
export function createEdgeCommands(transmit, isOpen) {
  /** @type {Map<number, { ok: (r: any) => void, reject: (e: Error) => void, what: string, timer: NodeJS.Timeout }>} */
  const waiting = new Map();
  const page = pageWatch();
  let nr = 0, over = '', address = '';

  /** Nothing more will be answered: say why once, fail what waits and what comes. @param {string} why */
  async function lost(why) {
    if (over) return;
    over = why;
    console.log(`FEHLER  ${why}; ${page.say()}; waiting: ${[...waiting.values()].map((c) => c.what).join(' | ') || 'nothing'}`);
    process.exitCode = 1;
    // before the waiting script goes on and stops its server
    if (isOpen()) await pageProbe(transmit, waiting, ++nr);
    await serverProbe(address);
    for (const call of waiting.values()) { clearTimeout(call.timer); call.reject(new Error(`Edge: ${why} (${call.what})`)); }
    waiting.clear();
  }

  /** Send a command of the DevTools protocol. @param {string} method @param {any} [params] @returns {Promise<any>} */
  function send(method, params = {}) {
    const what = commandName(method, params);
    step(`Edge ${what}`);
    if (method === 'Page.navigate') address = params.url;
    // a closed socket drops what is sent without a word
    if (over || !isOpen()) return Promise.reject(new Error(`Edge is gone (${over || 'DevTools connection closed'}), ${what} was not sent`));
    return new Promise((ok, reject) => {
      nr += 1;
      const timer = setTimeout(() => lost(`Edge gave no answer to ${what} within ${ANSWER_MS / 1000} s`), ANSWER_MS);
      waiting.set(nr, { ok, reject, what, timer });
      transmit(JSON.stringify({ id: nr, method, params }));
    });
  }

  /** Hand an answer to the waiting call. @param {{ id?: number, error?: { message: string }, result?: any }} d */
  function answer(d) {
    const call = waiting.get(Number(d.id));
    if (!call) return;
    waiting.delete(Number(d.id));
    clearTimeout(call.timer);
    if (d.error) call.reject(new Error(d.error.message)); else call.ok(d.result);
  }

  /** One message of the browser. The app asks before a page with unsaved input is left: a test that moves on must not hang on that question.
   * @param {any} m */
  function message(m) {
    page.seen(m);
    if (m.method === 'Inspector.targetCrashed') lost('the page of Edge crashed');
    else if (m.method !== 'Page.javascriptDialogOpening' || m.params.type !== 'beforeunload') answer(m);
    else send('Page.handleJavaScriptDialog', { accept: true }).catch(() => { /* reported by lost() */ });
  }
  return { send, message, lost };
}
