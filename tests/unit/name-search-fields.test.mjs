// The name search reaches every place where a person's name can sit; replacing it in a print job does not make the app book the print again.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createNameSearch, REPLACEMENT } from '../../layerholm/lib/util/name-search.js';
import { createJobResume, sameJobName } from '../../layerholm/lib/printing/job-resume.js';
import { HttpError } from './http-fakes.mjs';

/** Name search over a small database. @returns {{ db: DatabaseSync, search: ReturnType<typeof createNameSearch> }} */
function environment() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE prints (id INTEGER PRIMARY KEY, name TEXT NOT NULL, date TEXT, person TEXT, notes TEXT, fail_reason TEXT, file_name TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, name TEXT, created_at TEXT, hints TEXT, file TEXT);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, color TEXT, lent_to TEXT, notes TEXT, extra TEXT, location TEXT);
    CREATE TABLE trash (id INTEGER PRIMARY KEY, created_at TEXT, label TEXT, data TEXT);
    INSERT INTO prints VALUES (1, 'Vase für Erika', '2026-12-01', NULL, NULL, NULL, 'vase-erika.3mf'), (2, 'Erika', '2026-12-02', 'Erika', NULL, NULL, NULL);
    INSERT INTO planned_prints VALUES (1, 'Schale', '2026-12-01', '[{"pct":50,"text":"Erika anrufen"}]', 'abc-schale-erika.3mf');
    INSERT INTO spools VALUES (1, 'Rot', NULL, NULL, '{"owner":"Erika"}', 'Regal Erika');
    INSERT INTO trash VALUES (1, '2026-12-01', 'Projekt', '{"rows":{"projects":[{"name":"für Erika"}]}}')`);
  const transaction = (/** @type {() => void} */ fn) => fn();
  return { db, search: createNameSearch({ db, HttpError, transaction, readBody: async () => ({}), send: () => {} }) };
}

test('print names are searched and replaced, also when they are only the name (required column)', () => {
  const { db, search } = environment();
  const r = search.search('erika');
  assert.deepEqual(r.fields.find((f) => f.title === 'Druck: Name').count, 2);
  assert.equal(r.fields.find((f) => f.title === 'Warteschlange: Hinweise').hits[0].label, 'Schale');
  assert.equal(r.fields.find((f) => f.title === 'Druck: Name').hits[0].label, '01.12.2026', 'a day as read by people, not as stored');
  search.remove({ q: 'Erika', confirmation: 'ENTFERNEN' });
  assert.deepEqual(db.prepare('SELECT name FROM prints ORDER BY id').all().map((p) => p.name), [`Vase für ${REPLACEMENT}`, REPLACEMENT]);
});

test('JSON fields: only text values change, the JSON stays readable', () => {
  const { db, search } = environment();
  search.remove({ q: 'Erika', confirmation: 'ENTFERNEN' });
  assert.deepEqual(JSON.parse(String(db.prepare('SELECT hints FROM planned_prints').get().hints)), [{ pct: 50, text: `${REPLACEMENT} anrufen` }]);
  assert.deepEqual(JSON.parse(String(db.prepare('SELECT extra FROM spools').get().extra)), { owner: REPLACEMENT });
});

test('file names, linked places and the trash are shown and never changed', () => {
  const { db, search } = environment();
  const shown = search.search('erika').fields.filter((f) => f.shown).map((f) => f.title);
  assert.deepEqual(shown.sort(), ['Druck: Dateiname', 'Papierkorb: Inhalt', 'Rolle: Lagerort', 'Warteschlange: Dateiname']);
  search.remove({ q: 'Erika', confirmation: 'ENTFERNEN' });
  assert.equal(db.prepare('SELECT file_name FROM prints WHERE id = 1').get().file_name, 'vase-erika.3mf');
  assert.equal(db.prepare('SELECT location FROM spools').get().location, 'Regal Erika');
  assert.equal(search.search('erika').fields.filter((f) => !f.shown).length, 0);
});

test('a removed name in a job name stands for any text, other names stay different', () => {
  assert.ok(sameJobName(`Vase ${REPLACEMENT}`, 'Vase Erika'));
  assert.ok(sameJobName('[Kunde] (2)', 'Erika (2)'));
  assert.ok(!sameJobName('Vase für [entfernt]', 'Schale für Erika'));
  assert.ok(!sameJobName('Vase', 'Vase 2'));
});

/** A printer job database and the lookup of the reported job. @param {string} state @param {string|null} ended */
function resume(state, ended) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, task_key TEXT, name TEXT, plate INTEGER, state TEXT, percent REAL,
    started_at TEXT, ended_at TEXT, seen_at TEXT, print_id INTEGER)`);
  const now = new Date().toISOString();
  db.prepare("INSERT INTO printer_jobs VALUES (1, 1, ?, ?, NULL, ?, 100, ?, ?, ?, 7)")
    .run(ended ? 't5' : 'n1', `Vase ${REPLACEMENT}`, state, now, ended, now);
  const jobs = createJobResume({ db, ACTIVE: new Set(['RUNNING']), jobEvent: () => {}, applyBackupSplit: () => {}, sendUnseen: async () => {}, withdrawMessage: () => {} });
  /** The job the report belongs to. @param {string|null} taskId */
  const find = (taskId) => jobs.find({ state: ended ? 'FINISH' : 'RUNNING', taskId, prefix: '', name: 'Vase Erika', plate: null, percent: 100,
    print: {}, raw: {}, runtime: { pid: 1, lastSeen: {} } }, (/** @type {string} */ key) => db.prepare('SELECT * FROM printer_jobs WHERE task_key = ?').get(key));
  return { db, find };
}

test('the finished job the printer still names is found again after the name was removed: no second job', () => {
  const { db, find } = resume('FINISH', new Date().toISOString());
  assert.equal(find('5')?.id, 1);
  assert.equal(db.prepare('SELECT task_key FROM printer_jobs').get().task_key, 't5');
});

test('an open job without a number is found again after the name was removed', () => {
  assert.equal(resume('RUNNING', null).find(null)?.id, 1);
});
