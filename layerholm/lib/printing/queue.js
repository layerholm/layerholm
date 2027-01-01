// Core: queue: keep files, download links, sending to the printer, matching with the jobs (see lib/core/core.js).
import { copyWhole } from '../core/write-failure.js';
import { REJECTED_SUFFIX } from '../util/user-file-names.js';
import { windowsFileName } from '../util/file-name.js';
import fs from 'node:fs';
import { errorText, sameConstantTime, quietReport } from '../util/util.js';
import path from 'node:path';
import { parse3mf } from '../util/zip3mf.js';
import { withoutEmpty } from '../printers/empty-record.js';
import { bambuSend } from '../printers/bambu-send.js';
import { trayRest } from './ams-plan.js';
import { parseGcode, isBgcode, bgcodeToText, gcodeEnds } from './gcode-meta.js';
import crypto from 'node:crypto';
import { sendToPrinter, SEND_IFACES } from '../printers/print-send.js';
import { sendTypesText } from '../printers/printer-types.js';
import { assertNotLocked, lockedPrinters } from '../printers/printer-lock.js';
import { dueHints } from './print-hints.js';
import { MS_PER_MINUTE, MS_PER_HOUR, MS_PER_DAY } from '../util/time-units.js';
import { settingSet } from '../core/setting-save.js';
import { requestInFile, sendFileStream } from '../http/routes-helper.js';
import { readScope } from '../util/read-scope.js';
import { cutText } from '../../shared/cut-text.js';
import { pinOf } from './queue-pin.js';
import { SAMPLE_REFUSAL } from '../printers/sample-printer.js';

/** largest file that can be uploaded to the queue (bytes) */
const QUEUE_MAX_BYTES = 800 * 1024 * 1024;

/**
 * What the queue files part adds to the core (for the sections see the core in lib/core/core.js).
 * @typedef {object} CoreQueueFiles
 * @property {string} QUEUE_DIR
 * @property {RegExp} QUEUE_EXT
 * @property {(stored: any) => string} queueShown
 * @property {(src: string, origName: string, { qty, projectId, move, plate }?: { qty?: number | string; projectId?: number | null; move?: boolean;
 *   plate?: number | string | null; }) => { ids: number[]; file: string; plates: number; }} queueAddFile
 * @property {(req: AppRequest, url: URL) => Promise<{ ids: number[]; file: string; plates: number;
 *   }>} queueUpload Upload a sliced file to the queue (at most 800 MB).
 * @property {(id: number) => { path: string; file: string; expires: string; }} queueLink Short-lived download link (30 minutes) for the slicer.
 * @property {(req: AppRequest, res: AppResponse, url: URL) => boolean} queueDownload Download via a signed link /dl/... (no login,
 *   the slicer sends no cookie).
 */
/**
 * What the queue sending part adds to the core (for the sections see the core in lib/core/core.js).
 * @typedef {object} CoreQueueSend
 * @property {(id: number, body: JsonBody) => Promise<object>} queueSend Send a queue entry straight to the printer (only one transfer per printer at a time).
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').AppRequest} AppRequest */
/** @typedef {import('../core/types.js').AppResponse} AppResponse */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/core.js').FilePlate} FilePlate */

/**
 * Read a sliced file (3MF, G-code, binary G-code).
 * @param {string} full full path
 * @param {string} name file name (the extension determines the format)
 * @returns {{ plates: FilePlate[] }}
 */
export function parseAny(full, name) {
  const buf = fs.readFileSync(full);
  if (/\.bgcode$/i.test(name) || isBgcode(buf)) return parseGcode(bgcodeToText(buf), name);
  if (/\.gcode$/i.test(name)) return parseGcode(gcodeEnds(buf).toString('utf8'), name);
  return parse3mf(buf, name);
}

/** mode for files the group may write (queue inbox) and for the locked inbox */
const MODE_OPEN = 0o777, MODE_PRIVATE = 0o770;

/**
 * Mode of the queue inbox folder: open as before (Samba and HA share write into it), with PRINTFILES_PRIVATE=1 only for the app and the group;
 * the entrypoint sets the same for the other print folders, the app must not reopen it at startup (a11c-3).
 * @param {Record<string, string|undefined>} env
 * @returns {number}
 */
export function inboxFolderMode(env) {
  return env.PRINTFILES_PRIVATE === '1' ? MODE_PRIVATE : MODE_OPEN;
}

/**
 * Create the queue inbox folder and set its mode (see the inbox mode helper).
 * @param {string} folder
 * @param {Record<string, string|undefined>} env
 * @returns {void}
 */
function inboxCreate(folder, env) {
  const mode = inboxFolderMode(env);
  fs.mkdirSync(folder, { recursive: true, mode: mode });
  fs.chmodSync(folder, mode);
}

/**
 * Free file name in the queue folder. The folder comes back if it was removed while the server runs; two files of the same name
 * within one millisecond do not overwrite each other.
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
function storedName(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  const time = Date.now().toString(36);
  let stored = `${time}-${name}`;
  for (let i = 1; fs.existsSync(path.join(dir, stored)); i++) stored = `${time}-${i}-${name}`;
  return stored;
}
/**
 * Temporary file of one upload (a time stamp would be shared by uploads of the same millisecond).
 * @param {string} dir
 * @returns {string}
 */
function uploadTmp(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `.upload-${crypto.randomUUID()}`);
}

