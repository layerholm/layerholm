// OctoPrint (REST API with API key, default port 80), read only.
// State every 3 s via /api/job (file, progress, remaining time) and /api/printer (temperatures, state).
// After a print OctoPrint immediately reports "Operational" again; the polling loop detects the end (finished/cancelled)
// from the last progress. File via /downloads/files/<location>/<path>. API key: OctoPrint › Settings › Application Keys.
import { baseUrl, httpClient, createPoller, downloadSlim, encPath, cameraImageFromPrinter, tempReading } from './common.js';
import { PRINTER_TYPES } from '../printer-types.js';
import { cutText } from '../../../shared/cut-text.js';

const HTTP_CONFLICT = 409;      // OctoPrint: not connected to the printer
const DONE_PERCENT = 99.5;      // from here on a finished print counts as having run all the way through
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * State from /api/job (text) and /api/printer (flags).
 * @param {object|null} job Response of /api/job
 * @param {object|null} pr Response of /api/printer
 * @returns {'PAUSE'|'RUNNING'|'IDLE'}
 */
function octoState(job, pr) {
  const text = String((job && job.state) || '');
  const flags = (pr && pr.state && pr.state.flags) || {};
  if (flags.paused || flags.pausing || /^paus/i.test(text)) return 'PAUSE';
  if (flags.printing || flags.cancelling || flags.finishing || /^(printing|starting|cancelling|finishing)/i.test(text)) return 'RUNNING';
  return 'IDLE';
}

/**
 * The nozzles after the first one (tool1, tool2 …) as extra heaters.
 * @param {Record<string, any>} temp temperature part of /api/printer
 * @param {(o: any) => ({ cur: number|null, tgt: number|null }|null)} read one reading
 * @returns {Array<{ name: string, cur: number|null, tgt: number|null }>}
 */
function moreTools(temp, read) {
  return Object.keys(temp).filter((k) => /^tool[1-9]\d*$/.test(k)).map((k) => {
    const x = read(temp[k]);
    return { name: `Düse ${Number(k.slice('tool'.length)) + 1}`, cur: x ? x.cur : null, tgt: x ? x.tgt : null };
  });
}

/**
 * OctoPrint connection (read only) with polling loop, file fetch and camera image.
 * @param {{ getConfig: () => object, onReport?: Function, getSpool?: Function, feat?: (name: string) => boolean, log?: Console }} deps
 * @returns {object} Connection (start, stop, restart, live, raw, fetchFile, snapshot)
 */
