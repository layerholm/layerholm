// The app side of the update helper. Linux: layerholm/helper/update-helper.sh, set up by install.sh with WITH_UPDATE_HELPER=1. Windows:
// tools/windows/update-helper, set up by Layerholm-Setup.exe on request (what differs there: update-helper-windows.js).
// The app never installs anything itself: it writes the release name into the request file in the data folder, and the
// helper with all rights does the rest. What the helper reports is read from its own folder (the app cannot write there); its failure codes get their German
// words here. Routes: GET/POST update/install, POST update/seen (lib/http/routes-table.js); the helper asks
// GET /health/update-ready (lib/http/request-chain.js) before it stops the app.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { environment } from './environment.js';
import { linuxCommand } from './update-prompt.js';
import { windowsBySetup, windowsStateDir, windowsTaskStart } from './update-helper-windows.js';
import { errorText, sameConstantTime } from '../util/util.js';
import { MS_PER_MINUTE, MS_PER_DAY } from '../util/time-units.js';
import { cutText } from '../../shared/cut-text.js';

/** Root-owned folder of the helper on Linux (status.json, helper.json) */
export const HELPER_STATE_DIR = '/var/lib/layerholm-update';
/** Request file in the data folder: one line with the release name */
export const REQUEST_FILE = 'update-request';
/** Key in settings: the last request of this app { tag, from, by, at, logged } */
export const UPDATE_REQUEST = 'update_request';
/** Key in settings: mark of the last setup whose tick „Update-Helfer einrichten“ this app has followed */
export const SETUP_CHOICE = 'update_setup_choice';
/** The path unit did not react: after this time the request counts as failed */
export const REACTION_MS = 3 * MS_PER_MINUTE;
/** A run that reports nothing new for this long was interrupted (power off, restart) */
export const RUN_MS = 50 * MS_PER_MINUTE;
/** A finished run is shown this long */
const SHOW_MS = 7 * MS_PER_DAY;
/** Start of a run may lie this much before the click (clock of the request file) */
const EARLY_MS = MS_PER_MINUTE;
const FILE_MAX = 4096;
const MS_PER_S = 1000;
/** Longest text taken over from the status file */
const TEXT_MAX = 60;
/** Random part of the temporary request file name */
const TMP_BYTES = 4;

/** German words for every failure code of the helper (and the two the app itself sets). @type {Record<string, string>} */
export const HELPER_REASONS = {
  'bad-request': 'Der Helfer konnte den Auftrag nicht lesen.',
  'old-request': 'Der Auftrag war zu alt. Starte das Update noch einmal.',
  'not-newer': 'Die angebotene Version ist nicht neuer als deine.',
  'no-key': 'Im Helfer fehlt der Schlüssel, mit dem er die Echtheit prüft. Er spielt nichts ein.',
  'not-public': 'GitHub kennt diese Version nicht (mehr) als veröffentlicht.',
  download: 'Der Download hat nicht geklappt. Prüfe, ob der Rechner ins Internet kommt.',
  signature: 'Die Signatur passt nicht. Die Datei kommt vielleicht nicht vom Entwickler. Layerholm spielt sie nicht ein.',
  manifest: 'Die Angaben zum Paket passen nicht zu dieser Version. Layerholm spielt es nicht ein.',
  checksum: 'Die geladene Datei ist beschädigt oder wurde verändert. Layerholm spielt sie nicht ein.',
  package: 'Das Paket ist fehlerhaft. Layerholm spielt es nicht ein.',
  disk: 'Auf dem Rechner ist zu wenig Speicherplatz frei.',
  printing: 'Es läuft ein Druck. Starte das Update, wenn er fertig ist.',
  'no-answer': 'Layerholm hat dem Helfer nicht geantwortet, darum hat er nichts angehalten.',
  blocked: 'Windows hat das neue Setup nicht starten lassen, zum Beispiel wegen der „Intelligenten App-Steuerung“ (Smart App Control).',
  install: 'Die Installation ist fehlgeschlagen.',
  internal: 'Im Helfer ist ein Fehler passiert.',
  interrupted: 'Das Update wurde unterbrochen, zum Beispiel durch einen Neustart des Rechners.',
  'no-reaction': 'Der Helfer hat nicht reagiert.',
};

