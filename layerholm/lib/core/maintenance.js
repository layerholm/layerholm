// Maintenance per printer: tasks with an interval by print hours, printed filament (kg), number of prints
// and/or days, `erledigt` log with costs, notification when something is due.
// If a Bambu printer reports something maintenance-related (HMS: lubricate, nozzle clogged, belts …), the
// matching task becomes due immediately. Counter = sum of the recorded prints of this printer.
import { withoutEmpty } from '../printers/empty-record.js';
import { isOn } from './features.js';
import { keptUntilChange } from '../util/change-cache.js';
import { multicolorNameFromModel } from './terms.js';
import { round1, round2, round3, errorText, quietReport, plural, dayOrToday, germanDecimal } from '../util/util.js';
import { readQuantity, strictNumber, toCents } from './input-values.js';
import { mustExist, mustChange } from '../http/http-error.js';
import { MS_PER_DAY } from '../util/time-units.js';
import { sampleIds } from '../db/sample-marks.js';
import { makerAdvice, sameIntervals } from './maintenance-makers.js';

/** Hours, grams and number of the prints of one printer; answered by the index prints_printer_sums alone. */
export const COUNTERS_SQL = 'SELECT COALESCE(SUM(duration_s), 0) AS s, COALESCE(SUM(grams), 0) AS g, COUNT(*) AS n FROM prints WHERE printer_id = ?';
/** For nozzle tasks: prints with abrasive filament count as often as their factor says (columns prints.wear_maint). */
const NOZZLE_COUNTERS_SQL = `SELECT COALESCE(SUM(duration_s * COALESCE(wear_maint, 1)), 0) AS s, COALESCE(SUM(grams * COALESCE(wear_maint, 1)), 0) AS g,
  COALESCE(SUM(COALESCE(wear_maint, 1)), 0) AS n FROM prints WHERE printer_id = ?`;
const NOZZLE_TASK_RE = /düse|hotend|nozzle/i;

// Suggestions (guide values, adapt to the printer's manual).
// key: under it lib/core/maintenance-makers.js holds what the maker says
// kinds: design ('all' | 'closed' | 'open' | 'slinger' | 'h3'); only: 'bambu' = Bambu printers only, 'multicolor' = with AMS or CFS, 'maker' = only where the maker names it
// ('AMS:' in such a title becomes the name of the unit of this printer)
// hms: words in printer messages (de/en) that make this task due; match: recognizes an existing task by its title
const SUGGEST = [
  { key: 'guides', title: 'Führungen reinigen und schmieren (X/Y)', hours: 200, kinds: 'all',
    notes: 'Stangen bzw. Linearschienen säubern, dünn neu fetten/ölen (Carbonstangen nur reinigen).',
    hms: /\bschmier|\bfett|lubric|grease/i, match: /führung|schmier|stangen|schienen/i },
  { key: 'spindle', title: 'Z-Spindeln reinigen und fetten', hours: 1000, days: 180, kinds: 'all', match: /spindel/i },
  { key: 'nozzle', title: 'Düse und Hotend prüfen (Verschleiß, Verstopfung)', hours: 500, kinds: 'all', hms: /verstopf|clog/i, match: /düse|hotend/i },
  { key: 'extruder', title: 'Extruder-Zahnräder reinigen', kg: 10, kinds: 'all', notes: 'Filamentabrieb aus den Zahnrädern bürsten.',
    hms: { test: (s) => /extruder/i.test(s) && /rutsch|schlupf|slip/i.test(s) }, match: /extruder|zahnr/i }, // both words, order does not matter, linear
  { key: 'wiper', title: 'Düsenwischer / Silikonabstreifer tauschen', hours: 300, kinds: 'all', match: /wischer|abstreifer/i },
  { key: 'belt', title: 'Riemenspannung prüfen', days: 90, kinds: 'all', hms: /riemen|belt/i, match: /riemen/i },
  { key: 'plate', title: 'Bauplatte reinigen (Spüli, warmes Wasser)', days: 14, prints: 60, kinds: 'all', match: /bauplatte|druckplatte/i },
  { key: 'fans', title: 'Lüfter und Kühlkörper entstauben', hours: 400, days: 120, kinds: 'all', hms: /lüfter|\bfan\b/i, match: /lüfter/i },
  { key: 'filter', title: 'Aktivkohle-/Kammerfilter tauschen', days: 90, kinds: 'closed', hms: /filter/i, match: /filter/i },
  { key: 'waste', title: 'Abfallschacht / Poop-Rutsche leeren und reinigen', days: 7, kinds: 'all', only: 'multicolor', match: /abfall|poop/i },
  { key: 'desiccant', title: 'AMS: Trockenmittel tauschen oder trocknen', days: 30, kinds: 'all', only: 'multicolor', hms: /trockenmittel|desiccant/i, match: /trockenmittel/i },
  { key: 'tubes', title: 'AMS: PTFE-Schläuche und Zuführung prüfen', hours: 500, kg: 15, kinds: 'all', only: 'multicolor', match: /ptfe|zuführung/i },
  { key: 'cutter', title: 'Filament-Schneidmesser prüfen', prints: 2000, kinds: 'all', only: 'bambu', hms: /schneid|cutter/i, match: /schneid|messer|cutter/i },
  { key: 'docks', title: 'Werkzeugköpfe: Docks und Kontakte reinigen', hours: 300, kinds: 'h3', match: /dock|werkzeugk/i },
  { key: 'sled', title: 'Bett-Schlitten: Räder/Schienen prüfen', hours: 300, kinds: 'slinger', match: /schlitten/i },
  { key: 'electronics', title: 'Elektronik: Steckverbinder prüfen', kinds: 'all', only: 'maker', match: /elektronik|steckverbinder/i },
];
/** The interval columns of a suggestion (the app's guide values). @param {(typeof SUGGEST)[number]} s @returns {Record<string, number|null>} */
const guideIntervals = (s) => ({ every_hours: s.hours ?? null, every_kg: s.kg ?? null, every_prints: s.prints ?? null, every_days: s.days ?? null });
/**
 * A suggestion as it counts for a model: where the maker names an interval, a title or a note, that wins.
 * @param {(typeof SUGGEST)[number]} s suggestion
 * @param {string} model model code
 * @returns {{ title: string, notes: string|null, every: Record<string, number|null> }}
 */
