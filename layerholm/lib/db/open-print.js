// Which prints count in a success or failure rate. A print whose outcome is still open (booked, nobody saw the end, not rated yet) counts
// nowhere as succeeded and nowhere as failed: it is "noch nicht bewertet". A print marked as test print or deliberately aborted (prints.mark,
// lib/printing/print-rating.js) counts in no rate, streak, badge or time factor either. Consumption, costs and print time count both.
// Every place that computes success goes through these conditions.

/**
 * SQL condition "this print's outcome is still open". open_outcome = 1 marks an imported print without a printer job.
 * @param {string} prints name or alias of the prints table in the query
 * @returns {string}
 */
export const openOutcomeSql = (prints) => `(${prints}.review = 1 AND (${prints}.open_outcome = 1
  OR EXISTS (SELECT 1 FROM printer_jobs j WHERE j.print_id = ${prints}.id AND j.state = 'UNKNOWN')))`;

/** SQL condition "marked out of the rates". An open outcome stays "noch nicht bewertet", so the two counts never overlap. @param {string} prints */
export const markedSql = (prints) => `(${prints}.mark IS NOT NULL AND NOT ${openOutcomeSql(prints)})`;

/** SQL condition "this print may enter a success or failure rate". @param {string} prints table name or alias @returns {string} */
export const ratedSql = (prints) => `(NOT ${openOutcomeSql(prints)} AND ${prints}.mark IS NULL)`;

/** SQL condition "this print failed": an open outcome is no failure. @param {string} prints table name or alias @returns {string} */
export const failedSql = (prints) => `(COALESCE(${prints}.success, 0) = 0 AND ${ratedSql(prints)})`;

/** SQL condition "this print succeeded". @param {string} prints table name or alias @returns {string} */
export const succeededSql = (prints) => `(${prints}.success = 1 AND ${ratedSql(prints)})`;

/** SQL condition "this print produced its parts", marked or not: what a project plan counts as printed. @param {string} prints @returns {string} */
export const printedSql = (prints) => `(${prints}.success = 1 AND NOT ${openOutcomeSql(prints)})`;

/** SQL condition "this print broke off", marked or not: it used only a part of its filament. @param {string} prints @returns {string} */
export const brokenOffSql = (prints) => `(COALESCE(${prints}.success, 0) = 0 AND NOT ${openOutcomeSql(prints)})`;

/** SQL condition "booked without a gram and nobody has said that this is right". A running print (review = 2) is not finished yet. */
export const noGramsSql = (/** @type {string} */ prints) => `(COALESCE(${prints}.grams, 0) <= 0 AND ${prints}.no_grams_ok = 0 AND ${prints}.review <> 2)`;
