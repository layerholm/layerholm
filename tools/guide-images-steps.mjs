// Images of the manual chapters that are written as steps (step-*.jpg): invoicing from the customer to the cancellation, backup, trash and
// import, data breach, notifications, electricity, "More", model library and settings. Run by tools/guide-images.mjs after its own images, in the
// same throw-away app. Only invented sample data. `node tools/guide-images.mjs step-` makes only these images.
import path from 'node:path';

const MS_PER_DAY = 86400000;
const DATE_CHARS = 10;
/** How many elements from a heading belong to its part. */
const PART_OF_BACKUP = 3;
const PART_OF_IDLE = 4;
/** Date some days back, as the app stores it. @param {number} back days @returns {string} */
const day = (back) => new Date(Date.now() - back * MS_PER_DAY).toISOString().slice(0, DATE_CHARS);
/** Invented customer and project of the invoicing walk-through. */
const CUSTOMER = { name: 'Bäckerei Beispiel GmbH', contact_person: 'Toni Muster', street: 'Ofengasse 3', zip: '12345', city: 'Musterstadt',
  email: 'buero@example.org', customer_type: 'company' };
const PROJECT = 'Ausstechformen (Beispiel)', PRICE = 64;
/** How long ago the walk-through invoice is moved (days): old enough to be reminded. */
const OVERDUE_AGE = 30, OVERDUE_DUE = 16;
/** Features the images of the later chapters need (all off by default). */
const LATER_FEATURES = ['email', 'pv', 'backup_test', 'telegram_group'];

/** Corners of a cube as bits (x, y, z) and its twelve triangles. */
const CORNERS = ['000', '100', '110', '010', '001', '101', '111', '011'];
const FACES = ['021', '032', '456', '467', '015', '054', '126', '165', '237', '276', '304', '347'];
/**
 * Cube as an ASCII STL, a sample file for the model library.
 * @param {string} edges "x/y/z" in mm
 * @returns {string}
 */
function boxStl(edges) {
  const size = edges.split('/');
  /** Coordinates of one corner. */
  const corner = (i) => [...CORNERS[Number(i)]].map((bit, axis) => (bit === '1' ? size[axis] : '0')).join(' ');
  /** One triangle. */
  const facet = (f) => `facet normal 0 0 0\nouter loop\n${[...f].map((i) => `vertex ${corner(i)}`).join('\n')}\nendloop\nendfacet`;
  return `solid sample\n${FACES.map(facet).join('\n')}\nendsolid sample\n`;
}
/** Sample models: file name and edges. */
const MODELS = [['Vogelhaus Dach.stl', '120/90/40'], ['Kabelclip.stl', '30/12/8'], ['Namensschild.stl', '80/30/4'], ['Kapselhalter.stl', '70/70/110']];
/** Sample files of the model library (the browser draws the thumbnails when the page uploads them). @returns {string} */
const uploadScript = () => `{ const dt = new DataTransfer(); for (const [n, t] of ${JSON.stringify(MODELS.map(([n, e]) => [n, boxStl(e)]))}) dt.items.add(new File([t], n));
  const i = document.querySelector('#lib-file'); if (i) { i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); }
  else (window.__missing ||= []).push('upload field of the library'); }`;
/** Script: instead of the data folder of the computer that takes the images, the folder of a normal installation. */
const SAMPLE_PATH = `{ const walk = document.createTreeWalker(document.querySelector('#view'), NodeFilter.SHOW_TEXT); let n;
  while ((n = walk.nextNode())) n.nodeValue = n.nodeValue.replace(/[A-Z]:\\\\.*guide-images-[^\\\\]+\\\\data/, 'C:\\\\ProgramData\\\\Layerholm'); }`;
/** A roll table for the import preview (invented). */
const IMPORT_CSV = ['Hersteller;Material;Farbe;Gewicht;Preis;Lagerort', 'Polymaker;PolyTerra PLA;Sapphire Blue;1000;19,99;Regal (Beispiel)',
  'SUNLU;PETG;Schwarz;1000;15,99;Regal (Beispiel)', 'Bambu Lab;PLA Basic;Weiß;1000;21,99;Regal (Beispiel)'].join('\n');

/**
 * Data of the walk-through: customer and project with an agreed price (no invoice yet), deleted entries for the trash, power history.
 * @param {(method: string, path: string, body?: any) => Promise<any>} api
 * @param {string} dataDir data folder of the app
 * @returns {Promise<{ customer: number, project: number, invoice: number, models: number }>}
 */