function forModel(s, model) {
  const advice = makerAdvice(model, s.key);
  return { title: advice?.title || s.title, notes: s.notes || null, every: advice?.every || guideIntervals(s) };
}
/**
 * Where the intervals of a stored task come from, and what the maker says about it.
 * @param {Record<string, any>} task stored task
 * @param {string|null} model model code of the printer
 * @returns {{ maker: ReturnType<typeof makerAdvice>, source: 'maker'|'guide'|'own' }}
 */
function originOf(task, model) {
  const title = String(task.title).toLowerCase().replace(/^cfs:/, 'ams:');
  const s = SUGGEST.find((x) => [x.title, makerAdvice(model, x.key)?.title].some((t) => t?.toLowerCase() === title));
  const maker = s ? makerAdvice(model, s.key) : null;
  if (maker?.every && sameIntervals(task, maker.every)) return { maker, source: 'maker' };
  return { maker, source: s && sameIntervals(task, guideIntervals(s)) ? 'guide' : 'own' };
}
// Design per printer model (key = model code in printers.model)
const KIND = {
  A1M: 'slinger', A1: 'slinger', A2L: 'slinger', P1P: 'open', P1S: 'closed', P2S: 'closed', X1C: 'closed', X1E: 'closed', X2D: 'closed',
  H2S: 'closed', H2D: 'closed', H2C: 'closed', H3C: 'h3', P3C: 'h3',
  MK4: 'slinger', MK3: 'slinger', MINI: 'slinger', ENDER: 'slinger', SLINGER: 'slinger', XL: 'open', COREXY: 'open', CORE1: 'closed',
  VORON: 'closed', K1: 'closed', K2: 'closed', K2PLUS: 'closed', K2PRO: 'closed', U1: 'closed', PRO2: 'closed', PRO2PLUS: 'closed', BOX: 'closed',
};
const BAMBU = new Set(['A1M', 'A1', 'A2L', 'P1P', 'P1S', 'P2S', 'X1C', 'X1E', 'X2D', 'H2S', 'H2D', 'H2C', 'H3C', 'P3C']);
// Counter per unit: column `Intervall`, column `Stand beim letzten Erledigen`
const UNITS = [
  { u: 'h', every: 'every_hours', last: 'last_done_hours' },
  { u: 'kg', every: 'every_kg', last: 'last_done_kg' },
  { u: 'n', every: 'every_prints', last: 'last_done_prints' },
];

