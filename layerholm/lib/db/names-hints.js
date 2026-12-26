// More › Status: note on old tables, columns and settings that the names migration or the rollback set aside
// (lib/db/names-migration.js, lib/db/names-steps.js, lib/db/names-aside.js).
import { namesAsideList } from './names-migration.js';
import { asideColumns, asideSettings } from './names-aside.js';
import { BEFORE_DAYS } from './names-before.js';
import { plural } from '../util/util.js';

/** The command that deletes set-aside tables, columns and settings (the app is stopped meanwhile) */
const DROP_COMMAND = 'node lib/db/names-rollback.js --drop-aside --data <Datenordner>';

/**
 * Instructions for columns and settings: what happened, what you do, and that the app does not delete them itself.
 * @param {string} what `The column "…"` or `The setting "…"` (the German text shown to the user)
 * @param {string} at Day it was set aside (YYYY-MM-DD)
 * @param {string} kept What is still there
 * @returns {string}
 */
function asideText(what, at, kept) {
  return `${what} liegt seit ${at} beiseite: Alter und neuer Name standen nebeneinander (nach einem Rückweg und einem erneuten Update). ${kept} `
    + `Prüfe, ob du etwas daraus brauchst, und lösche sie danach (App anhalten): ${DROP_COMMAND}. Die App löscht sie nicht selbst.`;
}

/**
 * Status line for each set-aside table, column and setting, until the operator has checked and deleted it.
 * @param {import('../core/core.js').StatusAddFn} add Append a line (group, name, state, text)
 * @param {import('../core/types.js').Db} db Database
 * @returns {void}
 */
export function statusNamesHints(add, db) {
  for (const e of namesAsideList(db)) {
    add('Daten', `Alter Bestand beiseite: ${e.table}`, 'warn', `${e.rows} ${plural(e.rows, 'Zeile', 'Zeilen')} aus der Zeit nach einem Rückweg ${plural(e.rows,
        'liegt in', 'liegen in')} der Tabelle „${e.to}“ (seit ${e.at}). `
      + `Die App liest sie nicht mehr. Übernimm, was du brauchst, und lösche sie danach (App anhalten): ${DROP_COMMAND}. `
      + `Sonst löscht die App sie ${BEFORE_DAYS} Tage nach dem Beiseitelegen von selbst.`);
  }
  for (const c of asideColumns(db)) {
    if (c.kind !== 'column') continue;
    const what = `Die Spalte „${c.table}.${c.name}“`;
    add('Daten', `Alte Spalte beiseite: ${c.table}.${c.was}`, 'warn', asideText(what, c.at, 'Ihre Werte sind noch da, die App liest sie nicht.'));
  }
  for (const s of asideSettings(db)) {
    add('Daten', `Alte Einstellung beiseite: ${s.was}`, 'warn', asideText(`Die Einstellung „${s.name}“`, s.at, 'Ihr Wert ist noch da, die App liest ihn nicht.'));
  }
}
