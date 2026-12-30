// PrusaLink (Prusa MK4/MK4S, XL, MINI, CORE One; REST API v1, port 80), read only.
// Login via HTTP digest (user usually "maker", password from the printer: Settings › Network › PrusaLink);
// without a user the password is sent as API key (X-Api-Key), which is how older firmware versions log in.
// State every 3 s via /api/v1/status, file and job number via /api/v1/job, download via file.refs.download.
import { monoMs } from '../../util/clock.js';
import { baseUrl, httpClient, createPoller, downloadSlim, isOnPrinter, readWithLimit, tempReading } from './common.js';
import { PRINTER_TYPES } from '../printer-types.js';

const STATE = { PRINTING: 'RUNNING', PAUSED: 'PAUSE', ATTENTION: 'PAUSE', FINISHED: 'FINISH', STOPPED: 'FAILED', BUSY: 'PREPARE' };
const JOB_REFRESH_MS = 30000;   // fetch the job (file) only for a new job or every 30 s
const DONE_PERCENT = 99.5;      // from here on a finished print counts as having run all the way through

/**
 * Error message for the printer state (ERROR/ATTENTION) or null.
 * @param {string|null|undefined} printerState State according to /api/v1/status
 * @returns {string|null}
 */
function stateError(printerState) {
  const s = String(printerState || '').toUpperCase();
  if (s === 'ERROR') return 'Drucker meldet einen Fehler (Display ansehen)';
  if (s === 'ATTENTION') return 'Drucker braucht Aufmerksamkeit (Display ansehen)';
  return null;
}

/**
 * PrusaLink connection (read only) with polling loop, file fetch and camera image.
 * @param {{ getConfig: () => object, onReport?: Function, getSpool?: Function, feat?: (name: string) => boolean, log?: Console }} deps
 * @returns {object} Connection (start, stop, restart, live, raw, fetchFile, snapshot)
 */
export function createPrusaLink({ getConfig, onReport, getSpool, feat, log = console }) {
  const base = () => baseUrl(getConfig().ip, PRINTER_TYPES.prusalink.port);
  const http = httpClient(base, () => { const c = getConfig(); return c.login ? { user: c.login, pass: c.code } : { apiKey: c.code }; });
  let job = null, jobAt = 0;

  /** Read the job details; never keep or take the file name of another job than the status reports. @param {number} id @returns {Promise<void>} */
  async function readJob(id) {
    try { job = await http.request('/api/v1/job'); jobAt = monoMs(); } catch { /* next time */ }
    if (job && job.id !== undefined && job.id !== id) job = null; // the job before, or already the next one
  }
  /** Current state from /api/v1/status (+ job) for the polling loop. @returns {Promise<object>} */
  async function poll() {
    const st = await http.request('/api/v1/status');
    const p = (st && st.printer) || {}, sj = (st && st.job) || null;
    let state = STATE[String(p.state || '').toUpperCase()] || 'IDLE';
    if (state === 'PREPARE' && !sj) state = 'IDLE';
    const unsure = !STATE[String(p.state || '').toUpperCase()] && !/^(IDLE|READY)$/i.test(String(p.state || '')); // e.g. ERROR
    if (sj && (!job || job.id !== sj.id || monoMs() - jobAt > JOB_REFRESH_MS)) {
      await readJob(sj.id);
    }
    if (!sj && state === 'IDLE') job = null;
    const f = (job && job.file) || {};
    const active = state !== 'IDLE';
    const pct = sj && sj.progress != null ? Number(sj.progress) : null;
    return {
      state, unsure, percent: state === 'FINISH' ? 100 : pct, remaining_min: sj && sj.time_remaining != null && state !== 'FINISH' ? sj.time_remaining / 60 : null,
      file: active ? (f.display_name || f.name || '') : '', job_id: active && sj && sj.id != null ? `p${sj.id}` : null,
      started_s: active && sj && sj.time_printing ? Date.now() / 1000 - sj.time_printing : null,
      done: pct !== null ? pct >= DONE_PERCENT : undefined,
      nozzle: tempReading(p.temp_nozzle, p.target_nozzle), bed: tempReading(p.temp_bed, p.target_bed), chamber: p.temp_chamber != null ? Math.round(p.temp_chamber) : null,
      partial: true, // /api/v1/status has one nozzle temperature only, also on printers with several tool heads
      error: stateError(p.state),
    };
  }

  const poller = createPoller({ iface: 'prusalink', getConfig, configured: isConfigured, poll, onReport, log, getSpool: () => getSpool?.() || null });
  return {
    ...poller,
    /**
     * Downloads the print file from PrusaLink, only during the print and only from an address on the printer itself.
     * @param {{ name: string }} jobRow Job
     * @param {string} dir Target folder
     * @returns {Promise<string>} File name in the target folder
     */
    async fetchFile(jobRow, dir) {
      if (!job || !job.file) { try { job = await http.request('/api/v1/job'); } catch { job = null; } } // then error below
      const f = (job && job.file) || null;
      const dl = f && f.refs && f.refs.download;
      if (!dl) throw new Error(`Keine Druckdatei für „${jobRow.name}“ in PrusaLink gefunden (nur während des Drucks abrufbar)`);
      // only an address on the printer itself (relative or same host), otherwise the app would detour via the network
      if (!isOnPrinter(new URL(dl, `${base()}/`).toString(), base())) throw new Error('Druckdatei: Adresse liegt nicht am Drucker');
      const r = await http.request(dl, { raw: true, timeout: 10 * 60 * 1000, accept: '*/*' });
      return downloadSlim(r, f.display_name || f.name, dir, { waste: feat?.('waste') });
    },
    /**
     * Fetches a camera image from PrusaLink (204 = no camera set up).
     * @returns {Promise<Buffer>} image
     */
    async snapshot() {
      const r = await http.request('/api/v1/cameras/snap', { raw: true, timeout: 10000, accept: 'image/*' });
      if (r.status === 204 || !r.ok) { await r.body?.cancel().catch(() => {}); throw new Error('Keine Kamera an PrusaLink eingerichtet'); } // abort errors do not matter
      return readWithLimit(r);
    },
  };
}
/**
 * Returns true if address and credentials are entered.
 * @param {{ ip?: string, code?: string }} c Printer settings
 * @returns {boolean} true if address and credentials are entered
 */
export const isConfigured = (c) => !!(String(c.ip || '').trim() && c.code);