export async function seedSteps(api, dataDir) {
  const customer = await api('POST', 'customers', CUSTOMER);
  const project = await api('POST', 'projects', { name: PROJECT });
  await api('PUT', `projects/${project.id}`, { name: PROJECT, customer_id: customer.id, price_agreed: PRICE, stage: 'quote' });
  await seedTrash(api);
  await seedPowerLog(dataDir);
  return { customer: customer.id, project: project.id, invoice: 0, models: 0 };
}
const SAMPLE_SPOOL = { price: 9, weight_g: 250 };
/**
 * Two deleted sample entries, so that the trash has something to bring back.
 * @param {(method: string, path: string, body?: any) => Promise<any>} api
 * @returns {Promise<void>}
 */
async function seedTrash(api) {
  const spool = await api('POST', 'spools', { manufacturer: 'SUNLU', material: 'PLA', color: 'Probe Grün', color_hex: '#3a7d44', ...SAMPLE_SPOOL });
  const old = await api('POST', 'projects', { name: 'Muster-Halter (Beispiel)' });
  if (spool?.id) await api('DELETE', `spools/${spool.id}`);
  if (old?.id) await api('DELETE', `projects/${old.id}`);
}
/** Two invented sockets (documentation range, nothing answers there): address, what hangs on it, meter reading in Wh. */
const SOCKETS = [{ ip: '192.0.2.10', role: 'printer:1', wh: 18400 }, { ip: '192.0.2.11', role: 'printer:2', wh: 6200 }];
const HISTORY_DAYS = 14;
/** Invented hours: hour of the day, socket, Wh (base and daily swing), share of it that was printing. */
const HOURS = [{ at: '10', socket: 0, base: 420, step: 90, turns: 5, printing: 0.86 }, { at: '11', socket: 1, base: 60, step: 40, turns: 3, printing: 0.6 }];
/**
 * Two weeks of invented power history and the two sockets for the page "Strom".
 * @param {string} dataDir
 * @returns {Promise<void>}
 */
async function seedPowerLog(dataDir) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  const add = db.prepare('INSERT OR IGNORE INTO power_log (hour, key, role, wh, printing_wh) VALUES (?, ?, ?, ?, ?)');
  for (let back = HISTORY_DAYS; back > 0; back--) {
    for (const h of HOURS) {
      const { ip, role } = SOCKETS[h.socket], wh = h.base + (back % h.turns) * h.step;
      add.run(`${day(back)}T${h.at}`, `${ip}#0`, role, wh, Math.round(wh * h.printing));
    }
  }
  assignSockets(db);
  db.close();
}
/**
 * The two sockets as assigned to the printers, with their meter readings.
 * @param {any} db open database
 * @returns {void}
 */
function assignSockets(db) {
  const set = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  set.run('power_strips', JSON.stringify(SOCKETS.map((x) => x.ip)));
  set.run('power_map', JSON.stringify(Object.fromEntries(SOCKETS.map((x) => [`${x.ip}#0`, x.role]))));
  const meter = db.prepare('INSERT OR REPLACE INTO power_meter (key, wh, ts) VALUES (?, ?, ?)');
  for (const x of SOCKETS) meter.run(`${x.ip}#0`, x.wh, Date.now());
}
/**
 * Move the walk-through invoice back in time, so that it is overdue and can be reminded.
 * @param {string} dataDir
 * @param {number} id invoice
 * @returns {Promise<void>}
 */
async function makeOverdue(dataDir, id) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  const row = db.prepare('SELECT data FROM invoices WHERE id = ?').get(id);
  if (row) {
    const data = { ...JSON.parse(String(row.data)), date: day(OVERDUE_AGE), service_date: day(OVERDUE_AGE), due_date: day(OVERDUE_DUE) };
    db.prepare('UPDATE invoices SET date = ?, due_date = ?, data = ? WHERE id = ?').run(data.date, data.due_date, JSON.stringify(data), id);
  }
  db.close();
}

