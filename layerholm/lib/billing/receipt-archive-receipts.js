// Receipt archive, receipts part: store every invoice, cancellation, credit note and dunning notice as a file in <target>/Belege/<year>/ –
// generated with the same functions as when sending by mail (lib/billing/invoice.js, lib/billing/dunning.js). An existing file is
// NEVER overwritten: same name → skip or adopt; different content → report as a conflict.
// Part of lib/billing/receipt-archive.js.
import crypto from 'node:crypto';
import { BATCH_FILES } from '../backup/network-target.js';
import { docType } from './invoice-basics.js';
import { hasNoEInvoice } from './invoice-output.js';
import { RECEIPTS_FOLDER } from '../util/user-file-names.js';
import { SAMPLE_PREFIX } from '../db/sample-marks.js';
import { cutText } from '../../shared/cut-text.js';
import { tableExists } from '../util/util.js';

/** Columns of the list of documents. */
const DOCUMENT_COLUMNS = `id, no, type, date, json_extract(data, '$.title') AS title, json_extract(data, '$.small_amount') AS small_amount,
  json_extract(data, '$.to.name') AS buyer`;
/** Does this row of the list have no e-invoice? @param {Record<string, any>} r @returns {boolean} */
const noEInvoice = (r) => hasNoEInvoice({ small_amount: r.small_amount, to: { name: r.buyer } });
const TYPE_TITLES = { invoice: 'Rechnung', cancellation: 'Stornorechnung', credit_note: 'Gutschrift' }; // for old receipts without a title
/** Maximum length of a name part (title, number) in the file name */
const NAME_PART_MAX_CHARS = 60;

/**
 * @typedef {object} ReceiptFile a file that is to be stored in the archive
 * @property {string} name file name
 * @property {string} year year (subfolder)
 * @property {() => { content: Buffer, warning?: string }} make generate the content (only when it is needed)
 */
/**
 * @typedef {object} ReceiptRun result of a run
 * @property {number} total files that are to be stored in the archive
 * @property {number} done of these, already processed (progress)
 * @property {number} written newly stored
 * @property {number} adopted already present, same content (adopted)
 * @property {number} skipped already stored
 * @property {string[]} conflicts present but different content – not overwritten
 * @property {string[]} warnings e.g. XRechnung not possible (details were missing on the receipt)
 * @property {string[]} errors errors per file
 */
/**
 * @typedef {object} ReceiptFolder a year folder in the target during a run
 * @property {string[]} sub
 * @property {Map<string, import('../backup/network-target.js').NetworkEntry>} present content at listing time
 * @property {boolean} missingDir the folder does not exist yet (create it before the first write)
 */

/** Reminders of real invoices: test and sample documents are no receipts. */
const DUNNING_QUERY = `SELECT d.id, d.date, d.level, i.no FROM dunnings d JOIN invoices i ON i.id = d.invoice_id
  WHERE i.is_test IS NOT 1 AND i.no NOT LIKE '${SAMPLE_PREFIX}%' ORDER BY d.id`;
/**
 * Comparison value of a receipt: PDFs carry a creation time and a random ID – these do not count as "different content".
 * They are replaced with placeholders of equal length so that nothing else shifts.
 * @param {Buffer} buf
 * @returns {string} SHA-256 (hex)
 */
export function stableHash(buf) {
  const text = buf.toString('latin1')
    .replace(/D:\d{14}Z/g, 'D:00000000000000Z')
    .replace(/\/ID \[<[0-9a-f]{32}> <[0-9a-f]{32}>\]/g, (m) => '/ID ' + ' '.repeat(m.length - 4))
    .replace(/(<xmp:(?:Create|Modify)Date>)[^<]*/g, (m, tag) => tag + '0'.repeat(m.length - tag.length));
  return crypto.createHash('sha256').update(Buffer.from(text, 'latin1')).digest('hex');
}
/**
 * Returns a part of a file name (letters, digits, dot, minus only)
 * @param {string} s
 * @returns {string} part of a file name (letters, digits, dot, minus only)
 */
const namePart = (s) => cutText(String(s || '').replace(/\s+/g, '').replace(/[^\wäöüÄÖÜß.-]+/g, '-').replace(/^[.-]+|[.-]+$/g, ''), NAME_PART_MAX_CHARS) || 'Beleg';

/**
 * Store receipts.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {import('../backup/network-target.js').NetworkTargetApi} ctx.net
 * @param {Record<string, any>} ctx.invoiceMod lib/billing/invoice.js (defaultFormat, attachmentsFor)
 * @param {Record<string, any>} ctx.dunning lib/billing/dunning.js (levelTitle, mailParts)
 * @param {() => import('../core/types.js').NetworkAccess} ctx.needAccess effective target, throws without a target
 * @param {{ activeRun: ReceiptRun|null }} ctx.state shared state: the running receipts run (progress)
 * @returns {{ archiveReceipts: () => Promise<ReceiptRun> }}
 */
