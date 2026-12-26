// A print whose outcome is still open (booked, nobody saw the end, not rated yet) counts nowhere as succeeded and nowhere as failed:
// it is "noch nicht bewertet". Consumption, costs and print time count it. Every place that computes success goes through these conditions.

/**
 * SQL condition "this print's outcome is still open". open_outcome = 1 marks an imported print without a printer job.
 * @param {string} prints name or alias of the prints table in the query
 * @returns {string}
 */
export const openOutcomeSql = (prints) => `(${prints}.review = 1 AND (${prints}.open_outcome = 1
  OR EXISTS (SELECT 1 FROM printer_jobs j WHERE j.print_id = ${prints}.id AND j.state = 'UNKNOWN')))`;

/** SQL condition "this print may enter a success or failure rate". @param {string} prints table name or alias @returns {string} */
export const ratedSql = (prints) => `NOT ${openOutcomeSql(prints)}`;

/** SQL condition "this print failed": an open outcome is no failure. @param {string} prints table name or alias @returns {string} */
export const failedSql = (prints) => `(COALESCE(${prints}.success, 0) = 0 AND ${ratedSql(prints)})`;

/** SQL condition "this print succeeded". @param {string} prints table name or alias @returns {string} */
export const succeededSql = (prints) => `(${prints}.success = 1 AND ${ratedSql(prints)})`;
