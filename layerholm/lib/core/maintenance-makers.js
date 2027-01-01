// What the printer makers say about maintenance, per model code (printers.model). Every value was read on 30.12.2026 in the help article
// named at its model. A task without `every` only links the article: the app then keeps its own guide value. Nothing is guessed.
// Bambu Lab is missing on purpose: its wiki refuses automated reading, so no value could be checked.

const PRUSA_ARTICLES = 'https://help.prusa3d.com/article/';

/** Do not grease the threaded Z rods (stated for MK3, MK4 and MINI). */
const DRY_SPINDLE = Object.freeze({ title: 'Z-Spindeln reinigen (nicht schmieren)', note: 'Prusa: Die Z-Spindeln nicht schmieren.' });
const EVERY_200_HOURS = Object.freeze({ every_hours: 200 });
/** Every three months: the shorter end of what Prusa names for linear rails. */
const RAIL_DAYS = 90;
/** Print hours after which the XL's threaded Z rods get grease. */
const XL_SPINDLE_HOURS = 500;
const ELECTRONICS_HOURS = 600;
const ELECTRONICS = Object.freeze({ every: { every_hours: ELECTRONICS_HOURS }, note: 'Prusa: alle 600 bis 800 Druckstunden.' });
const XL_GENERAL = Object.freeze({ every: EVERY_200_HOURS, note: 'Prusa: Wartung alle 200 bis 300 Druckstunden.' });

/** Per model: article and, per suggestion key of lib/core/maintenance.js, what the article says.
 * @type {Record<string, { article: string, tasks: Record<string, { every?: Record<string, number>, title?: string, note?: string }> }>} */
const MAKERS = {
  MK4: { article: 'regular-printer-maintenance-mk4-s-mk3-9-s_419000', tasks: {
    guides: { every: EVERY_200_HOURS }, belt: { every: EVERY_200_HOURS }, extruder: { every: EVERY_200_HOURS },
    electronics: ELECTRONICS, spindle: DRY_SPINDLE, fans: {}, nozzle: {}, plate: {} } },
  CORE1: { article: 'regular-printer-maintenance-core-one_829710', tasks: {
    guides: { every: { ...EVERY_200_HOURS, every_days: RAIL_DAYS }, note: 'Prusa: Rundstangen alle 200 Druckstunden, Linearschiene alle 3 bis 6 Monate.' },
    belt: { every: EVERY_200_HOURS }, extruder: { every: EVERY_200_HOURS }, electronics: ELECTRONICS, fans: {}, nozzle: {}, plate: {} } },
  XL: { article: 'regular-printer-maintenance-xl_401237', tasks: {
    guides: { every: { every_days: RAIL_DAYS }, note: 'Prusa: Linearschienen alle 3 bis 6 Monate, mit dem Schienen-Set.' },
    spindle: { every: { every_hours: XL_SPINDLE_HOURS } }, belt: XL_GENERAL, extruder: XL_GENERAL, electronics: ELECTRONICS, fans: {}, nozzle: {}, plate: {} } },
  MINI: { article: 'regular-maintenance-mini-mini_133222', tasks: {
    guides: { every: EVERY_200_HOURS }, spindle: DRY_SPINDLE, extruder: {}, fans: {}, nozzle: {}, plate: {} } },
  MK3: { article: 'i3-printer-regular-maintenance_2072', tasks: {
    electronics: ELECTRONICS, spindle: DRY_SPINDLE, guides: {}, belt: {}, extruder: {}, fans: {}, plate: {} } },
};

/** The four interval columns of a task; what the maker does not name stays empty. */
const INTERVALS = ['every_hours', 'every_kg', 'every_prints', 'every_days'];

/**
 * The maker's word on one suggestion for a printer model.
 * @param {string|null|undefined} model model code of the printer
 * @param {string} key key of the suggestion
 * @returns {{ name: string, url: string, title?: string, note?: string, every: Record<string, number|null>|null } | null}
 */
export function makerAdvice(model, key) {
  const maker = MAKERS[String(model || '')], task = maker?.tasks[key];
  if (!task) return null;
  const named = task.every, every = named ? Object.fromEntries(INTERVALS.map((column) => [column, named[column] ?? null])) : null;
  return { name: 'Prusa', url: PRUSA_ARTICLES + maker.article, title: task.title, note: task.note, every };
}

/**
 * Do the intervals of a task equal these values?
 * @param {Record<string, any>} task stored task
 * @param {Record<string, any>} every interval columns
 * @returns {boolean}
 */
export const sameIntervals = (task, every) => INTERVALS.every((column) => (task[column] ?? null) === (every[column] ?? null));
