// Layerholm update helper for Windows: installs a signed release as SYSTEM when the app asks for it. The model is the Linux helper
// (layerholm/helper/update-helper.sh): the app is NOT trusted, it hands over one release name in the data folder and nothing else.
// Everything the helper writes lies in <program folder>\update-state, which only administrators may change; the app reads status.json,
// helper.json and ask-nonce there. Every failure code needs a German text in lib/core/update-helper.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { download } from './download.mjs';
import { Refused, installedVersion, isNewer, requestDrop, requestTake, sameVersion, serviceSettings } from './request.mjs';
import { signatureFits, trustedKeys } from './release-signature.mjs';
import { SETUP_FILE, SETUP_MANIFEST, setupManifestRead, setupVersion } from './setup-manifest.mjs';
import { previousRuns, setupRun } from './install.mjs';
import { rename } from './rename.mjs';

export const STATE_FOLDER = 'update-state';
const REQUEST_FILE = 'update-request';
const JSON_MAX = 512 * 1024;
const MANIFEST_MAX = 512;
const SIGNATURE_MAX = 4096;
const MB = 1024 * 1024;
/** Free space needed before anything is changed: next to the program for the unpacked version, in the data folder for its backup */
const SPARE_APP = 500 * MB;
const SPARE_DATA = 100 * MB;
const NONCE_BYTES = 16;
const ASK_MS = 10000;
/** Longest answer the app gives to the question */
const ANSWER_MAX = 64;
const LOG_LINES_MAX = 4000;
const MS_PER_S = 1000;
const TEXT_MAX = 60;

/** @typedef {{ repo: string, api: string, protocol: string }} Source */
/** @typedef {{ root: string, source: Source, runSetup?: typeof setupRun, runsBefore?: typeof previousRuns, free?: (folder: string) => number }} Options
 *   runSetup, runsBefore and free are for tests */

/** Free space of a drive. @param {string} folder @returns {number} bytes */
function freeSpace(folder) {
  const s = fs.statfsSync(folder);
  return s.bavail * s.bsize;
}

/** Only characters of version texts. @param {string} text @returns {string} */
const safe = (text) => text.replace(/[^A-Za-z0-9.() -]/g, '').slice(0, TEXT_MAX);

/** One run: its paths, its state for the app and its log. */
class Run {
  /** @param {string} root program folder */
  constructor(root) {
    this.root = root;
    this.folder = path.join(root, STATE_FOLDER);
    this.logFile = path.join(this.folder, 'update.log');
    this.state = { state: 'running', step: 'check', code: '', tag: '', from: '', to: '', started: Math.floor(Date.now() / MS_PER_S), finished: 0, rolled_back: false };
  }

  /** @param {string} name @returns {string} path in the state folder */
  file(name) { return path.join(this.folder, name); }

  /** @param {string} text @returns {void} */
  log(text) { fs.appendFileSync(this.logFile, `${new Date().toLocaleString('sv-SE')} ${text}\r\n`); }

  /** Keep the log short. @returns {void} */
  trimLog() {
    if (!fs.existsSync(this.logFile)) return;
    const lines = fs.readFileSync(this.logFile, 'utf8').split('\r\n');
    if (lines.length > LOG_LINES_MAX) fs.writeFileSync(this.logFile, lines.slice(-LOG_LINES_MAX / 2).join('\r\n'));
  }

  /** Write the state for the app, always as a whole file. A state that cannot be written is no reason to end an update. @returns {void} */
  save() {
    try {
      fs.writeFileSync(this.file('status.json.new'), `${JSON.stringify(this.state)}\n`);
      rename(this.file('status.json.new'), this.file('status.json'));
    } catch (e) { this.log(`Stand nicht geschrieben: ${/** @type {Error} */ (e).message}`); }
  }

  /** @param {string} step @returns {void} */
  step(step) { this.state.step = step; this.save(); this.log(`Schritt: ${step}`); }

  /** Remove something of this run; what is still in use goes with the next run. @param {string} name @returns {void} */
  drop(name) {
    try { fs.rmSync(this.file(name), { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }); } catch { this.log(`${name} bleibt bis zum nächsten Lauf liegen`); }
  }