/**
 * Why the suggested printer is the best one, in one line.
 * @param {Record<string, any>} b suitability of the chosen printer (printerFitFor)
 * @returns {string}
 */
export function whyBestPrinter(b) {
  if (b.fits) return b.busy ? `Filament und Düse passen, Drucker ${b.paused ? 'ist aber pausiert' : 'druckt aber noch'}` : 'Filament und Düse passen, Drucker ist frei';
  if (b.nozzle && !b.nozzle.ok) return `Düse passt nicht (Datei ${String(b.nozzle.need).replace('.', ',')} mm)`;
  return `am wenigsten zu wechseln (${b.missing.length} Filament${b.missing.length === 1 ? '' : 'e'})`;
}
/**
 * Queue: keep sliced files (upload, inbox folder, cleanup), signed download links for the
 * slicer and sending to the printer.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createQueueFiles(core) {
  const { DATA_DIR, db, HttpError, getRow, SHARE_DIR, storage, getSettings } = core;
  // part that is created later: looked up at call time
  const { notify } = core.late;

  // ---------- Queue: keep sliced files (complete) so they can be printed without slicing again ----------
  // Upload, schedule from the share, or drop into the network drive folder "queue". The file stays
  // unchanged (not slimmed down) in '<DATA_DIR>/warteschlange'. "Open in slicer" fetches it via a short-lived link.
  const QUEUE_DIR = path.join(DATA_DIR, 'queue');
  const QUEUE_INBOX = path.join(SHARE_DIR, 'Warteschlange');
  const QUEUE_EXT = /\.(3mf|gcode|bgcode)$/i;
  try { fs.mkdirSync(QUEUE_DIR, { recursive: true }); inboxCreate(QUEUE_INBOX, process.env); } catch { /* later */ }
  {
    const cols = db.prepare('PRAGMA table_info(planned_prints)').all().map((c) => c.name);
    if (!cols.includes('file')) db.exec('ALTER TABLE planned_prints ADD COLUMN file TEXT');
    if (!cols.includes('fetched_at')) db.exec('ALTER TABLE planned_prints ADD COLUMN fetched_at TEXT'); // last fetched by the slicer
  }
  /** Check the file name for the queue (sliced files only), otherwise error 400. @param {any} n @returns {string} */
  const queueName = (n) => {
    const b = path.basename(String(n || '').replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
    if (!b || b.startsWith('.') || !QUEUE_EXT.test(b) || b.length > 200) throw new HttpError(400, 'Nur geslicte Dateien: .gcode.3mf, .3mf, .gcode oder .bgcode');
    return windowsFileName(b);
  };
  /**
   * File name for display (without the prefix added on save).
   * @param {any} stored stored file name
   * @returns {string}
   */
  const queueShown = (stored) => String(stored || '').replace(/^[0-9a-z]+-/, ''); // without the short prefix ("mwrs4hjh-")
  // File into the queue: one entry per build plate (same file)
  /**
   * Returns new entries, stored file name, number of plates.
   * @param {string} src path of the file
   * @param {string} origName original file name
   * @param {{ qty?: number|string, projectId?: number|null, move?: boolean, plate?: number|string|null }} [opts] move = move the file instead of copying; plate = only this plate
   * @returns {{ ids: number[], file: string, plates: number }} new entries, stored file name, number of plates
   */
  function queueAddFile(src, origName, { qty = 1, projectId = null, move = false, plate = null } = {}) {
    const name = queueName(origName);
    let pf;
    try { pf = parseAny(src, name); } catch (e) { throw new HttpError(422, `Datei nicht lesbar: ${e.message}`); }
    let plates = (pf.plates || []).filter((p) => (p.duration_s || 0) > 0 || (p.weight_g || 0) > 0 || (p.filaments || []).length);
    if (plate) plates = plates.filter((p) => p.index === Number(plate));
    if (!plates.length) plates = (pf.plates || []).slice(0, 1);
    if (!plates.length) throw new HttpError(422, 'Keine Druckplatte in der Datei. Ist sie geslict?');
    const stem = name.replace(/(\.gcode)?\.(3mf|gcode|bgcode)$/i, '');
    const stored = storedName(QUEUE_DIR, name);
    const dst = path.join(QUEUE_DIR, stored);
    if (!storage.canWrite(fs.statSync(src).size)) throw new HttpError(507, 'Speicher fast voll. Datei nicht in die Warteschlange gelegt');
    if (move) { try { fs.renameSync(src, dst); } catch { /* other drive: copy and delete */ copyWhole(src,
      dst); fs.unlinkSync(src); } } else copyWhole(src, dst);
    const ids = [];
    for (const p of plates) {
      const fil = (p.filaments || []).map((f) => ({ vendor: f.vendor, type: f.type, color: f.color, profile: f.profile, used_g: f.used_g, volume_type: f.volume_type,
        nozzle_diameter: f.nozzle_diameter }));
      ids.push(Number(db.prepare('INSERT INTO planned_prints (project_id, name, plate, duration_s, filaments, qty, created_at, file) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(projectId, `${stem}${plates.length > 1 || (pf.plates || []).length > 1 ? ` · Platte ${p.index}` : ''}`, p.index, p.duration_s || null, JSON.stringify(fil),
          Math.max(1, Math.min(99, Math.round(Number(qty) || 1))), new Date().toISOString(), stored).lastInsertRowid));
    }
    return { ids, file: name, plates: plates.length };
  }
  /**
   * Upload a sliced file to the queue (at most 800 MB).
   * @param {AppRequest} req body = file content
   * @param {URL} url ?name=, qty, project_id
   * @returns {Promise<{ ids: number[], file: string, plates: number }>}
   */
  async function queueUpload(req, url) {
    const name = queueName(url.searchParams.get('name') || '');
    const len = Number(req.headers['content-length']) || 0;
    if (!storage.canWrite(len)) throw new HttpError(507, 'Speicher fast voll. Datei nicht gespeichert. Einstellungen › Speicherplatz ansehen.');
    const tmp = uploadTmp(QUEUE_DIR);
    await requestInFile(req, tmp, QUEUE_MAX_BYTES, HttpError, storage.canWrite);
    try { return queueAddFile(tmp, name, { qty: url.searchParams.get('qty'), projectId: Number(url.searchParams.get('project_id')) || null, move: true }); }
    finally { fs.rmSync(tmp, { force: true }); }
  }
  // Only take over a file in the network drive folder once it has been unchanged for this long (otherwise it may still be copying)
  const QUEUE_INBOX_SETTLE_MS = 20000;
  const QUEUE_INBOX_INTERVAL_MS = 30000;
  // Keep files no open entry needs any more for this long (entry ticked off by mistake)
  const QUEUE_FILE_KEEP_MS = 3 * MS_PER_DAY;
  const QUEUE_CLEANUP_INTERVAL_MS = 6 * MS_PER_HOUR;
  /**
   * Take over one file from the network drive folder; if that fails, it is renamed to "....fehler" and reported.
   * @param {string} f file name in the queue folder
   * @returns {void}
   */
  function queueInboxFile(f) {
    const full = path.join(QUEUE_INBOX, f);
    try {
      const st = fs.statSync(full);
      if (!st.isFile() || Math.abs(Date.now() - st.mtimeMs) < QUEUE_INBOX_SETTLE_MS) return;
      const r = queueAddFile(full, f, { move: true });
      console.log(`Warteschlange: ${f} aus dem Netzlaufwerk übernommen (${r.plates} Platte(n))`);
      // The notification is only a hint: if it fails, the file is still in the queue
      quietReport(notify, 'print', `queuein:${f}:${st.mtimeMs}`, { title: '📋 In der Warteschlange', hash: '#queue', text: `${f} liegt jetzt in der Warteschlange.` });
    } catch (e) {
      console.error('Warteschlange (Ordner):', f, errorText(e));
      try { fs.renameSync(full, `${full}${REJECTED_SUFFIX}`); } catch { /* already gone or locked, try again on the next pass */ }
      // The notification is only a hint; the error is already in the log
      quietReport(notify, 'print', `queuebad:${f}`, { title: '📋 Datei nicht übernommen', hash: '#queue',
        text: `${f}: ${e.message}\nIm Ordner „Warteschlange“ heißt sie jetzt „${f}${REJECTED_SUFFIX}“. Ungeslicte Projekte erst im Slicer slicen und als „Geslicte Druckplatte ` +
          `exportieren“ (.gcode.3mf) speichern.` });
    }
  }
  /** Network drive folder "queue": take over dropped files as soon as they are fully copied. @returns {void} */
  function queueInboxTick() {
    let list = [];
    try { list = fs.readdirSync(QUEUE_INBOX); } catch { return; } // folder not there (yet), nothing to take over
    for (const f of list) {
      if (f.startsWith('.') || !QUEUE_EXT.test(f)) continue;
      queueInboxFile(f);
    }
  }
  setInterval(queueInboxTick, QUEUE_INBOX_INTERVAL_MS).unref();
  /**
   * Delete a queue file if no entry needs it any more and it is old.
   * @param {string} full queue file
   * @returns {void}
   */
  function removeQueueFileIfOld(full) {
    try { if (Date.now() - fs.statSync(full).mtimeMs > QUEUE_FILE_KEEP_MS) fs.unlinkSync(full); } catch { /* just deleted or locked, next time */ }
  }
  /** Cleanup: delete files no open entry needs any more after 3 days. @returns {void} */
  function queueCleanup() {
    const used = new Set(db.prepare('SELECT file FROM planned_prints WHERE done = 0 AND file IS NOT NULL').all().map((r) => r.file));
    let list = [];
    try { list = fs.readdirSync(QUEUE_DIR); } catch { return; } // folder missing, nothing to clean up
    for (const f of list) {
      if (!used.has(f)) removeQueueFileIfOld(path.join(QUEUE_DIR, f));
    }
  }
  setInterval(queueCleanup, QUEUE_CLEANUP_INTERVAL_MS).unref();
  // Short-lived link for the slicer (it sends no login cookie): /dl/<id>/<expiry>/<signature>/<file name>
  /** @type {string} key for signing the download links (created once, stored in the settings) */
  const dlSecret = (() => {
    let s = getSettings().dl_secret;
    if (typeof s !== 'string' || s.length < 32) { s = crypto.randomBytes(32)
      .toString('hex'); settingSet(db, 'dl_secret', s); }
    return s;
  })();
  /**
   * Signature of the download link (HMAC over entry and expiry time).
   * @param {number} id queue entry
   * @param {number} exp expiry (Unix seconds)
   * @returns {string}
   */
  const dlSig = (id, exp) => crypto.createHmac('sha256', dlSecret).update(`planned:${id}:${exp}`).digest('base64url').slice(0, 32);
  /**
   * Short-lived download link (30 minutes) for the slicer.
   * @param {number} id queue entry
   * @returns {{ path: string, file: string, expires: string }}
   */
  function queueLink(id) {
    const it = getRow('planned_prints', id);
    if (!it || !it.file) throw new HttpError(404, 'Zu diesem Eintrag gibt es keine Datei');
    if (!fs.existsSync(path.join(QUEUE_DIR, it.file))) throw new HttpError(404, 'Datei nicht mehr da');
    const exp = Math.floor(Date.now() / 1000) + 30 * 60; // 30 minutes
    return { path: `/dl/${id}/${exp}/${dlSig(id, exp)}/${encodeURIComponent(queueShown(it.file))}`, file: queueShown(it.file), expires: new Date(exp * 1000).toISOString() };
  }
  /**
   * Download via a signed link /dl/... (no login, the slicer sends no cookie).
   * @param {AppRequest} req
   * @param {AppResponse} res
   * @param {URL} url
   * @returns {boolean} true = answered
   */
  function queueDownload(req, res, url) {
    const mm = /^\/dl\/(\d+)\/(\d+)\/([\w-]+)\/[^/]+$/.exec(url.pathname);
    /**
     * Send the error response as plain text.
     * @param {number} s HTTP-Status
     * @param {string} t Text
     * @returns {true}
     */
    const fail = (s, t) => { res.writeHead(s, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(t); return true; };
    if (!mm) return fail(404, 'Unbekannter Link');
    const [, id, exp, sig] = mm;
    if (Number(exp) * 1000 < Date.now()) return fail(410, 'Link abgelaufen. In Layerholm noch einmal „Im Slicer öffnen“ tippen');
    const want = dlSig(Number(id), Number(exp));
    if (!sameConstantTime(sig, want)) return fail(403, 'Link ungültig');
    const it = getRow('planned_prints', Number(id));
    const full = it && it.file ? path.join(QUEUE_DIR, it.file) : null;
    if (!full || !fs.existsSync(full)) return fail(404, 'Datei nicht mehr da');
    console.log(`Warteschlange: ${queueShown(it.file)} abgeholt (${cutText(String(req.headers['user-agent'] || '?'), 60)})`);
    try { db.prepare('UPDATE planned_prints SET fetched_at = ? WHERE id = ?').run(new Date().toISOString(), it.id); } catch { /* never mind */ }
    sendFileStream(res, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(full).size,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(queueShown(it.file))}`, 'Cache-Control': 'no-store' }, full);
    return true;
  }

  Object.assign(core, /** @satisfies {CoreQueueFiles} */ ({ QUEUE_DIR, QUEUE_EXT, queueShown, queueAddFile, queueUpload, queueLink, queueDownload }));
}

/**
 * Queue send: send one entry straight to the printer (Bambu via FTPS, Klipper, OctoPrint, PrusaLink).
 * Reads QUEUE_DIR and queueShown from the queue files part.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createQueueSend(core) {
  const { HttpError, getRow, logEvent, QUEUE_DIR, queueShown } = core;
  // parts that are created later: looked up at call time (the call without arguments returns the values)
  const { printerConfig, connOf, bambuLive, featOn, ACTIVE: getActive, nextPrintClaim, bedGuard } = core.late;

  // Send straight to the printer (Klipper, OctoPrint, PrusaLink), only if the printer is connected and idle.
  // Only one transfer per printer at a time: two uploads/start commands to the same printer would interfere
  // (and both would see "idle" because the first print is not running yet).
  const sending = new Set();
  /**
   * Send a queue entry straight to the printer (only one transfer per printer at a time).
   * @param {number} id queue entry
   * @param {JsonBody} body printer_id, start, confirmations
   * @returns {Promise<object>} result of bambuSend or sendToPrinter
   */
  async function queueSend(id, body) {
    const pid = Number(body.printer_id);
    if (sending.has(pid)) throw new HttpError(409, 'An diesen Drucker läuft gerade eine Übertragung. Warte, bis sie fertig ist');
    sending.add(pid);
    try { return await queueSendLocked(id, body, pid); } finally { sending.delete(pid); }
  }
  /**
   * May this file go to this printer? File present, printer active, sending enabled for the interface.
   * @param {number} id queue entry
   * @param {number} pid printer
   * @returns {{it: object, full: string, cfg: object, bambuSendOn: boolean}}
   * @throws {HttpError} 404/400/403 if something is missing or switched off
   */
  function queueSendTarget(id, pid) {
    const it = getRow('planned_prints', id);
    if (!it || !it.file) throw new HttpError(404, 'Zu diesem Eintrag gibt es keine Datei');
    const full = path.join(QUEUE_DIR, it.file);
    if (!fs.existsSync(full)) throw new HttpError(404, 'Datei nicht mehr da');
    const p = getRow('printers', pid);
    if (!p || !p.active) throw new HttpError(400, 'Drucker nicht gefunden');
    if (featOn('printer_lock')) assertNotLocked(core.db, pid, p.name);
    const cfg = printerConfig(pid);
    const bambuSendOn = cfg.iface === 'bambu' && featOn('bambu_send') && featOn('live_control');
    const direct = Object.hasOwn(SEND_IFACES, cfg.iface);
    if (cfg.sample) throw new HttpError(400, SAMPLE_REFUSAL);
    if (!direct && !bambuSendOn) throw new HttpError(400, cfg.iface === 'bambu' ?
      'An Bambu senden ist aus. Unter Einstellungen › Funktionen „Live-Steuerung“ und „Datei an Bambu senden“ einschalten (auf eigene Gefahr) oder „Im Slicer ' +
        'öffnen“ nehmen' : `Direkt senden geht nur bei ${sendTypesText()}`);
    if (direct && !featOn('direct_send')) throw new HttpError(403, 'Direkt an den Drucker senden ist unter Einstellungen › Funktionen ausgeschaltet');
    return { it, full, cfg, bambuSendOn };
  }
  /**
   * Printer connected and idle, confirmations for starting present?
   * @param {object} cfg printer connection
   * @param {object} body start, bed_clear, own_risk, bed (mark of the printer when the bed was confirmed)
   * @returns {{live: object, start: boolean}}
   * @throws {HttpError} 409 (not connected / printing) or 400 (confirmation missing)
   */
  function queueSendReady(cfg, body) {
    const live = bambuLive(cfg.id);
    if (!live || live.status !== 'connected') throw new HttpError(409, `${cfg.name} ist nicht verbunden. Layerholm prüft vor dem Senden, ob er frei ist`);
    if (live.print?.state === 'PAUSE') throw new HttpError(409, `${cfg.name} ist pausiert. Senden erst, wenn er frei ist`);
    if (live.print && getActive().has(live.print.state)) throw new HttpError(409, `${cfg.name} druckt gerade (${live.print.percent ?? '?'} %). Senden erst, wenn er frei ist`);
    const start = body.start !== false;
    if (start && body.bed_clear !== true) throw new HttpError(400, 'Bestätigen, dass das Druckbett frei ist');
    if (start && body.own_risk !== true) throw new HttpError(400, 'Bestätigen: Starten auf eigene Gefahr');
    if (start) bedGuard(cfg.id, body.bed);
    return { live, start };
  }
  /**
   * Filaments of the plate being sent (for the AMS mapping when sending to Bambu).
   * @param {string} full file
   * @param {object} it queue entry (file, plate)
   * @returns {object[]} empty if the file is not readable
   */
  function queuePlateFilaments(full, it) {
    try {
      const pf = parseAny(full, queueShown(it.file));
      const plate = (pf.plates || []).find((x) => x.index === Number(it.plate)) || (pf.plates || [])[0];
      return plate ? plate.filaments || [] : [];
    } catch { return []; } // unreadable: send without mapping, the printer uses its default slots
  }
  /**
   * Bambu Lab: upload the file via FTPS and start it if requested.
   * @param {{it: object, full: string, cfg: object}} target target from queueSendTarget
   * @param {{live: object, start: boolean}} ready from queueSendReady
   * @param {object} body timelapse, levelling
   * @returns {Promise<object>} result of bambuSend
   */
  async function queueSendBambu({ it, full, cfg }, { live, start }, body) {
    const pid = cfg.id;
    const filaments = queuePlateFilaments(full, it);
    /** The printer as it is after the upload, which can take a minute: the confirmation of the bed must still hold. */
    const recheck = () => { if (start) bedGuard(pid, body.bed); return bambuLive(pid); };
    try {
      const r = await bambuSend({ cfg, conn: /** @type {{ commandAnswered: (payload: object) => Promise<void> }} */ (connOf(pid)), live, recheck,
        full, name: queueShown(it.file), plate: it.plate || 1, filaments, restOf: trayRest(core, pid, live),
        start, timelapse: !!body.timelapse, levelling: body.levelling !== false });
      logEvent('warn', 'Bambu senden', `${r.file} an ${cfg.name}${r.started ? ' gestartet' : ' hochgeladen'}`);
      return r;
    } catch (e) { throw Object.assign(new HttpError(e.status || 502, e.message), { reason: e.reason }); }
  }
  /**
   * Klipper, OctoPrint, PrusaLink: upload the file and start it if requested.
   * @param {{it: object, full: string, cfg: object}} target target from queueSendTarget
   * @param {boolean} start start afterwards
   * @returns {Promise<object>} result of sendToPrinter
   */
  async function queueSendNetwork({ it, full, cfg }, start) {
    try {
      const r = await sendToPrinter(cfg, full, queueShown(it.file), { start });
      console.log(`Warteschlange: ${r.file} an ${cfg.name} geschickt${start ? ' und gestartet' : ''}`);
      logEvent(start ? 'warn' : 'info', 'Direkt senden', `${r.file} an ${cfg.name}${start ? ' gestartet' : ' hochgeladen'}`);
      return r;
    } catch (e) { throw new HttpError(502, e.message); }
  }
  /**
   * Send an entry to a printer (only one at a time per printer).
   * @param {number} id queue entry
   * @param {object} body input (printer_id, start, confirmations)
   * @param {number} pid printer (its send lock is already set)
   * @returns {Promise<object>}
   */
  async function queueSendLocked(id, body, pid) {
    const target = queueSendTarget(id, pid);
    const ready = queueSendReady(target.cfg, body);
    // a start is claimed before the transfer: a proposal that no longer holds is refused, and no second device starts the same printer
    const undo = ready.start ? nextPrintClaim(pid, id, body.suggested_job) : null;
    try {
      const r = await (target.bambuSendOn ? queueSendBambu(target, ready, body) : queueSendNetwork(target, ready.start));
      if (!r.started) undo?.();
      return r;
    } catch (e) { undo?.(); throw e; }
  }

  Object.assign(core, /** @satisfies {CoreQueueSend} */ ({ queueSend }));
}

/**
 * Matching a running print to the queue entries and ticking off after the print.
 * Returns: matchJob, queueDone.
 * @param {{ designKey: Core['designKey'], queueShown: Core['queueShown'], getRow: Core['getRow'], getAssist: Core['late']['assist'], db: Core['db'],
 *   QUEUE_DIR: Core['QUEUE_DIR'], ARCHIVE_DIR: Core['ARCHIVE_DIR'], QUEUE_EXT: Core['QUEUE_EXT'],
 *   slicedCache: Core['slicedCache'] }} deps what is needed from the main part
 */
function createJobMatching(deps) {
  const { designKey, queueShown, getRow, getAssist, db, QUEUE_DIR, ARCHIVE_DIR, QUEUE_EXT, slicedCache } = deps;
  // Print finished: does a planned print fit this printer? -> hint
  // Planned print <-> job on the printer: same file/job name (without the plate suffix, extension, "(2)")
  /** Comparison name of a planned print (without the plate suffix). @param {any} n @returns {string} */
  const plannedKey = (n) => designKey(String(n || '').replace(/(?<!\s)\s*·\s*Platte\s*\d+\s*$/i, ''));
  /**
   * Does the job belong to this entry (same cleaned name)?
   * @param {DbRow} it queue entry
   * @param {DbRow|null} job job on the printer
   * @returns {boolean}
   */
  const jobMatches = (it, job) => {
    const keys = [plannedKey(it.name), it.file ? designKey(queueShown(it.file)) : ''].filter(Boolean);
    return keys.length > 0 && [job && job.name, job && job.file_name].some((n) => n && keys.includes(designKey(n)));
  };
  // Which open entry belongs to this job? 1. same name (cleaned), with several plates the matching plate;
  // 2. otherwise the entry whose file was last fetched by the slicer, at most 3 hours before the print start
  //    (renamed in Bambu Studio or saved as a project)
  //    Duration must roughly match (estimated or actual print time against the slicer time) if it is known
  /**
   * Returns the matching entry.
   * @param {DbRow|null} job job (name, file_name, plate, started_at)
   * @param {DbRow[]} items queue entries
   * @param {number|null} [totalS] print time (estimated or actual) in seconds
   * @returns {DbRow|null} matching entry
   */
  function matchJob(job, items, totalS = null) {
    if (!job) return null;
    const open = items.filter((i) => !i.done);
    const byName = open.filter((i) => jobMatches(i, job));
    if (byName.length) return byName.find((i) => job.plate && i.plate === job.plate) || byName[0];
    const start = Date.parse(job.started_at || '') || Date.now();
    const fetched = open.filter((i) => i.fetched_at && start - Date.parse(i.fetched_at) >= -5 * MS_PER_MINUTE && start - Date.parse(i.fetched_at) <= 3 * MS_PER_HOUR)
      .filter((i) => !job.plate || !i.plate || i.plate === job.plate)
      .filter((i) => !totalS || !i.duration_s || (totalS / i.duration_s > 0.6 && totalS / i.duration_s < 1.8))
      .sort((a, b) => String(b.fetched_at).localeCompare(String(a.fetched_at)));
    return fetched[0] || null;
  }
  // Print finished successfully: count down or tick off the matching queue entry
  /**
   * Tick off a printed job in the queue (count down the quantity).
   * @param {number} jobId
   * @returns {{ name: string, left: number }|null} null = no matching entry
   */
  function queueDone(jobId) {
    const job = getRow('printer_jobs', jobId);
    if (!job || job.state !== 'FINISH') return null;
    const took = job.started_at && job.ended_at ? (Date.parse(job.ended_at) - Date.parse(job.started_at)) / 1000 : null;
    const it = matchJob(job, getAssist().plannedList().items, took > 0 ? took : null);
    if (!it) return null;
    try { db.prepare('UPDATE planned_prints SET fetched_at = NULL WHERE id = ?').run(it.id); } catch { /* ignore */ } // match the next copy again
    // complete sliced file into the print archive (replaces the slimmed copy from the printer) -> can be scheduled again later
    if (it.file && fs.existsSync(path.join(QUEUE_DIR, it.file))) {
      try {
        fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
        const nm = job.file_name && QUEUE_EXT.test(job.file_name) ? path.basename(job.file_name) : queueShown(it.file);
        copyWhole(path.join(QUEUE_DIR, it.file), path.join(ARCHIVE_DIR, nm));
        slicedCache.delete(path.join(ARCHIVE_DIR, nm));
      } catch (e) { console.error('Archiv (Warteschlange):', errorText(e)); }
    }
    if (it.qty > 1) db.prepare('UPDATE planned_prints SET qty = qty - 1, ticked_qty = ticked_qty + 1 WHERE id = ?').run(it.id);
    else db.prepare('UPDATE planned_prints SET done = 1 WHERE id = ?').run(it.id);
    noteTick(job.id, it.id);
    return { name: it.name, left: it.qty - 1 };
  }
  /** Which entry this job ticked off: missing parts go back to it (lib/printing/reprint.js). @param {number} jobId @param {number} entryId */
  function noteTick(jobId, entryId) {
    db.prepare(`INSERT OR REPLACE INTO queue_ticks (job_id, planned_id, planned_created, at)
      SELECT ?, id, created_at, ? FROM planned_prints WHERE id = ?`).run(jobId, new Date().toISOString(), entryId);
  }

  return { matchJob, queueDone };
}

/**
 * What the job matching part adds to the core (for the sections see the core in lib/core/core.js).
 * @typedef {object} CoreOrderMatching
 * @property {(items: object[], printers: object[], lives: Map<number, object>) => object[]} queueRows Queue rows with suitability per printer and recommendation (best).
 * @property {(it: Record<string, any>, pid: number, l: Record<string, any> | null,
 *   reads?: import('../util/read-scope.js').ReadScope) => { ok: boolean; need: number | null; have: number[];
 *   }} nozzleCheck Does the printer's nozzle fit the file? (function "printer_pick"; unknown = ok)
 * @property {(job: DbRow | null, items: DbRow[], totalS?: number | null) => DbRow | null} matchJob
 * @property {(jobId: number) => void} queueHintAfter After the print: tick off the entry and report whether another planned print fits the printer.
 * @property {(jobId: number) => void} queueHintDuring During the print: report the hints of the entry whose progress is reached (function print_hints).
 */
/**
 * Match queue and printers: suitable printer and nozzle, job on the printer <-> planned print,
 * report done.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createOrderSync(core) {
  const { db, getRow, ARCHIVE_DIR, slicedCache, designKey, QUEUE_DIR, QUEUE_EXT, queueShown, queueFit, runningEntries, printerFitFor } = core;
  // parts that are created later: looked up at call time (the call without arguments returns the modules)
  const { prTag, notify, featOn, repair: getRepair, assist: getAssist, nextPrintAfter } = core.late;

  /**
   * Print request of an entry (function "wishes"): number and link for "open link" and "link print file" in the queue.
   * @param {Record<string, any>} it entry
   * @param {import('../util/read-scope.js').ReadScope} reads scope of this list
   * @returns {{ id: number, title: string, link: string|null, withdrawn: boolean }|null}
   */
  function wishFrom(it, reads) {
    if (!it.wish_id || !featOn('wishes')) return null;
    const wishes = reads.once('wishes', () => new Map(reads.prepare('SELECT * FROM wishes').all().map((x) => [x.id, x])));
    const w = wishes.get(it.wish_id);
    if (!w) return null;
    const link = w.link && /^https?:\/\//i.test(w.link) ? w.link : null;
    return { id: w.id, title: w.title, link, withdrawn: w.status === 'withdrawn' && w.guest_hint === 'withdrawn' };
  }
  /**
   * Queue rows with suitability per printer and recommendation (best).
   * @param {Record<string, any>[]} items open entries (assist.plannedList)
   * @param {object[]} printers connected printers
   * @param {Map<number, object>} lives printer ID -> live state
   * @returns {object[]}
   */
  function queueRows(items, printers, lives) {
    const reads = readScope(db);
    const defectSet = featOn('repairs') ? getRepair().defectPrinters() : new Set();
    const lockMap = featOn('printer_lock') ? lockedPrinters(db) : new Map();
    const qc = { items, lives, runningId: runningEntries(items, printers, lives), defectSet, lockMap, reads };
    return items.map((it) => ({
      id: it.id, name: it.name, qty: it.qty, duration_s: it.duration_s, project_id: it.project_id, priority: it.priority || 0,
      file: it.file ? queueShown(it.file) : null,
      filaments: it.filaments.map((f) => ({ type: f.type, color: f.color, used_g: f.used_g })), hints: it.hints || [],
      printers: printers.map((p) => printerFitFor(it, p, qc)), wish: wishFrom(it, reads), pinned: pinOf(core, it), piece_texts: it.piece_texts,
    })).map((q) => ({ ...q, best: bestPrinter(q) }));
  }
  // Nozzle diameter: from the file (slicer setting) against the printer, either reported live (Bambu) or the installed hotends
  // from Layerholm (accessories > hotends, assigned to the printer). Unknown -> no check (ok).
  /**
   * Does the printer's nozzle fit the file? (function "printer_pick"; unknown = ok)
   * @param {Record<string, any>} it queue entry
   * @param {number} pid printer
   * @param {Record<string, any>|null} l live state
   * @param {import('../util/read-scope.js').ReadScope} [reads] scope of the caller
   * @returns {{ ok: boolean, need: number|null, have: number[] }} need = diameter according to the file, have = in the printer
   */
  function nozzleCheck(it, pid, l, reads = readScope(db)) {
    const need = Number((it.filaments.find((f) => Number(f.nozzle_diameter) > 0) || {}).nozzle_diameter) || null;
    if (!need || !featOn('printer_pick')) return { ok: true, need, have: [] };
    let have = ((l && l.nozzles) || []).map((z) => Number(z.diameter)).filter((d) => d > 0);
    if (!have.length) {
      try {
        const solo = withoutEmpty(db, reads.prepare('SELECT id FROM printers WHERE active = 1').all()).length === 1;
        have = reads.prepare(`SELECT size FROM hotends WHERE status = 'installed' AND (printer_id = ?${solo ? ' OR printer_id IS NULL' : ''})`).all(pid).map((h) =>
          Number(h.size)).filter((d) => d > 0);
      } catch { have = []; } // table missing: nozzle unknown, then no check
    }
    have = [...new Set(have.map((d) => Math.round(d * 100) / 100))];
    return { ok: !have.length || have.some((d) => Math.abs(d - need) < 0.01), need, have };
  }
  /**
   * The printer a person fixed the entry to takes the place of the recommendation.
   * @param {Record<string, any>} q queue row including printers
   * @returns {{ id: number, name: string, ready: boolean, why: string, pinned: boolean }|null} null = that printer is not listed
   */
  function fixedPrinter(q) {
    const p = q.printers.find((x) => x.id === q.pinned.id);
    if (!p) return null;
    return { id: p.id, name: p.name, ready: p.fits && p.connected && !p.busy, why: 'nur dort eingeplant', pinned: true };
  }
  // Recommendation per entry: connected, idle, filament and nozzle fit, otherwise the one that lacks the least
  /**
   * Recommended printer for a queue entry.
   * @param {Record<string, any>} q queue row including printers
   * @returns {{ id: number, name: string, ready: boolean, why: string, pinned?: boolean }|null} null = function off or no printer connected
   */
  function bestPrinter(q) {
    if (q.pinned) return fixedPrinter(q);
    if (!featOn('printer_pick')) return null;
    const cand = q.printers.filter((p) => p.connected && !p.running && !p.defect && !p.locked && !p.fault); // never recommend defective, locked or failing printers
    if (!cand.length) return null;
    /**
     * Score of a printer's suitability (smaller = better).
     * @param {Record<string, any>} p suitability of a printer (printerFitFor)
     * @returns {number} smaller = better
     */
    const score = (p) => (p.fits ? 0 : 100) + (p.nozzle && !p.nozzle.ok ? 50 : 0) + (p.busy ? 20 : 0) + p.missing.length * 10 + ((p.short || []).length ? 5 : 0);
    const b = cand.slice().sort((x, y) => score(x) - score(y) || x.id - y.id)[0];
    return { id: b.id, name: b.name, ready: b.fits && !b.busy, why: whyBestPrinter(b) };
  }
  const { matchJob, queueDone } = createJobMatching({ designKey, queueShown, getRow, getAssist, db, QUEUE_DIR, ARCHIVE_DIR, QUEUE_EXT, slicedCache });
  /** After the print: tick off the entry and report whether another planned print fits the printer. @param {number} jobId @returns {void} */
  function queueHintAfter(jobId) {
    const job = getRow('printer_jobs', jobId);
    if (!job) return;
    const qd = queueDone(jobId);
    if (!featOn('queue')) return; // ticked off all the same, but no message about a switched-off page
    if (qd) notify('print', `queuedone:${jobId}`, { title: `📋 Warteschlange: ${qd.name}${prTag(job.printer_id)}`, hash: '#queue',
      text: qd.left > 0 ? `Gedruckt und abgezogen. Noch ${qd.left}× geplant.` : 'Gedruckt. Aus der Warteschlange abgehakt.' });
    // the next print may run already (the message waited, or is caught up after a restart)
    if (db.prepare('SELECT 1 FROM printer_jobs WHERE printer_id = ? AND ended_at IS NULL').get(job.printer_id)) return;
    if (nextPrintAfter(jobId)) return; // feature "next_print": its own message with one proposal replaces the list below
    const fit = queueFit().filter((q) => (!q.pinned || q.pinned.id === job.printer_id) && q.printers.some((p) => p.id === job.printer_id && p.fits));
    if (!fit.length) return;
    notify('print', `queue:${jobId}`, { title: `📋 Nächster Druck passt${prTag(job.printer_id)}`, hash: '#queue',
      text: `Filament ist geladen für: ${fit.slice(0, 4).map((q) => `${q.name}${q.qty > 1 ? ` (${q.qty}×)` : ''}`).join(', ')}${fit.length > 4 ?
        ` und ${fit.length - 4} weitere` : ''}.` });
  }

  /**
   * While a print runs: send the hints of the matching queue entry whose progress is reached (feature print_hints). Each hint goes out once per
   * print: the notification key holds job and percent. Hints that are too late (app was off) are skipped. Never controls the printer.
   * @param {number} jobId printer job
   * @returns {void}
   */
  function queueHintDuring(jobId) {
    const job = getRow('printer_jobs', jobId);
    if (!job || job.state !== 'RUNNING' || !featOn('queue') || !featOn('print_hints')) return;
    if (!db.prepare("SELECT 1 FROM planned_prints WHERE done = 0 AND COALESCE(hints, '') <> '' LIMIT 1").get()) return;
    const it = matchJob(job, getAssist().plannedList().items);
    if (!it) return;
    for (const hint of dueHints(it.hints || [], job.percent)) {
      notify('print', `hint:${jobId}:${hint.pct}`, { title: `📋 ${it.name}${prTag(job.printer_id)}: ${hint.pct} %`, hash: '#queue', text: hint.text });
    }
  }

  Object.assign(core, /** @satisfies {CoreOrderMatching} */ ({ queueRows, nozzleCheck, matchJob, queueHintAfter, queueHintDuring }));
}