/** Script: has the app drawn the page? Under load a page is quiet for a moment before its first content, or while a part still says „Lädt …“. */
export const DRAWN = "const v = document.querySelector('#view'); return !v || (v.innerText.trim().length > 0 && !/Lädt …/.test(v.innerText));";
/** Script: open every folded part of the page, so that the excerpt shows its content. */
const OPEN_FOLDS = `for (const d of document.querySelectorAll('#view details.sub-fold')) d.open = true;`;
/** Script: mark the part under this heading as #shot, the excerpt of the image: the folded part it opens, else the element with its followers. */
const frame = (selector, text, count = 2) => `${OPEN_FOLDS} { const head = [...document.querySelectorAll(${JSON.stringify(selector)})]
    .find((e) => e.textContent.replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(text)}));
  const fold = head?.closest('details.sub-fold');
  if (fold) { fold.id = 'shot'; for (const d of fold.querySelectorAll('details')) d.open = true; }
  else if (head) { const box = document.createElement('div'); box.id = 'shot'; head.before(box); let next = head;
    for (let i = 0; i < ${count} && next; i++) { const after = next.nextElementSibling; box.append(next); next = after; } }
  else (window.__missing ||= []).push(${JSON.stringify(`frame "${text}"`)}); }`;
/** Script: show a document the way the print window of the app shows it. */
const printView = (call) => `const d = await ${call}; const html = invoiceReceiptHtml(d).replace(/<script[^>]*><\\/script>/, '')
    .replace(/<div class="hint">[\\s\\S]*?<\\/div>\\s*Im Druckdialog[^<]*<\\/div>/, '');
  document.open(); document.write(html); document.close(); await new Promise((r) => setTimeout(r, 1500));`;
/** Selector of one settings group. @param {string} group @returns {string} */
const inSettings = (group) => `details[data-grp="${group}"] `;

/** Pauses in ms: after a click that only redraws, one that loads, a backup, the import preview, the thumbnails of the library. */
const REDRAW = 500;
const LOAD = 1500;
const PREVIEW = 2500;
const BACKUP = 3000;
/** Script: an element that may still be on its way, looked for up to 15 s. @param {string} found expression @returns {string} */
const waitFor = (found) => `await (async () => { for (let i = 0; i < 60; i++) { const e = ${found}; if (e) return e;
  await new Promise((r) => setTimeout(r, 250)); } return null; })()`;
/** Script: open the sample model of the library. */
const OPEN_MODEL = `{ const e = ${waitFor("[...document.querySelectorAll('#view :is(.card, button, a)')].find((x) => x.textContent.includes('Vogelhaus Dach') && x.offsetParent)")};
  if (e) e.click(); else (window.__missing ||= []).push('model of the library'); }`;
const THUMBNAILS = 9000;
const MS_PRINTER = 4000;

/**
 * Images of the invoicing walk-through, in the order of the steps (the order matters: each step builds on the one before).
 * @param {Record<string, any>} h helpers of guide-images.mjs: api, click, pause, fill, dataDir
 * @returns {any[]}
 */
function invoiceShots({ click, pause, fill }) {
  /** Script: open the project of the walk-through. */
  const projectWindow = (I) => `await projectOpen(${I.steps.project}, () => {}); ${pause(LOAD)}`;
  return [
    step('invoice-details', '/#settings?g=invoice', { clipD: '#biz-form', size: '2200/760', js: OPEN_FOLDS }),
    step('customer-new', '/#customers', { clipD: '#modal', keepModal: true, size: '1400/640',
      js: `document.querySelector('#customer-add').click(); ${pause(LOAD)} ${fill([['Name / Firma', CUSTOMER.name], ['Ansprechpartner', CUSTOMER.contact_person],
        ['Straße', CUSTOMER.street], ['PLZ', CUSTOMER.zip], ['Ort', CUSTOMER.city], ['E-Mail', CUSTOMER.email]])}
        const k = document.querySelector('#modal [name="customer_type"]'); if (k) k.value = 'company';` }),
    step('offer-buttons', '/#customers', { clipD: '#pj-sales', keepModal: true, size: '1600', jsFrom: projectWindow }),
    step('invoice-preview', '/#customers', { clipD: 'dialog.invoice-preview', keepModal: true, size: '1000',
      jsFrom: (I) => `${projectWindow(I)} ${click('Rechnung stellen')} ${pause(LOAD)} ${click('Vorschau')} ${pause(BACKUP)}` }),
  ];
}
/**
 * Images of the walk-through from the issued invoice on: print view, payment, reminder, cancellation, credit note.
 * @param {Record<string, any>} h helpers of guide-images.mjs
 * @returns {any[]}
 */