  /** The end of the run. @param {'ok'|'failed'} state @param {string} [code] @returns {void} */
  end(state, code = '') {
    Object.assign(this.state, { state, code, finished: Math.floor(Date.now() / MS_PER_S) });
    if (state === 'ok') this.state.step = 'done';
    this.save();
  }

  /** Was the last run a success for this release? @returns {boolean} */
  lastOk() {
    try { return JSON.parse(fs.readFileSync(this.file('status.json'), 'utf8')).state === 'ok'; } catch { return false; /* no run yet */ }
  }
}

/** Remove what an interrupted run left behind. @param {Run} run @returns {void} */
function tidy(run) {
  for (const name of fs.readdirSync(run.folder)) {
    if (name.startsWith('work-') || name === 'ask-nonce') run.drop(name);
  }
  // the node.exe of the helper from before the last update (the setup renames it, because this program was running)
  try { fs.rmSync(path.join(run.root, 'update-helper', 'node-old.exe'), { force: true }); } catch { /* the next run removes it */ }
}

/** Load a file, any problem counts as a failed download. @param {string} url @param {string} file @param {number} max @param {Source} source */
async function load(url, file, max, source) {
  try { await download(url, file, max, source.protocol); } catch (e) { throw new Refused('download', `${path.basename(file)} nicht geladen (${/** @type {Error} */ (e).message})`); }
}

/** The release exists under this name, no draft, no pre-release. @param {string} file @param {string} tag @returns {boolean} */
function released(file, tag) {
  try {
    const a = JSON.parse(fs.readFileSync(file, 'utf8'));
    return a?.tag_name === tag && a.draft === false && a.prerelease === false;
  } catch { return false; /* not JSON */ }
}

/** Trusted keys of the installed helper. @param {Run} run @returns {Buffer[]} */
function installedKeys(run) {
  let text = '';
  try { text = fs.readFileSync(path.join(run.root, 'update-helper', 'release-signers'), 'utf8'); } catch { /* no file, no key */ }
  const keys = trustedKeys(text);
  if (!keys.length) throw new Refused('no-key', 'In release-signers steht kein öffentlicher Schlüssel');
  return keys;
}

/** Load the setup and check it completely. @param {Run} run @param {string} work @param {string} dataDir @param {Required<Options>} o @returns {Promise<string>} its path */
async function setupLoad(run, work, dataDir, { source, free }) {
  const { tag } = run.state, from = `${source.repo}/releases/download/${tag}`;
  const keys = installedKeys(run);
  run.step('check');
  await load(`${source.api}/releases/tags/${tag}`, path.join(work, 'release.json'), JSON_MAX, source);
  if (!released(path.join(work, 'release.json'), tag)) throw new Refused('not-public', `${tag} ist kein veröffentlichtes Release`);
  run.step('download');
  const [manifest, signature, setup] = [SETUP_MANIFEST, `${SETUP_MANIFEST}.sig`, SETUP_FILE].map((n) => path.join(work, n));
  await load(`${from}/${SETUP_MANIFEST}`, manifest, MANIFEST_MAX, source);
  await load(`${from}/${SETUP_MANIFEST}.sig`, signature, SIGNATURE_MAX, source);
  // the signature is checked over exactly the loaded bytes, before anything in the file is read
  const text = fs.readFileSync(manifest);
  if (!signatureFits(text, fs.readFileSync(signature, 'latin1'), keys)) throw new Refused('signature', 'Die Signatur passt nicht zum Schlüssel im Helfer');
  const wanted = setupManifestRead(text.toString('utf8'), tag);
  if (!wanted) throw new Refused('manifest', `${SETUP_MANIFEST} passt nicht zu ${tag}`);
  if (free(run.folder) < SPARE_APP + wanted.size || free(dataDir) < SPARE_DATA) throw new Refused('disk', 'Zu wenig Platz');
  await load(`${from}/${SETUP_FILE}`, setup, wanted.size, source);
  run.step('verify');
  setupCheck(run, fs.readFileSync(setup), wanted);
  return setup;
}