/** Read a small JSON file. @param {string} file @returns {Record<string, any>|null} null = missing or unreadable */
function jsonFile(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > FILE_MAX) return null;
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? value : null;
  } catch { return null; /* no helper, or a half written file */ }
}

/** Text value of the status file, limited. @param {unknown} v @returns {string} */
const text = (v) => cutText(String(v || ''), TEXT_MAX);

/** @typedef {ReturnType<typeof runInfo> & { system?: string }} RunInfo system: linux | windows, for the words of the window */

/**
 * One run as the browser shows it.
 * @param {'waiting'|'running'|'ok'|'failed'} state
 * @param {Record<string, any>} s status of the helper or the request
 * @param {string} [code]
 */
function runInfo(state, s, code = '') {
  const reason = state === 'failed' ? HELPER_REASONS[code] || HELPER_REASONS.internal : '';
  return { state, step: text(s.step), code, reason, tag: text(s.tag), from: text(s.from), to: text(s.to), rolled_back: s.rolled_back === true,
    finished: Number(s.finished) || 0 };
}

/**
 * State of the last run from the status file of the helper and the last request of the app.
 * @param {{ status: Record<string, any>|null, request: Record<string, any>|null, pending: boolean, now: number, booted?: number }} v
 *   pending: the request file is still there
 *   booted: start of the computer, a run from before it is over (0 = not known)
 * @returns {ReturnType<typeof runInfo>|null}
 */
export function runState({ status, request, pending, now, booted = 0 }) {
  if (status && belongs(status, request, pending)) {
    const started = Number(status.started) * MS_PER_S || 0;
    const over = now - started > RUN_MS || started < booted;
    if (status.state === 'running') return over ? runInfo('failed', status, 'interrupted') : runInfo('running', status);
    return runInfo(status.state === 'ok' ? 'ok' : 'failed', status, status.state === 'ok' ? '' : String(status.code));
  }
  if (!request) return null;
  if (now - request.at < REACTION_MS) return runInfo('waiting', { ...request, step: 'check' });
  return pending ? runInfo('failed', { ...request, finished: Math.floor(request.at / MS_PER_S) }, 'no-reaction') : null;
}

/**
 * Does the status of the helper belong to the last click (or to a newer run)? An earlier run must not look like the answer.
 * @param {Record<string, any>} status
 * @param {Record<string, any>|null} request
 * @param {boolean} pending the request file is still there, so the helper has not begun yet
 * @returns {boolean}
 */
function belongs(status, request, pending) {
  if (!request) return true;
  if (status.state === 'running') return Number(status.started) * MS_PER_S >= request.at - EARLY_MS;
  // a rejected request has no release name; finished before the click = an earlier run (the status counts whole seconds)
  return !pending && (status.tag === request.tag || !status.tag) && Number(status.finished) * MS_PER_S >= request.at - MS_PER_S;
}

/**
 * The app side of the helper.
 * @param {{ dataDir: string, appDir?: string, on: () => boolean, printing: () => boolean, platform: () => { kind: string }, backup: () => Promise<unknown>,
 *   logEvent: (level: string, area: string, text: string, user?: string|null) => void, load: () => Record<string, any>|null,
 *   save: (value: Record<string, any>) => void, stateDir?: string, now?: () => number, startTask?: () => Promise<void>,
 *   uptime?: () => number }} deps
 *   appDir = folder the app runs from; on = feature „self_update“; backup saves the database before the update; stateDir, now, startTask and uptime for tests
 */