function receiptShots({ api, pause, fill, dataDir }) {
  /** Script: open the invoice of the walk-through, then do more. */
  const openInvoice = (I, more = '') => `await invoiceReceiptDialog(${I.steps.invoice}, () => {}); ${pause(LOAD)} ${more}`;
  return [
    step('invoice', '/#invoices', { clipD: 'body', size: '1100',
      /** Issue the invoice before the page opens. */
      before: async (I) => { I.steps.invoice = (await api('POST', `invoices/project/${I.steps.project}`, { service_date: day(0) })).id; },
      jsFrom: (I) => printView(`api('GET', 'invoices/${I.steps.invoice}')`) }),
    step('payment', '/#invoices', { clipD: '#modal', keepModal: true, size: '1600/880', jsFrom: (I) => openInvoice(I) }),
    step('reminder', '/#dunnings', { clipD: '#modal', keepModal: true, size: '1600/800', before: (I) => makeOverdue(dataDir, I.steps.invoice),
      jsFrom: (I) => `${pause(LOAD)} document.querySelector('[data-dun="${I.steps.invoice}"]')?.click(); ${pause(LOAD)}` }),
    step('cancel', '/#invoices', { clipD: '#modal', keepModal: true, size: '1400',
      jsFrom: (I) => openInvoice(I, `document.querySelector('#receiptdialog-cancel')?.click(); ${pause(LOAD)} ${fill([['Grund', 'Ware zurückgegeben']])}`) }),
    step('credit', '/#invoices', { clipD: '#modal', keepModal: true, size: '1400', jsFrom: (I) => openInvoice(I,
      `document.querySelector('#receiptdialog-credit')?.click(); ${pause(LOAD)} ${fill([['Betrag', '10,00'], ['Grund', 'Preisnachlass wegen Kratzern']])}`) }),
  ];
}
/** Widest step image in pixels: half a page wide in print, so smaller than the other PC images (the handbook stays below its size limit). */
const STEP_WIDTH = 950;
/** Script: hide the sticky title bar, which would cover the top of an excerpt. */
const NO_TOPBAR = `document.querySelector('header.topbar')?.style.setProperty('display', 'none');`;
/**
 * One image of a step (PC only).
 * @param {string} n name without "step-"
 * @param {string | ((ids: any) => string)} url
 * @param {Record<string, any>} [more] further fields of the shot; size: "page height/excerpt height" in CSS pixels, either may be left out
 * @returns {any}
 */
export function step(n, url, more = {}) {
  const { size = '', ...rest } = more;
  const [h, maxH] = size.split('/').map((v) => Number(v) || undefined);
  return { n: `step-${n}`, url, dev: ['desk'], jsD: NO_TOPBAR, maxWidth: STEP_WIDTH, ...(h && { h }), ...(maxH && { maxH }), ...rest };
}

/**
 * Images of the short way „Rechnung ohne Projekt“, in this order: the window "Neue Rechnung", the short window, „Rechnung stellen“.
 * @param {Record<string, any>} h helpers of guide-images.mjs
 * @returns {any[]}
 */
function directShots({ click, pause, fill }) {
  /** Script: open "Neue Rechnung" from the invoice book. */
  const openNew = `document.querySelector('#ledger-new')?.click(); ${pause(LOAD)}`;
  /** Script: the short window, filled with the sample customer. */
  const short = (I) => `${openNew} document.querySelector('#ledger-direct')?.click(); ${pause(LOAD)}
    { const c = document.querySelector('#modal [name="customer_id"]'); if (c) { c.value = '${I.steps.customer}'; c.dispatchEvent(new Event('change', { bubbles: true })); }
      else (window.__missing ||= []).push('customer of the short window'); }
    ${fill([['Wofür', DIRECT.what], ['Betrag', DIRECT.amount]])}`;
  return [
    step('direct-new', '/#invoices', { clipD: '#modal', keepModal: true, size: '1200/520', js: openNew }),
    step('direct-window', '/#invoices', { clipD: '#modal', keepModal: true, size: '1400/720', jsFrom: short }),
    step('direct-issue', '/#invoices', { clipD: '#modal', keepModal: true, size: '1400/700', jsFrom: (I) => `${short(I)} ${click('Weiter')} ${pause(BACKUP)}` }),
  ];
}
/** What the invoice without a project is about (invented). */
const DIRECT = { what: 'Reparatur Halterung (Beispiel)', amount: '25,00' };
/**
 * Image of the queue with a fixed printer: fixed before the page opens, released afterwards.
 * @param {Record<string, any>} h helpers of guide-images.mjs
 * @returns {any[]}
 */
