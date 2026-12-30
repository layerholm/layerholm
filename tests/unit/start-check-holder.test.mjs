// The start warning for scarce filament: a printer with a holder only is not told to fill a multi-colour unit, a spool in another
// printer is neither booked silently nor proposed first as the replacement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStartCheck } from '../../layerholm/lib/printing/print-start-check.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';

/** A filament whose spool is certain: the first one. */
const CERTAIN = [{ best: 1, used_g: 200 }];
/** The check of one job on printer 1; `units` as [id, type, printer]. @param {any[][]} units @returns {{ title: string, text: string }} the warning */
function warning(units, filaments = CERTAIN) {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec(`CREATE TABLE ams_units (id INTEGER PRIMARY KEY, type TEXT, printer_id INTEGER);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, manufacturer TEXT, material TEXT, color TEXT, color_hex TEXT, status TEXT, ams_unit_id INTEGER,
      weight_g REAL, is_sample INTEGER, location TEXT, rest REAL)`);
  units.forEach((u) => db.prepare('INSERT INTO ams_units VALUES (?, ?, ?)').run(...u));
  const add = db.prepare("INSERT INTO spools (id, material, status, ams_unit_id, weight_g, location, rest) VALUES (?, 'PLA', 'opened', ?, 1000, ?, ?)");
  add.run(1, 10, 'Bracket', 20);
  add.run(2, 20, 'P1S AMS', 900); // in the unit of printer 2
  add.run(3, null, 'Regal', 900);
  add.run(4, null, 'Regal', null); // never weighed
  const sent = [];
  /** Row of a table by id. */
  const getRow = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  const check = createStartCheck({ db, getRow, notify: (type, key, msg) => sent.push(msg), suggestFor: () => ({}), effRemaining: (s) => s.rest,
    spoolLabel: (s) => `Rolle ${s.id}`, bambuLive: () => null },
  { formatGrams: (g) => `${g} g`, featOn: (key) => key === 'spool_enough', planFor: () => ({ sug: { filaments } }) });
  db.exec('CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, name TEXT, printer_id INTEGER, ended_at TEXT)');
  db.exec("INSERT INTO printer_jobs VALUES (1, 'Bracket', 1, NULL)");
  check.checkJobStart(1);
  return sent.at(-1);
}

test('a single holder: no multi-colour unit or slot is named', () => {
  const { text } = warning([[10, 'Extern', 1], [20, 'AMS', 2]]);
  assert.doesNotMatch(text, /Mehrfarb|AMS legen|Fach/);
  assert.match(text, /„Spule am Drucker“/);
});

test('with a unit the old hint stays, and the replacement in the other printer comes last', () => {
  const { text } = warning([[10, 'AMS', 1], [20, 'AMS', 2]]);
  assert.match(text, /dem Fach zuordnen/);
  assert.match(text, /Ersatz: Rolle 3 \(Regal\)/);
});

/** A warning for a filament without a certain spool, with these possible spools. @param {any[]} candidates */
const unsure = (candidates) => warning([], [{ best: null, type: 'PLA', used_g: 200, candidates }]);
/** A possible spool on the shelf with this rest. @param {number} rest */
const spool = (rest) => ({ spool_id: 1, label: 'Bambu PLA Weiß', location: 'Regal', remaining_g: rest, away: false });

test('a possible spool with enough left: not scarce, the warning names it like the job card does', () => {
  const msg = unsure([spool(900)]);
  assert.equal(msg.title, '⚠ Bracket: Rolle nicht eindeutig');
  assert.match(msg.text, /Rolle nicht eindeutig \(1 mögliche Rolle, keine passt sicher; am ehesten Bambu PLA Weiß · Regal\)/);
  assert.doesNotMatch(msg.text, /keine passende Rolle/);
});

test('every possible spool too small, or none at all: scarce as before', () => {
  assert.equal(unsure([spool(50)]).title, '⚠ Bracket: Filament wird knapp');
  const none = unsure([]);
  assert.equal(none.title, '⚠ Bracket: Filament wird knapp');
  assert.match(none.text, /keine passende Rolle im Lager gefunden/);
});

test('a spool whose rest nobody knows: one sentence, not urgent, not "scarce"', () => {
  const msg = warning([], [{ best: 4, used_g: 200 }]);
  assert.equal(msg?.title, '⚖ Bracket: Rest unbekannt');
  assert.match(msg.text, /Rolle 4: Den Rest kennt die App nicht\. Ob er reicht, ist offen\./);
  assert.match(msg.text, /Wiege die Rolle/);
  assert.equal(msg.urgent, false);
});