export function createUpdateHelper({ dataDir, appDir = '', on, printing, platform, backup, logEvent, load, save, stateDir, now = Date.now,
  startTask = windowsTaskStart, uptime = os.uptime }) {
  // LAYERHOLM_UPDATE_STATE_DIR: for tests. It changes what the app shows, never what the helper does.
  const override = stateDir || environment('UPDATE_STATE_DIR');
  /** Which helper fits this installation? The practice folder of a test counts as Linux. @returns {'linux'|'windows'|''} '' = none */
  const system = () => {
    const { kind } = platform();
    if (kind === 'windows' && windowsBySetup(appDir)) return 'windows';
    return kind === 'linux' || override ? 'linux' : '';
  };
  /** File of the helper state. @param {string} name @returns {string} */
  const stateFile = (name) => path.join(override || (system() === 'windows' ? windowsStateDir(appDir) : HELPER_STATE_DIR), name);
  const requestFile = path.join(dataDir, REQUEST_FILE);
  /** Start of the computer in ms. Not on Linux: a container may report the time of its host. @returns {number} 0 = not known */
  const booted = () => (system() === 'windows' ? now() - uptime() * MS_PER_S : 0);
  let starting = false;

  /** Is this an installation where the helper can exist, and is it there? @returns {'ready'|'off'|'no_helper'|'no_key'|'unsupported'} */
  function setup() {
    if (!system()) return 'unsupported';
    const helper = jsonFile(stateFile('helper.json'));
    if (!helper) return 'no_helper';
    if (helper.key !== true) return 'no_key';
    return on() ? 'ready' : 'off';
  }

  /** Mark of the setup in which the helper was chosen (Windows; only administrators can write the file). @returns {string} '' = none */
  function choice() {
    const mark = system() === 'windows' ? String(jsonFile(stateFile('helper.json'))?.chosen || '') : '';
    return /^[0-9a-f]{32}$/.test(mark) ? mark : '';
  }

  /** The last run, or null. Writes the result of a finished run once into the log. @returns {RunInfo|null} */
  function run() {
    const request = load();
    const found = runState({ status: jsonFile(stateFile('status.json')), request, pending: fs.existsSync(requestFile), now: now(), booted: booted() });
    if (found && request && !request.logged && (found.state === 'ok' || found.state === 'failed')) {
      const words = found.state === 'ok' ? `Update auf ${found.tag} eingespielt` : `Update auf ${found.tag} fehlgeschlagen: ${found.reason}`;
      logEvent(found.state === 'ok' ? 'info' : 'warn', 'Update', words, request.by);
      save({ ...request, logged: true });
    }
    if (found?.finished && now() - found.finished * MS_PER_S > SHOW_MS) return null;
    return found && { ...found, system: system() };
  }

  /** Refuse with a sentence for the user. @param {string} message @returns {never} */
  const refuse = (message) => { throw Object.assign(new Error(message), { status: 409 }); };

  /** Why can no update be started now? Throws with the reason. @param {Record<string, any>|null} release @param {unknown} tag */
  function mayStart(release, tag) {
    if (setup() !== 'ready') refuse('Das Einspielen auf Klick ist hier nicht eingerichtet oder ausgeschaltet.');
    if (!release || release.tag !== tag) refuse('Diese Version wird nicht mehr angeboten. Lade die Seite neu.');
    if (!releaseFits(system(), release)) refuse('Diesem Release fehlt die Signatur. Spiel es von Hand ein.');
    if (printing()) refuse(HELPER_REASONS.printing);
    const current = run();
    if (starting || current?.state === 'running' || current?.state === 'waiting') refuse('Ein Update läuft schon.');
  }

  /**
   * „Update starten“: save the database, then write the request.
   * @param {{ release: Record<string, any>|null, tag: unknown, from: string, by: string }} v
   * @returns {Promise<RunInfo>}
   */
  async function start({ release, tag, from, by }) {
    mayStart(release, tag);
    starting = true;
    try {
      try { await backup(); } catch (e) { refuse(`Die Sicherung vor dem Update hat nicht geklappt, darum passiert nichts. ${errorText(e)}`); }
      // fresh name and rename: nothing that may already lie there is opened or followed
      const tmp = `${requestFile}.${crypto.randomBytes(TMP_BYTES).toString('hex')}`;
      fs.writeFileSync(tmp, `${release.tag}\n`, { flag: 'wx', mode: 0o600 });
      try { fs.renameSync(tmp, requestFile); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
      if (system() === 'windows' && !override) await taskStart();
      const request = { tag: release.tag, from, by, at: now(), logged: false };
      save(request);
      logEvent('warn', 'Update', `Update auf ${release.tag} angestoßen (bisher ${from})`, by);
      return { ...runInfo('waiting', { ...request, step: 'check' }), system: system() };
    } finally { starting = false; }
  }

  /** Windows: start the task of the helper (on Linux systemd watches the request file). Without it the request goes away again. @returns {Promise<void>} */
  async function taskStart() {
    try { await startTask(); } catch {
      fs.rmSync(requestFile, { force: true });
      refuse('Windows startet den Update-Helfer nicht. Führe das Setup noch einmal aus und kreuze „Update-Helfer einrichten“ an.');
    }
  }

  /**
   * Answer for the helper that is about to stop the app. null = the caller is not the helper.
   * @param {unknown} nonce header of the request
   * @returns {{ printing: boolean }|null}
   */
  function ready(nonce) {
    let expected = '';
    try { expected = fs.readFileSync(stateFile('ask-nonce'), 'utf8').trim(); } catch { return null; /* no run */ }
    const given = String(nonce || '');
    if (!/^[0-9a-f]{32}$/.test(expected)) return null;
    return sameConstantTime(given, expected) ? { printing: printing() } : null;
  }

  return { setup, choice, run, start, ready, system };
}

/**
 * The tick „Update-Helfer einrichten“ in the Windows setup also switches on „Updates auf Klick einspielen“, once per choice: whoever switches it off
 * later in the app keeps it off, also after the next update.
 * @param {ReturnType<typeof createUpdateHelper>} helper
 * @param {{ taken: () => string, take: (mark: string) => void, switchOn: () => void }} app taken = last followed mark, only read when there is one
 * @returns {boolean} true = switched on now
 */
export function followSetup(helper, { taken, take, switchOn }) {
  const mark = helper.choice();
  if (!mark || mark === taken()) return false;
  switchOn();
  take(mark);
  return true;
}

/** Does the release carry what the helper of this system checks? @param {string} system @param {Record<string, any>|null} release @returns {boolean} */
const releaseFits = (system, release) => !!(system === 'windows' ? release?.setup_signed : release?.signed && release.package);

/**
 * The way „install on a click“ for the window (dependency `helper` of createUpdatePrompt).
 * @param {ReturnType<typeof createUpdateHelper>} helper
 * @param {string|null} repo project page
 * @returns {(info: any, release: Record<string, any>) => any} null = keep the manual way
 */
export function helperWay(helper, repo) {
  return (info, release) => {
    const state = helper.setup();
    // without install.sh (started by hand) there is nothing the helper could update
    if (state === 'unsupported' || info.kind === 'linux-manual') return null;
    const fits = releaseFits(helper.system(), release);
    if (state === 'ready' && fits) return { ...info, mode: 'helper', helper: state };
    // without a helper: the command that sets it up (Windows: the setup does it), only for a release that carries what the helper checks
    const command = state === 'no_helper' && fits && helper.system() === 'linux' ? linuxCommand({ repo: repo || '', release, host: info.host, withHelper: true }) : '';
    return { ...info, helper: state, helper_command: command };
  };
}

/**
 * What „Mehr › Status › Updates“ says about installing on a click.
 * @param {ReturnType<typeof createUpdateHelper>} helper
 * @param {string|null} repo project page
 * @param {Record<string, any>|null} release newer release
 * @param {string|undefined} host lxc | pi | linux
 * @param {boolean} on feature „self_update“
 * @returns {{ state: string, command: string, system: string }|null} null = nothing to say
 */
export function helperHint(helper, repo, release, host, on) {
  const state = helper.setup();
  if (state === 'unsupported' || (!on && state !== 'off')) return null;
  const system = helper.system();
  let command = '';
  if (state === 'no_helper' && repo && system === 'linux') {
    command = releaseFits(system, release) ? linuxCommand({ repo, release, host, withHelper: true }) : latestCommand(repo, host);
  }
  return { state, command, system };
}

/** Set up the helper with the newest release. @param {string} repo @param {string|undefined} host @returns {string} */
function latestCommand(repo, host) {
  return `mkdir -p ~/layerholm-neu && cd ~/layerholm-neu && wget -O layerholm.tar.gz ${repo}/releases/latest/download/layerholm.tar.gz && `
    + `tar -xzf layerholm.tar.gz && ${host === 'lxc' ? '' : 'sudo '}WITH_UPDATE_HELPER=1 bash layerholm/install.sh`;
}