function queueShots({ api }) {
  /** Fix the first open entry to a printer, or release it (null). */
  const pin = async (printer) => {
    const entry = (await api('GET', 'planned')).items.find((x) => !x.done);
    if (entry) await api('POST', `planned/${entry.id}/pin`, { printer_id: printer, anyway: true });
  };
  return [
    step('queue-pin', '/#printer?t=queue', { clipD: '#shot', size: '1500/640', before: (I) => pin(I.h2c.id), after_shot: () => pin(null),
      js: `{ const card = document.querySelector('#view [data-qpin]')?.closest('.card'); if (card) card.id = 'shot'; else (window.__missing ||= []).push('queue entry'); }` }),
  ];
}
/**
 * Images of backup, trash, storage and import.
 * @param {Record<string, any>} h helpers of guide-images.mjs
 * @returns {any[]}
 */
function backupShots({ click, pause }) {
  const group = inSettings('backup');
  return [
    step('backup-now', '/#settings?g=backup', { clipD: '#shot', size: '2400/640',
      js: `document.querySelector('#backup-now')?.click(); ${pause(BACKUP)} ${frame(`${group}.section-title`, 'Datensicherung', PART_OF_BACKUP)}` }),
    step('backup-encryption', '/#settings?g=backup', { clipD: '#shot', size: '2400/700',
      js: frame(`${group}.section-title`, 'Was ist wo gesichert') }),
    step('trash', '/#trash', { clipD: '#view', size: '/420' }),
    step('cleanup', '/#settings?g=storage', { clipD: inSettings('storage').trim(), size: '2400/700' }),
    step('import', '/#settings?g=backup', { clipD: '#modal', keepModal: true, size: '1400/760',
      js: `{ const i = document.querySelector('#imp-file'); if (i) { const dt = new DataTransfer();
          dt.items.add(new File([${JSON.stringify(IMPORT_CSV)}], 'rollen-beispiel.csv')); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); }
        else (window.__missing ||= []).push('import field'); } ${pause(PREVIEW)}` }),
    step('export', '/#settings?g=backup', { clipD: '#shot', size: '2400/520', js: frame(`${group}.section-title`, 'Export') }),
    step('backup-nas', '/#settings?g=backup', { clipD: '#shot', size: '2400/520', js: frame(`${group}.section-title`, 'Kopie auf Netzlaufwerk') }),
    step('demo', '/#settings?g=backup', { clipD: '#shot', size: '2400/420', js: `${click('Beispieldaten')} ${frame(`${group}.section-title`, 'Beispieldaten')}` }),
  ];
}
/** Script: the rows around the message kind "Gast-Zugang: Sicherheit" become the excerpt. */
const ALERT_ROWS = `{ const row = [...document.querySelectorAll('#view label')].find((e) => e.textContent.includes('Gast-Zugang: Sicherheit'));
  if (row) { const rows = [...row.parentElement.children], i = rows.indexOf(row);
    rows.forEach((e, j) => { if (e.tagName !== 'SUMMARY' && Math.abs(j - i) > 3) e.style.display = 'none'; }); row.parentElement.id = 'shot'; }
  else (window.__missing ||= []).push('security message kind'); }`;
/** Script: the fields with the quiet hours become the excerpt; the address of the throw-away app is replaced by an invented one. */
const QUIET_HOURS = `{ const q = document.querySelector('[name="quiet_from"]')?.closest('.form-grid');
  if (q) q.id = 'shot'; else (window.__missing ||= []).push('quiet hours');
  for (const i of document.querySelectorAll('#view input')) if (i.value.startsWith('http://127.0.0.1')) i.value = 'http://192.168.178.50:8000'; }`;
/**
 * Images of the data breach chapter and of the notifications. The lock of the guest area is set and lifted again within these images.
 * @param {Record<string, any>} h helpers of guide-images.mjs
 * @returns {any[]}
 */