export function createReceiptsStorage({ db, net, invoiceMod, dunning, needAccess, state }) {
  /**
   * Files of an invoice, cancellation or credit note – format as when sending by mail (attachmentsFor); a plain PDF without an e-invoice.
   * @param {import('../core/types.js').DbRow} r row from invoices (id, no, type, date, title, small_amount, buyer)
   * @param {string} format xrechnung | zugferd
   * @returns {ReceiptFile[]}
   */
  function invoiceFiles(r, format) {
    const base = `${r.date}_${namePart(r.title || TYPE_TITLES[docType(r.type)])}_${namePart(r.no)}`;
    const year = String(r.date).slice(0, 4);
    const first = (fmt) => invoiceMod.attachmentsFor(r.id, fmt)[0].content;
    if (format === 'zugferd' || noEInvoice(r)) return [{ name: `${base}.pdf`, year, make: () => (noEInvoice(r) ? { content: first('pdf') } : zugferdOrPdf(r.id, first)) }];
    return [{ name: `${base}.pdf`, year, make: () => ({ content: first('pdf') }) },
      { name: `${base}.xml`, year, make: () => xmlOrWarn(() => first('xrechnung')) }];
  }
  /**
   * ZUGFeRD PDF; if details for it are missing (possible with old receipts), a normal PDF with a note
   * @param {number} id
   * @param {(fmt: string) => Buffer} first
   * @returns {{ content: Buffer, warning?: string }}
   */
  function zugferdOrPdf(id, first) {
    try { return { content: first('zugferd') }; } catch (e) {
      if (e.status !== 400) throw e;
      return { content: first('pdf'), warning: `ohne ZUGFeRD-Daten abgelegt (${e.message})` };
    }
  }
  /**
   * XRechnung; if details are missing, this is not a storage error but a note (the receipt is frozen, after all)
   * @param {() => Buffer} make
   * @returns {{ content: Buffer }}
   */
  function xmlOrWarn(make) {
    try { return { content: make() }; } catch (e) {
      if (e.status === 400) throw Object.assign(new Error(e.message), { warn: true });
      throw e;
    }
  }
  /**
   * All receipts (invoices, cancellations, credit notes, dunning notices) that are to be stored in the archive.
   * @returns {ReceiptFile[]} all receipts that are to be stored in the archive
   */
  function receiptList() {
    const format = invoiceMod.defaultFormat();
    const rows = db.prepare(`SELECT ${DOCUMENT_COLUMNS} FROM invoices WHERE is_test IS NOT 1 AND no NOT LIKE '${SAMPLE_PREFIX}%' ORDER BY id`).all(); // samples are no receipts
    const files = rows.flatMap((r) => invoiceFiles(r, format));
    if (!tableExists(db, 'dunnings')) return files;
    const dunnings = db.prepare(DUNNING_QUERY).all();
    return files.concat(dunnings.map(dunningFile));
  }
  /**
   * File of a dunning notice.
   * @param {any} d row (id, date, level, no of the invoice)
   * @returns {ReceiptFile}
   */
  const dunningFile = (d) => ({ name: `${d.date}_${namePart(dunning.levelTitle(d.level))}_${namePart(`${d.no}-M${d.level}`)}.pdf`,
    year: String(d.date).slice(0, 4), make: () => ({ content: dunning.mailParts(d.id).attachment.content }) });
  /** Remember a stored file. @param {string} target @param {string} name @param {Buffer} content @returns {void} */
  const remember = (target, name, content) => {
    db.prepare(`INSERT INTO receipt_archive_files (target, name, size, hash, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(target, name) DO UPDATE SET size = excluded.size, hash = excluded.hash, at = excluded.at`)
      .run(target, name, content.length, stableHash(content), new Date().toISOString());
  };
  /**
   * Check one file: if it is already there → never overwrite, only compare (or adopt); if it is missing → mark it
   * for writing (writing happens in batches, see writeBatch).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {ReceiptFolder} dir
   * @param {ReceiptFile} f
   * @param {ReceiptRun} run
   * @returns {Promise<boolean>} true = missing, write it
   */
  async function checkFile(a, dir, f, run) {
    const there = dir.present.get(f.name);
    if (!there) return true;
    const rec = db.prepare('SELECT size, hash FROM receipt_archive_files WHERE target = ? AND name = ?').get(a.target, f.name);
    if (rec) {
      // already stored by us: compare only the size (without reading everything again)
      if (there.size === rec.size) run.skipped++; else run.conflicts.push(`${f.name} (auf dem Ziel verändert)`);
      return false;
    }
    const made = makeFile(f, run);
    await adoptOrConflict(a, dir.sub, f.name, made.content, run);
    return false;
  }
  /**
   * Generates the content and remembers the note.
   * @param {ReceiptFile} f
   * @param {ReceiptRun} run
   * @returns {{ content: Buffer }} generated content
   */
  function makeFile(f, run) {
    const made = f.make();
    if (made.warning) run.warnings.push(`${f.name}: ${made.warning}`);
    return made;
  }
  /**
   * Records an error or note for a file.
   * @param {ReceiptRun} run
   * @param {string} name
   * @param {Error & { warn?: boolean }} e
   * @returns {void}
   */
  const fileProblem = (run, name, e) => { (e.warn ? run.warnings : run.errors).push(`${name}: ${e.message}`); };
  /**
   * Generate and store a batch of missing files (share: few smbclient calls for the whole batch).
   * Generate the content only here – so thousands of PDFs are never in memory at the same time.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {ReceiptFolder} dir
   * @param {ReceiptFile[]} chunk
   * @param {ReceiptRun} run
   * @returns {Promise<void>}
   */
  async function writeBatch(a, dir, chunk, run) {
    const items = [];
    for (const f of chunk) {
      try { items.push({ name: f.name, content: makeFile(f, run).content }); } catch (e) { fileProblem(run, f.name, e); }
    }
    let results;
    try {
      if (items.length && dir.missingDir) { await net.ensureDir(a, dir.sub); dir.missingDir = false; }
      results = await net.writeNewMany(a, dir.sub, items);
    } catch (e) { results = items.map((it) => ({ name: it.name, error: e })); }
    results.forEach((r, i) => recordWrite(a, r, items[i].content, run));
    run.done += chunk.length;
  }
  /**
   * Record the result of a written file; the name has meanwhile appeared → conflict (not overwritten).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {import('../backup/network-target.js').FileResult} r
   * @param {Buffer} content
   * @param {ReceiptRun} run
   * @returns {void}
   */
  function recordWrite(a, r, content, run) {
    if (r.error && r.error.code === 'EEXIST') { run.conflicts.push(`${r.name} (gleichzeitig entstanden, nicht überschrieben)`); return; }
    if (r.error) { fileProblem(run, r.name, r.error); return; }
    remember(a.target, r.name, content);
    run.written++;
  }
  /**
   * Foreign (or forgotten) file with the same name: same content → adopt, otherwise report – never overwrite.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} name
   * @param {Buffer} content
   * @param {ReceiptRun} run
   * @returns {Promise<void>}
   */
  async function adoptOrConflict(a, sub, name, content, run) {
    const existing = await net.read(a, sub, name);
    if (stableHash(existing) !== stableHash(content)) { run.conflicts.push(`${name} (anderer Inhalt, nicht überschrieben)`); return; }
    remember(a.target, name, existing);
    run.adopted++;
  }
  /**
   * All receipts of one year (list one folder, then decide per file).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string} year
   * @param {ReceiptFile[]} files
   * @param {ReceiptRun} run
   * @returns {Promise<void>}
   */
  async function archiveYear(a, year, files, run) {
    const sub = [RECEIPTS_FOLDER, year];
    const entries = await net.list(a, sub); // once per year folder – after that, only writing
    /** @type {ReceiptFolder} */
    const dir = { sub, present: new Map((entries || []).filter((e) => !e.dir).map((e) => [e.name, e])), missingDir: !entries };
    const missing = [];
    for (const f of files) if (await checkOrNote(a, dir, f, run)) missing.push(f);
    for (let i = 0; i < missing.length; i += BATCH_FILES) await writeBatch(a, dir, missing.slice(i, i + BATCH_FILES), run);
  }
  /**
   * checkFile with an error per file; finished files count towards progress immediately.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {ReceiptFolder} dir
   * @param {ReceiptFile} f
   * @param {ReceiptRun} run
   * @returns {Promise<boolean>} true = missing, write it
   */
  async function checkOrNote(a, dir, f, run) {
    let write = false;
    try { write = await checkFile(a, dir, f, run); } catch (e) { fileProblem(run, f.name, e); }
    if (!write) run.done++;
    return write;
  }
  /**
   * Stores all receipts that are still missing in the archive and reports conflicts.
   * @returns {Promise<ReceiptRun>} result of the run
   */
  async function archiveReceipts() {
    const a = needAccess();
    const files = receiptList();
    /** @type {ReceiptRun} */
    const run = { total: files.length, done: 0, written: 0, adopted: 0, skipped: 0, conflicts: [], warnings: [], errors: [] };
    const byYear = new Map();
    for (const f of files) byYear.set(f.year, [...(byYear.get(f.year) || []), f]);
    state.activeRun = run; // progress for the UI (publicConfig)
    // folder not readable (connection lost, wrong login) → the whole run aborts: one message instead of one per file
    try {
      for (const [year, list] of byYear) await archiveYear(a, year, list, run);
    } finally { state.activeRun = null; }
    return run;
  }
  return { archiveReceipts };
}