export function createOctoPrint({ getConfig, onReport, getSpool, feat, log = console }) {
  const base = () => baseUrl(getConfig().ip, PRINTER_TYPES.octoprint.port);
  const http = httpClient(base, () => ({ apiKey: getConfig().code }));
  let lastJob = null;

  /** Current state from /api/job and /api/printer (for the polling loop). @returns {Promise<object>} */
  async function poll() {
    let pr = null, offline = false;
    try { pr = await http.request('/api/printer?exclude=sd'); } catch (e) { if (e.status === HTTP_CONFLICT) offline = true; else throw e; }
    // read after the flags: a print that has just begun then already has its file, or it would become a second job without a name
    const job = await http.request('/api/job');
    const flags = (pr && pr.state && pr.state.flags) || {};
    const state = octoState(job, pr);
    const j = (job && job.job) || {}, f = j.file || {}, prog = (job && job.progress) || {};
    const active = state !== 'IDLE';
    if (active && f.path) lastJob = { origin: f.origin || 'local', path: f.path, name: f.display || f.name || f.path };
    const temp = (pr && pr.temperature) || {};
    const t = (o) => (o ? tempReading(o.actual, o.target) : null);
    const pct = prog.completion != null ? Number(prog.completion) : null;
    return {
      state, unsure: !!flags.error || /^error/i.test(String(job?.state || '')), percent: pct, remaining_min: active && prog.printTimeLeft != null ? prog.printTimeLeft / 60 : null,
      file: active ? (f.display || f.name || f.path || '') : '',
      started_s: active && prog.printTime ? Date.now() / 1000 - prog.printTime : null,
      // after the print: did it run all the way through?
      done: pct !== null ? pct >= DONE_PERCENT : undefined,
      nozzle: t(temp.tool0), heaters: moreTools(temp, t), bed: t(temp.bed), chamber: temp.chamber && temp.chamber.actual != null ? Math.round(temp.chamber.actual) : null,
      unreachable: offline,
      error: offline ? 'OctoPrint ist nicht mit dem Drucker verbunden' : flags.error && pr && pr.state ? `OctoPrint: ${cutText(String(pr.state.text || 'Fehler'), 200)}` : null,
    };
  }

  const poller = createPoller({ iface: 'octoprint', getConfig, configured: isConfigured, poll, onReport, log, getSpool: () => getSpool?.() || null });
  return {
    ...poller,
    /**
     * Downloads the print file of the job from OctoPrint (not from the printer's SD card).
     * @param {{ name: string }} job Job
     * @param {string} dir Target folder
     * @returns {Promise<string>} File name in the target folder
     */
    async fetchFile(job, dir) {
      let f = lastJob && lastJob.name.replace(/\.(b?gcode|gco|g)$/i, '') === job.name ? lastJob : null;
      if (!f) f = await findFile(job.name);
      if (!f) throw new Error(`Keine Druckdatei für „${job.name}“ in OctoPrint gefunden`);
      if (f.origin === 'sdcard') throw new Error('Datei liegt auf der SD-Karte des Druckers. OctoPrint kann sie nicht herunterladen');
      const r = await http.request(`/downloads/files/${f.origin}/${encPath(f.path)}`, { raw: true, timeout: DOWNLOAD_TIMEOUT_MS, accept: '*/*' });
      return downloadSlim(r, f.name, dir, { waste: feat?.('waste') });
    },
    /**
     * Fetches a camera image; address from the OctoPrint settings, otherwise the default address.
     * @returns {Promise<Buffer>} image
     */
    async snapshot() {
      let url = null;
      try {
        const s = await http.request('/api/settings');
        url = (s && s.plugins && s.plugins.classicwebcam && s.plugins.classicwebcam.snapshot) || (s && s.webcam && s.webcam.snapshotUrl) || null;
      } catch { url = null; } // without settings: default address
      url = url || '/webcam/?action=snapshot';
      if (!/^https?:\/\//i.test(url)) { const b = new URL(base()); url = `${b.origin}${url.startsWith('/') ? '' : '/'}${url}`; }
      return cameraImageFromPrinter(http, url, base());
    },
  };
  /**
   * Newest local G-code file with this job name (folder recursive).
   * @param {string} name
   * @returns {Promise<{ origin: string, path: string, name: string }|null>}
   */
  async function findFile(name) {
    const l = await http.request('/api/files/local?recursive=true').catch(() => null); // file list not readable: then "not found"
    const out = [];
    const walk = (arr) => { for (const x of arr || []) { if (x.type === 'folder') walk(x.children); else if (x.type === 'machinecode') out.push(x); } };
    walk(l && l.files);
    const want = String(name || '').toLowerCase();
    const hit = out.filter((x) => String(x.display || x.name || '').replace(/\.(b?gcode|gco|g)$/i, '').toLowerCase() === want).sort((a, b) => (b.date || 0) - (a.date || 0))[0];
    return hit ? { origin: 'local', path: hit.path, name: hit.display || hit.name } : null;
  }
}
/**
 * Returns true if address and API key are entered.
 * @param {{ ip?: string, code?: string }} c Printer settings
 * @returns {boolean} true if address and API key are entered
 */
export const isConfigured = (c) => !!(String(c.ip || '').trim() && c.code);