/** Seconds per hour (print duration is stored in seconds in the database) */
const SECONDS_PER_HOUR = 3600;
/** Grams per kilogram (printed filament is stored in grams in the database) */
const GRAMS_PER_KG = 1000;
/** From this share of the interval, a task counts as due soon */
const SOON_FRACTION = 0.85;
/** This many entries of the done log are shown by the overview per printer */
const LOG_LIMIT = 30;
/** Maximum amount for the costs of a done entry, above it is a typo */
const MAX_COST = 100000;
/** Printers without a model entered are treated like this model (closed Bambu printer) */
const DEFAULT_MODEL = 'H2C';
/** First check for due tasks shortly after start (ms) */
const FIRST_TICK_DELAY_MS = 120000;
/** Interval of the regular checks (ms): every 6 hours */
const TICK_INTERVAL_MS = 6 * 3600000;
/** Tasks of a printer; done_id is the latest log entry: the window "Erledigt" compares it, two devices may book on the same day */
const TASKS_SQL = `SELECT *, (SELECT MAX(id) FROM maint_log WHERE task_id = maint_tasks.id) AS done_id FROM maint_tasks WHERE printer_id = ? AND active = 1 ORDER BY id`;

/**
 * Create, change and mark maintenance tasks as done (check the form, remember the counter reading, log).
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {(table: string, id: number) => object | undefined} deps.getRow
 * @param {(key: string) => void} deps.clearNotify
 * @param {() => string} deps.today  YYYY-MM-DD
 * @param {(printerId: number, title?: string) => { h: number, kg: number, n: number }} deps.counters counters of a printer for this task (hours, kg, count)
 * @returns functions save (create/change a task) and done (mark as done)
 */