function safetyShots({ api, pause }) {
  const emergency = `{ const c = document.querySelector('#emergency-card'); if (c) c.open = true; else (window.__missing ||= []).push('emergency area'); }`;
  const notify = inSettings('notify');
  const ntfy = `document.querySelector('[data-nfch="ntfy"]')?.click(); ${pause(REDRAW)}`;
  return [
    step('alert-switch', '/#settings?g=notify', { clipD: '#shot', size: '3000/640', js: `${ntfy} ${OPEN_FOLDS} ${ALERT_ROWS}` }),
    step('lock', '/#guests', { clipD: '#emergency-card', size: '1800/520',
      js: `${emergency} document.querySelector('#emergency-lock')?.click(); ${pause(REDRAW)}` }),
    step('locked', '/#guests', { clipD: '#emergency-card', size: '1800/700', js: emergency,
      before: () => api('POST', 'gateway/emergency', { locked: true, confirmed: true }),
      after_shot: () => api('POST', 'gateway/emergency', { locked: false, confirmed: true }) }),
    step('notify-way', '/#settings?g=notify', { clipD: '#view details[data-grp="notify"]', size: '2000/600', js: ntfy }),
    step('notify-quiet', '/#settings?g=notify', { clipD: '#shot', size: '2600/420', js: `${ntfy} ${OPEN_FOLDS} ${QUIET_HOURS}` }),
    step('mail-server', '/#settings?g=notify', { clipD: '#shot', size: '2600/640', js: `${pause(LOAD)} ${frame(`${notify}.section-title`, 'E-Mail-Versand')}` }),
  ];
}
/**
 * Images of electricity, "More", the model library and the settings.
 * @param {Record<string, any>} h helpers of guide-images.mjs
 * @returns {any[]}
 */
function pageShots({ pause, fill }) {
  const power = inSettings('power');
  return [
    // the small AMS overview below the printer drawing (function ams_overview, on by default)
    step('ams-mini', (I) => `/#printer?p=${I.h2c.id}`, { clipD: '#view .pr-mini', size: '1600', wait: MS_PRINTER }),
    step('power-price', '/#settings?g=costs', { clipD: inSettings('costs').trim(), size: '2600/720', js: OPEN_FOLDS }),
    step('power-idle', '/#settings?g=power', { clipD: '#shot', size: '2600/520', js: frame(`${power}.section-title`, 'Leerlauf', PART_OF_IDLE) }),
    step('power-page', '/#power', { clipD: '#view', size: '1400/640' }),
    step('pv', '/#settings?g=pv', { clipD: inSettings('pv').trim(), size: '2000/640' }),
    step('more', '/#more', { clipD: '#view', size: '1800/900' }),
    step('switchover', '/#switchover', { clipD: '#view', size: '1100/560' }),
    step('status', '/#status', { clipD: '#view', size: '1100/620', js: SAMPLE_PATH }),
    step('library-upload', '/#library', { alone: true, clipD: '#view', size: '1200/640', js: `${uploadScript()} ${pause(THUMBNAILS)}` }),
    step('library-model', '/#library', { clipD: '#modal', keepModal: true, size: '1400/820',
      js: `${OPEN_MODEL} ${pause(BACKUP)}
        for (const c of document.querySelectorAll('#modal canvas')) { c.style.height = '260px'; c.style.objectFit = 'contain'; }` }),
    step('settings-search', '/#settings', { clipD: '#view', size: '1000/460',
      js: `{ const i = ${waitFor("document.querySelector('#set-search')")};
        if (i) { i.value = 'Strompreis'; i.dispatchEvent(new Event('input', { bubbles: true })); } else (window.__missing ||= []).push('settings search'); }
        ${pause(LOAD)}` }),
    step('feature-search', '/#settings?g=features', { clipD: inSettings('features').trim(), size: '1200/520',
      js: `{ const i = ${waitFor("document.querySelector('#feat-q')")};
        if (i) { i.value = 'Drucker'; i.dispatchEvent(new Event('input', { bubbles: true })); } else (window.__missing ||= []).push('feature search'); } ${pause(LOAD)}` }),
  ];
}
/**
 * All images of the step chapters.
 * @param {Record<string, any>} h helpers of guide-images.mjs: api, click, pause, fill, dataDir
 * @returns {any[]}
 */
export function stepShots(h) {
  return [...invoiceShots(h), ...receiptShots(h), ...directShots(h), ...queueShots(h), ...pageShots(h), ...backupShots(h), ...safetyShots(h)];
}
/**
 * Switch on the functions the later images show (after the invoicing images, so that those look as they do by default).
 * @param {(method: string, path: string, body?: any) => Promise<any>} api
 * @returns {Promise<void>}
 */
export async function laterFeatures(api) {
  const st = await api('GET', 'settings');
  const features = { ...(st.ui?.features || {}) };
  for (const f of LATER_FEATURES) features[f] = true;
  await api('PUT', 'settings', { ui: { ...(st.ui || {}), features } });
}