/** Size, checksum and version of the loaded setup. @param {Run} run @param {Buffer} data @param {{ sha256: string, size: number }} wanted @returns {void} */
function setupCheck(run, data, wanted) {
  const fits = data.length === wanted.size && crypto.createHash('sha256').update(data).digest('hex') === wanted.sha256;
  if (!fits) throw new Refused('checksum', 'Größe oder Prüfsumme passt nicht');
  const version = safe(setupVersion(data));
  if (!sameVersion(version, run.state.tag)) throw new Refused('package', `Das Setup trägt die Version ${version || '?'}, nicht ${run.state.tag}`);
  run.state.to = version;
}

/** Text of an answer, no more than the few characters the app sends. @param {Response} r @returns {Promise<string>} */
async function shortText(r) {
  let text = '';
  for await (const part of /** @type {any} */ (r.body)) {
    text += Buffer.from(part).toString('utf8');
    if (text.length > ANSWER_MAX) break;
  }
  return text.trim();
}

/** Ask the app whether it may be stopped. @param {Run} run @param {number} port @returns {Promise<void>} */
async function mayStop(run, port) {
  const nonce = crypto.randomBytes(NONCE_BYTES).toString('hex');
  fs.writeFileSync(run.file('ask-nonce'), nonce);
  let answer = '';
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health/update-ready`,
      { redirect: 'manual', headers: { 'X-Layerholm-Nonce': nonce }, signal: AbortSignal.timeout(ASK_MS) });
    if (r.ok) answer = await shortText(r);
  } catch { /* no answer: refused below */ }
  if (answer === '{"printing":true}') throw new Refused('printing', 'Es läuft ein Druck');
  if (answer !== '{"printing":false}') throw new Refused('no-answer', 'Die App antwortet nicht, sie wird nicht angehalten');
}

/** Run the setup and look at the result. @param {Run} run @param {string} setup @param {string} work @param {number} port @param {Required<Options>} o */
async function install(run, setup, work, port, { runSetup, runsBefore }) {
  run.step('install');
  const { code, blocked } = await runSetup({ root: run.root, setup, log: run.file('setup.log'), temp: work });
  if (blocked) throw new Refused('blocked', 'Windows hat das Setup nicht starten lassen');
  if (code === 0 && sameVersion(installedVersion(run.root), run.state.tag)) return;
  run.log(`Setup beendet mit ${code} (Protokoll: ${run.file('setup.log')})`);
  run.state.rolled_back = await runsBefore({ root: run.root, port, from: run.state.from, code });
  throw new Refused('install', run.state.rolled_back ? 'Die alte Version läuft weiter' : 'Layerholm läuft nicht mit der alten Version');
}

/** Handle the request, if there is one. @param {Run} run @param {Required<Options>} o @returns {Promise<void>} */
async function handle(run, o) {
  const { dataDir, port } = serviceSettings(run.root);
  const request = path.join(dataDir, REQUEST_FILE);
  const tag = requestTake(request, Date.now());
  if (!tag) return;
  run.log(`Auftrag für ${tag}`);
  const from = safe(installedVersion(run.root));
  if (sameVersion(tag, from) && run.lastOk()) { run.log(`${tag} ist schon installiert`); return; }
  Object.assign(run.state, { tag, from });
  if (!isNewer(tag, from)) throw new Refused('not-newer', `${tag} ist nicht neuer als ${from}`);
  const work = fs.mkdtempSync(run.file('work-'));
  try {
    const setup = await setupLoad(run, work, dataDir, o);
    await mayStop(run, port);
    await install(run, setup, work, port, o);
    run.end('ok');
    run.log(`Fertig: ${run.state.to}`);
  } finally {
    // a second click during the run asked for the release that is being installed
    requestDrop(request);
    run.drop(path.basename(work));
    run.drop('ask-nonce');
  }
}

/**
 * One run of the helper.
 * @param {Options} options
 * @returns {Promise<number>} exit code: 0 = done or nothing to do, 1 = refused or failed (status.json says why)
 */
export async function updateRun(options) {
  const run = new Run(options.root);
  fs.mkdirSync(run.folder, { recursive: true });
  try {
    run.trimLog();
    tidy(run);
    await handle(run, { runSetup: setupRun, runsBefore: previousRuns, free: freeSpace, ...options });
    return 0;
  } catch (e) {
    const code = e instanceof Refused ? e.code : 'internal';
    run.log(`ABBRUCH (${code}): ${/** @type {Error} */ (e).message}`);
    run.end('failed', code);
    return 1;
  }
}