function createMaintenanceTasks({ db, HttpError, getRow, clearNotify, today, counters }) {
  /**
   * Form value as a number (comma allowed); empty → null.
   * @param {unknown} value input
   * @param {boolean} [int] round to a whole number
   * @returns {number | null}
   */
  const numOrNull = (value, int = false) => {
    if (value === '' || value == null) return null;
    const n = Number(String(value).replace(',', '.'));
    return int ? Math.round(n) : n;
  };
  /**
   * Whole number for prints and days. "2.000" or "3,650" would be read as 2 and 4, so a point or comma is refused.
   * @param {unknown} value input
   * @returns {number | null}
   */
  const countOrNull = (value) => {
    if (typeof value === 'string' && /[.,]/.test(value)) throw new HttpError(400, 'Drucke und Tage als ganze Zahl ohne Punkt und Komma angeben');
    return numOrNull(value, true);
  };
  /** Hours, kg or pieces as typed in a text field: „1.000“ = 1000; unreadable = NaN (gives the 400 below). */
  const quantityOrNull = (/** @type {unknown} */ value) => (value === '' || value == null ? null : readQuantity(value) ?? NaN);
  // Upper limits per interval (hours, kg, prints, days), above them it is a typo
  const INTERVAL_LIMITS = { h: 100000, kg: 10000, n: 1000000, d: 3650 };
  /**
   * Interval empty or between 0 and the upper limit?
   * @param {number | null} v value
   * @param {number} max upper limit
   * @returns {boolean}
   */
  const inRange = (v, max) => v === null || (v > 0 && v < max);
  /**
   * Check the form → fields of the task (throws 400 with an understandable text).
   * @param {import('./types.js').JsonBody} body form
   * @returns checked fields (title, h, kg, n, d, notes, link, partId, partQty)
   */
  function readTaskForm(body) {
    const title = String(body.title || '').trim();
    if (!title) throw new HttpError(400, 'Aufgabe fehlt');
    const h = quantityOrNull(body.every_hours), kg = quantityOrNull(body.every_kg), n = countOrNull(body.every_prints), d = countOrNull(body.every_days);
    if (!h && !kg && !n && !d) throw new HttpError(400, 'Intervall fehlt: Druckstunden, kg, Drucke und/oder Tage angeben');
    const limits = INTERVAL_LIMITS;
    if (!inRange(h, limits.h) || !inRange(kg, limits.kg) || !inRange(n, limits.n) || !inRange(d, limits.d)) throw new HttpError(400, 'Intervall ungültig');
    const notes = String(body.notes || '').trim() || null;
    const link = String(body.link || '').trim();
    if (link && !/^https?:\/\/[^\s]{3,500}$/i.test(link)) throw new HttpError(400, 'Link mit https:// oder http:// angeben');
    const partId = numOrNull(body.part_id, true) || null, partQty = quantityOrNull(body.part_qty) || null;
    return { title, h, kg, n, d, notes, link, partId, partQty };
  }
  /**
   * Change an existing task.
   * @param {number} id task ID
   * @param {ReturnType<typeof readTaskForm>} form checked fields
   * @returns {object | undefined} saved task
   */
  function updateTask(id, form) {
    const task = mustExist(getRow('maint_tasks', id), 'Nicht gefunden');
    // a newly set interval counts from now on (otherwise it would be due immediately because of the sum since purchase)
    const c = counters(task.printer_id, form.title);
    db.prepare(`UPDATE maint_tasks SET title = ?, every_hours = ?, every_kg = ?, every_prints = ?, every_days = ?, notes = ?,
      last_done_hours = COALESCE(last_done_hours, ?), last_done_kg = COALESCE(last_done_kg, ?), last_done_prints = COALESCE(last_done_prints, ?) WHERE id = ?`)
      .run(form.title, form.h, form.kg, form.n, form.d, form.notes, c.h, c.kg, c.n, id);
    db.prepare('UPDATE maint_tasks SET link = ?, part_id = ?, part_qty = ? WHERE id = ?').run(form.link || null, form.partId, form.partQty, id);
    return getRow('maint_tasks', id);
  }
  /**
   * Create a new task.
   * @param {import('./types.js').JsonBody} body form (printer_id)
   * @param {ReturnType<typeof readTaskForm>} form checked fields
   * @returns {object | undefined} created task
   */
  function createTask(body, form) {
    const printerId = Number(body.printer_id);
    if (!getRow('printers', printerId)) throw new HttpError(400, 'Drucker fehlt');
    const c = counters(printerId, form.title);
    // new task: count from now on (otherwise everything would be due immediately)
    const r = db.prepare(`INSERT INTO maint_tasks (printer_id, title, every_hours, every_kg, every_prints, every_days, notes, last_done_at,
      last_done_hours, last_done_kg, last_done_prints, link, part_id, part_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(printerId, form.title, form.h, form.kg, form.n, form.d, form.notes, today(), c.h, c.kg, c.n, form.link || null, form.partId, form.partQty);
    return getRow('maint_tasks', Number(r.lastInsertRowid));
  }
  /**
   * Save a task: change with an ID, otherwise create.
   * @param {import('./types.js').JsonBody} body form
   * @param {number | null} [id] task ID
   * @returns {object | undefined} saved task
   */
  function save(body, id = null) {
    // a change takes what was not sent from the stored task
    const form = readTaskForm(id ? { ...mustExist(getRow('maint_tasks', id), 'Nicht gefunden'), ...body } : body);
    return id ? updateTask(id, form) : createTask(body, form);
  }
  /**
   * Mark a task as done: remember the counter reading, log with costs, withdraw the message.
   * @param {number} id task ID
   * @param {import('./types.js').JsonBody} body { date?, cost?, note? }
   * @returns {{ ok: true }}
   */
  function done(id, body) {
    const task = mustExist(getRow('maint_tasks', id), 'Nicht gefunden');
    const c = counters(task.printer_id, task.title), at = dayOrToday(body.date, HttpError);
    // done means it has happened: a day still to come would silence the reminder
    if (at > today()) throw new HttpError(400, 'Das Datum liegt in der Zukunft. Trag den Tag ein, an dem du die Wartung erledigt hast.');
    const cost = toCents(strictNumber(body.cost, 'Kosten', { min: 0, max: MAX_COST })); // money amount: `1.234,56` counts with a thousands dot (F9b-04)
    db.prepare('UPDATE maint_tasks SET last_done_at = ?, last_done_hours = ?, last_done_kg = ?, last_done_prints = ?, hms_due = NULL, hms_at = NULL WHERE id = ?')
      .run(at, c.h, c.kg, c.n, id);
    db.prepare('INSERT INTO maint_log (task_id, printer_id, title, done_at, hours, kg, prints, note, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, task.printer_id, task.title, at, c.h, c.kg, c.n, String(body.note || '').trim() || null, cost);
    clearNotify(`maint:${id}`);
    return { ok: true };
  }
  return { save, done };
}

/**
 * Adopt maintenance suggestions per design and turn printer messages (HMS) with a maintenance reference into due tasks.
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {(table: string, id: number) => object | undefined} deps.getRow
 * @param {(kind: string, key: string, message: object) => any} deps.notify
 * @param {() => string} deps.today  YYYY-MM-DD
 * @param {() => boolean} deps.featureOff is the maintenance feature switched off?
 * @param {(body: import('./types.js').JsonBody) => object | undefined} deps.save create a new task (createMaintenanceTasks)
 * @returns functions suggest (adopt suggestions) and fromHms (evaluate a printer message)
 */
function createMaintenanceSuggestions({ db, HttpError, getRow, notify, today, featureOff, save }) {
  /**
   * Model that counts for the suggestions: the entered one, a Bambu default once there is an address or serial number, else none.
   * @param {import('./types.js').DbRow} printer printer
   * @returns {string}
   */
  const modelOf = (printer) => printer.model || (printer.ip || printer.serial ? DEFAULT_MODEL : '');
  /**
   * Does a suggestion fit this printer (design, Bambu only)?
   * @param {(typeof SUGGEST)[number]} suggestion suggestion
   * @param {import('./types.js').DbRow} printer printer
   * @returns {boolean}
   */
  const fits = (suggestion, printer) => {
    // a printer nobody has set up gets the general tasks only, never those of a Bambu printer
    const model = modelOf(printer), kind = KIND[model] || (model ? 'closed' : 'open');
    if (suggestion.only === 'bambu' && !BAMBU.has(model)) return false;
    if (suggestion.only === 'maker') return !!makerAdvice(model, suggestion.key)?.every;
    if (suggestion.only === 'multicolor' && !BAMBU.has(model) && multicolorNameFromModel(model) !== 'CFS') return false;
    return suggestion.kinds === 'all' || suggestion.kinds === kind || (suggestion.kinds === 'closed' && kind === 'h3');
  };
  /**
   * Create a suggestion as a task for a printer.
   * @param {number} printerId printer ID
   * @param {ReturnType<typeof forModel>} suggestion suggestion as it counts for the model
   * @returns {object | undefined} created task
   */
  const addSuggestion = (printerId, suggestion) => save({ printer_id: printerId, title: suggestion.title, notes: suggestion.notes, ...suggestion.every });
  /**
   * Adopt suggestions for a printer (only those that do not exist yet).
   * @param {number} printerId printer ID
   * @returns {{ added: number }}
   */
  function suggest(printerId) {
    const printer = mustExist(getRow('printers', printerId), 'Drucker nicht gefunden');
    const have = db.prepare('SELECT title FROM maint_tasks WHERE printer_id = ? AND active = 1').all(printerId).map((r) => r.title);
    let n = 0;
    for (const s of SUGGEST) {
      if (!fits(s, printer)) continue;
      const fitted = forModel(s, modelOf(printer));
      /** The name of the multicolor unit in a title. @param {string} t @returns {string} */
      const unit = (t) => (multicolorNameFromModel(modelOf(printer)) === 'CFS' ? t.replace(/^AMS:/, 'CFS:') : t);
      const names = [unit(s.title), unit(fitted.title)].map((t) => t.toLowerCase()); // a task from before the maker's title counts too
      if (have.some((t) => names.includes(t.toLowerCase()))) continue;
      addSuggestion(printerId, { ...fitted, title: unit(fitted.title) });
      n++;
    }
    return { added: n };
  }
  /**
   * Printer message (HMS) with a maintenance reference: make the matching task due immediately (if it is missing, create it from the suggestion).
   * @param {number} printerId printer ID
   * @param {string} code HMS code
   * @param {string} text message text
   * @returns {import('./types.js').DbRow | null | undefined} affected task (null = no maintenance message)
   */
  function fromHms(printerId, code, text) {
    if (!text || featureOff()) return null;
    const s = SUGGEST.find((x) => x.hms && x.hms.test(text));
    if (!s) return null;
    const printer = getRow('printers', printerId);
    if (!printer || !printer.active) return null;
    let task = db.prepare('SELECT * FROM maint_tasks WHERE printer_id = ? AND active = 1').all(printerId)
      .find((x) => x.title.toLowerCase() === s.title.toLowerCase() || (s.match && s.match.test(x.title)));
    if (!task && !fits(s, printer)) return null;
    if (!task) task = addSuggestion(printerId, forModel(s, modelOf(printer)));
    if (task.hms_due) return task; // already marked
    db.prepare('UPDATE maint_tasks SET hms_due = ?, hms_at = ? WHERE id = ?').run(`${text} (Code ${code})`, today(), task.id);
    // the message is only a hint; the task is already marked as due
    quietReport(notify, 'maint', `maint:${task.id}`, { title: `🔧 Wartung fällig: ${task.title}`, hash: '#maintenance', text: `${printer.name} meldet: ${text}` });
    return task;
  }
  return { suggest, fromHms };
}

/**
 * One request asks several times (tiles, waiting list, printer tiles): the overview is computed once, until a write or a new day.
 * @param {import('./types.js').Db} db
 * @param {() => string} today
 * @param {() => Array<Record<string, any>>} compute the overview of every printer
 * @returns {(printerId?: number|null) => object[]} list of all printers or of one, a copy of its own for every caller
 */
function keptList(db, today, compute) {
  const current = keptUntilChange(db, today, compute);
  return (printerId = null) => structuredClone(printerId ? current().filter((x) => x.printer.id === printerId) : current());
}

/**
 * Maintenance tasks per printer (intervals, done log, messages, HMS triggers).
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {(res: object, status: number, body: any) => void} deps.send
 * @param {(req: object) => Promise<any>} deps.readBody
 * @param {(table: string, id: number) => object | undefined} deps.getRow
 * @param {(kind: string, key: string, message: object) => any} deps.notify
 * @param {(key: string) => void} deps.clearNotify
 * @param {() => string} deps.today  YYYY-MM-DD
 * @param {() => Record<string, any>} [deps.getSettings]
 * @returns {{ handle: Function, list: () => object[], dueCount: () => number, fromHms: Function }}
 */
export function createMaintenance({ db, HttpError, send, readBody, getRow, notify, clearNotify, today, getSettings = () => ({}) }) {
  /** Is 'Einstellungen › Funktionen › Wartung' explicitly off? Then there are no messages. @returns {boolean} */
  const featureOff = () => !isOn(getSettings(), 'maintenance');
  db.exec(`CREATE TABLE IF NOT EXISTS maint_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, printer_id INTEGER NOT NULL, title TEXT NOT NULL, every_hours REAL, every_days INTEGER,
    last_done_at TEXT, last_done_hours REAL, notes TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  db.exec(`CREATE TABLE IF NOT EXISTS maint_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER, printer_id INTEGER NOT NULL, title TEXT NOT NULL, done_at TEXT NOT NULL, hours REAL, note TEXT)`);
  /**
   * Add the column if it is still missing in an older database.
   * @param {string} table table
   * @param {string} col column name
   * @param {string} type SQL type
   */
  const addCol = (table, col, type) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  addCol('maint_tasks', 'every_kg', 'REAL'); addCol('maint_tasks', 'every_prints', 'INTEGER');
  addCol('maint_tasks', 'last_done_kg', 'REAL'); addCol('maint_tasks', 'last_done_prints', 'INTEGER');
  addCol('maint_tasks', 'hms_due', 'TEXT'); addCol('maint_tasks', 'hms_at', 'TEXT');
  addCol('maint_log', 'kg', 'REAL'); addCol('maint_log', 'prints', 'INTEGER'); addCol('maint_log', 'cost', 'REAL');
  // Instructions (link) and required spare part (from 'Lager › Kleinteile') per task
  addCol('maint_tasks', 'link', 'TEXT'); addCol('maint_tasks', 'part_id', 'INTEGER'); addCol('maint_tasks', 'part_qty', 'REAL');
  /**
   * Required spare part of a task (or null if none is chosen). The table parts is always created by the schema, so a
   * database error is reported instead of silently turning into `no part` (audit run 9, J9-09).
   * @param {import('./types.js').DbRow} task task
   * @returns {import('./types.js').DbRow | null}
   */
  const partOf = (task) => {
    if (!task.part_id) return null;
    return /** @type {import('./types.js').DbRow|undefined} */ (db.prepare('SELECT id, name, unit, stock, min FROM parts WHERE id = ?').get(task.part_id)) || null;
  };

  /**
   * Counters of a printer from the recorded prints: hours, kg, count. A nozzle task counts abrasive prints more.
   * @param {number} printerId printer ID
   * @param {string} [title] title of the task
   * @returns {{ h: number, kg: number, n: number }}
   */
  function counters(printerId, title = '') {
    const r = db.prepare(NOZZLE_TASK_RE.test(title) ? NOZZLE_COUNTERS_SQL : COUNTERS_SQL).get(printerId);
    return { h: (r.s || 0) / SECONDS_PER_HOUR, kg: (r.g || 0) / GRAMS_PER_KG, n: r.n || 0 };
  }
  /**
   * Days between two calendar days (counted at noon so the clock change does not interfere).
   * @param {string} from YYYY-MM-DD
   * @param {string} to YYYY-MM-DD
   * @returns {number}
   */
  const dayDiff = (from, to) => Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / MS_PER_DAY);

  /**
   * State of a task: how much of the interval is used up (0..1+), due from 1 (or by printer message).
   * @param {import('./types.js').DbRow} task task
   * @param {{ h: number, kg: number, n: number }} now current counters of the printer
   * @returns state: since_hours/kg/prints/days, frac (share), due, soon, left (remainder per unit)
   */
  function statusOf(task, now) {
    const since = {}, left = [];
    let frac = 0;
    for (const { u, every, last } of UNITS) {
      const s = task[last] != null ? Math.max(0, now[u] - task[last]) : now[u];
      since[u] = s;
      if (task[every]) { frac = Math.max(frac, s / task[every]); left.push({ unit: u, left: u === 'n' ? task[every] - s : (u === 'kg' ? round3 : round1)(task[every] - s) }); }
    }
    const sinceDays = task.last_done_at ? dayDiff(task.last_done_at, today()) : null;
    if (task.every_days) {
      frac = Math.max(frac, sinceDays === null ? 1 : sinceDays / task.every_days);
      left.push({ unit: 'd', left: sinceDays === null ? 0 : task.every_days - sinceDays });
    }
    const hms = !!task.hms_due;
    return { since_hours: round1(since.h), since_kg: round3(since.kg), since_prints: since.n, since_days: sinceDays,
      frac: hms ? Math.max(1, Math.round(frac * 100) / 100) : Math.round(frac * 100) / 100,
      due: hms || frac >= 1, soon: !hms && frac >= SOON_FRACTION && frac < 1, left };
  }
  /**
   * The calculation behind list(): every active printer.
   * @returns {Array<Record<string, any>>}
   */
  function compute() {
    const printers = withoutEmpty(db, db.prepare('SELECT id, name, model FROM printers WHERE active = 1 ORDER BY id').all());
    return printers.map((p) => {
      const c = counters(p.id), nozzle = counters(p.id, 'Düse');
      const tasks = db.prepare(TASKS_SQL).all(p.id)
        .map((t) => /** @type {import('./types.js').DbRow & ReturnType<typeof statusOf>} task with state */
          ({ ...t, ...statusOf(t, NOZZLE_TASK_RE.test(t.title) ? nozzle : c), ...originOf(t, p.model), part: partOf(t), never_done: !t.done_id, today: today() }))
        .sort((a, b) => b.frac - a.frac);
      const log = db.prepare(`SELECT * FROM maint_log WHERE printer_id = ? ORDER BY done_at DESC, id DESC LIMIT ${LOG_LIMIT}`).all(p.id);
      const cost = db.prepare('SELECT COALESCE(SUM(cost), 0) AS s FROM maint_log WHERE printer_id = ?').get(p.id).s || 0;
      return { printer: p, hours: round1(c.h), kg: round3(c.kg), prints: c.n, tasks, log, due: tasks.filter((t) => t.due).length,
        cost: round2(cost) };
    });
  }
  const list = keptList(db, today, compute);
  /** Number of due tasks across all printers. @returns {number} */
  const dueCount = () => list().reduce((n, x) => n + x.due, 0);
  const { save, done } = createMaintenanceTasks({ db, HttpError, getRow, clearNotify, today, counters });
  const { suggest, fromHms } = createMaintenanceSuggestions({ db, HttpError, getRow, notify, today, featureOff, save });
  const unitTxt = { h: (v) => `${germanDecimal(v)} ${plural(v, 'Druckstunde', 'Druckstunden')}`,
    kg: (v) => `${germanDecimal(v)} kg`, n: (v) => `${v} ${plural(v, 'Druck', 'Drucken')}`,
    d: (v) => `${v} ${plural(v, 'Tag', 'Tagen')}` };
  /** Once a day: report due tasks (once per task until done). @returns {Promise<void>} */
  async function tick() {
    if (featureOff()) return;
    const samples = sampleIds(db, 'printers');
    for (const x of list().filter((/** @type {any} */ entry) => !samples.has(entry.printer.id))) {
      for (const t of x.tasks.filter((y) => y.due && !y.hms_due)) {
        const since = [t.every_hours ? unitTxt.h(t.since_hours) : '', t.every_kg ? unitTxt.kg(t.since_kg) : '',
          t.every_prints ? unitTxt.n(t.since_prints) : '', t.every_days ? unitTxt.d(t.since_days ?? '?') : ''].filter(Boolean).join(' / ');
        const every = [t.every_hours ? `${germanDecimal(t.every_hours)} h` : '', t.every_kg ? `${germanDecimal(t.every_kg)} kg` : '',
          t.every_prints ? `${t.every_prints} ${plural(t.every_prints, 'Druck', 'Drucke')}` : '', t.every_days ? `${t.every_days} ${plural(t.every_days,
              'Tag', 'Tage')}` : ''].filter(Boolean).join(' oder ');
        await notify('maint', `maint:${t.id}`, { title: `🔧 Wartung fällig: ${t.title}`, hash: '#maintenance',
          text: `${x.printer.name}: seit ${since} nicht gemacht (Intervall ${every}).` });
      }
    }
  }
  setTimeout(() => tick().catch(() => {}), FIRST_TICK_DELAY_MS).unref(); // first run shortly after start; the regular run reports errors
  setInterval(() => tick().catch((e) => console.error('Wartung:', errorText(e))), TICK_INTERVAL_MS).unref();

  /**
   * API /api/maintenance/…: list, number due, create, suggestions, change, done, delete.
   * @param {import('./types.js').AppRequest} req request
   * @param {import('./types.js').AppResponse} res response
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} true = answered
   */
  async function handle(req, res, parts) {
    const [resource, sub, action] = parts;
    if (resource !== 'maintenance') return false;
    const m = req.method;
    const id = sub && /^\d+$/.test(sub) ? Number(sub) : null;
    if (m === 'GET' && !sub) return send(res, 200, list()), true;
    if (m === 'GET' && sub === 'due') return send(res, 200, { due: dueCount() }), true;
    if (m === 'POST' && !sub) return send(res, 201, save(await readBody(req))), true;
    if (m === 'POST' && sub === 'suggest') return send(res, 200, suggest(Number((await readBody(req)).printer_id))), true;
    if (m === 'PUT' && id) return send(res, 200, save(await readBody(req), id)), true;
    if (m === 'POST' && id && action === 'done') return send(res, 200, done(id, await readBody(req))), true;
    if (m === 'DELETE' && id) {
      mustChange(db.prepare('UPDATE maint_tasks SET active = 0 WHERE id = ? AND active = 1').run(id), 'Nicht gefunden');
      clearNotify(`maint:${id}`); return send(res, 200, { ok: true }), true;
    }
    if (m === 'DELETE' && sub === 'log' && action && /^\d+$/.test(action)) {
      mustChange(db.prepare('DELETE FROM maint_log WHERE id = ?').run(Number(action)), 'Nicht gefunden'); return send(res, 200, { ok: true }), true;
    }
    return false;
  }
  return { handle, list, dueCount, fromHms };
}
