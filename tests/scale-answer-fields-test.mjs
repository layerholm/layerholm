// The scale firmware and the app agree on field names: every field the firmware reads out of an answer (scale/firmware/layerholm-scale.yaml) exists in a
// real answer of that route. The fields are collected from the firmware source, so a renamed field on either side turns this red.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import './offline.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const firmware = fs.readFileSync(path.join(ROOT, 'scale', 'firmware', 'layerholm-scale.yaml'), 'utf8');
/** Field names of earlier app versions, which the firmware still accepts: it says so in a comment on the line. */
const OLDER = new Set([...firmware.matchAll(/older apps: (\w+)/g)].map((m) => m[1]));

/**
 * Paths the firmware reads in one block that parses an answer: `r["a"]` → a, a variable made from `r["p"]` → p.b, an entry of a list → p[].b.
 * @param {string} block source of the block, from parse_json on
 * @returns {Set<string>}
 */
function readsOf(block) {
  const names = new Map([['r', '']]), lists = new Map(), reads = new Set();
  for (const line of block.split('\n')) {
    const loop = /for \(JsonObject (\w+) : (\w+)\)/.exec(line);
    if (loop && lists.has(loop[2])) names.set(loop[1], `${lists.get(loop[2])}[].`);
    for (const m of line.matchAll(/\b(\w+)\["(\w+)"\]/g)) if (names.has(m[1])) reads.add(names.get(m[1]) + m[2]);
    const object = /JsonObject (\w+) = (\w+)\["(\w+)"\]/.exec(line), list = /JsonArray (\w+) = (\w+)\["(\w+)"\]/.exec(line);
    if (object && names.has(object[2])) names.set(object[1], `${names.get(object[2])}${object[3]}.`);
    if (list && names.has(list[2])) lists.set(list[1], names.get(list[2]) + list[3]);
  }
  return new Set([...reads].filter((r) => !OLDER.has(r)));
}

/** Every key path of a value. @param {any} value @param {Set<string>} into @param {string} [at] */
function pathsOf(value, into, at = '') {
  if (Array.isArray(value)) for (const entry of value) pathsOf(entry, into, `${at}[]`);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const here = at ? `${at}.${k}` : k;
      into.add(here);
      pathsOf(v, into, here);
    }
  }
}

const blocks = firmware.split('json::parse_json').slice(1).map(readsOf);
// source guard: reader of a contract. The fields the firmware reads are taken from its YAML; this fails if the three answers are no longer found
ok(blocks.length === 3, `die Firmware liest drei Antworten (${blocks.length})`);
const [measure, selection, poll] = blocks;

const printer = await startFakeMoonraker('scale');
printer.progress = 0.4;
const s = await startServer();
const call = client(s.H);
try {
  ok((await call('POST', 'auth/setup', { name: 'waage', password: crypto.randomBytes(9).toString('hex') })).status === 200, 'Konto angelegt');
  await setFeatures(call, { scale: true });
  await call('PUT', 'scale/config', { level2: true, stock: true });
  const key = (await call('GET', 'scale/config')).body.key;
  const got = { measure: new Set(), selection: new Set(), poll: new Set() };
  /** Ask like the scale does and collect the fields of the answer. @param {keyof typeof got} kind @param {string} route @param {object} body */
  const ask = async (kind, route, body) => {
    const r = await fetch(`${s.B}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key }, body: JSON.stringify(body) });
    const answer = await r.json();
    ok(r.status === 200, `${route} → ${r.status} ${r.status === 200 ? '' : JSON.stringify(answer)}`);
    pathsOf(answer, got[kind]);
    return answer;
  };
  /** Create an opened spool. @param {object} fields @returns {Promise<any>} */
  const spool = async (fields) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', color_hex: '#ffffff', weight_g: 1000,
    status: 'opened', remaining_g: 800, ...fields })).body;
  const known = await spool({ tare_g: 200 });
  const bare = await spool({ manufacturer: 'Zzz Exotisch', material: 'PLA', color: 'Pink' }); // empty weight unknown: the app suggests some
  const machine = await addFakePrinter(call, 'Voron Waage', printer);
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  const unit = db.prepare('INSERT INTO ams_units (printer_id, name) VALUES (?, ?)').run(machine.id, 'AMS').lastInsertRowid;
  db.prepare('UPDATE spools SET ams_unit_id = ?, cap_no = 3 WHERE id = ?').run(unit, known.id);
  db.close();

  await spool({ color: 'Neu', status: 'new', remaining_g: 1000 }); // full: a roll with less counts as opened
  await ask('selection', 'scale/recent', {});
  for (let i = 0; i < 10; i++) await spool({ color: `Farbe ${i}` });
  await ask('selection', 'scale/recent', {});
  const first = await ask('measure', 'scale', { grams: 900, spool_id: known.id });
  await ask('measure', `scale/${first.id}/book`, {});
  await ask('measure', 'scale', { grams: 850, spool_id: known.id }); // with the previous weighing
  await ask('measure', 'scale', { grams: 700, spool_id: bare.id });
  await call('POST', 'scale/wait', { spool_id: known.id, place: 'Regal 1' });
  await ask('poll', 'scale/pending', {});
  await ask('measure', 'scale', { grams: 600, spool_id: bare.id }); // another roll while the app waits: the answer names the job
  await ask('measure', 'scale', { grams: 820, spool_id: known.id }); // the roll the app waits for
  const job = await call('POST', 'scale/rest', { spool_id: known.id });
  ok(job.status === 200, `Auftrag „mit Waage wiegen“ angelegt ${job.status === 200 ? '' : `${job.status} ${JSON.stringify(job.body)}`}`);
  await ask('poll', 'scale/pending', {});
  await ask('measure', 'scale', { grams: 800 }); // the job „weigh with scale“ takes a weight without chip

  for (const [kind, reads] of Object.entries({ measure, selection, poll })) {
    const missing = [...reads].filter((r) => !got[/** @type {keyof typeof got} */ (kind)].has(r));
    // source guard: contract of firmware and server. The answers come from the running server, the field names from the firmware, which cannot run here
    ok(reads.size >= 4 && !missing.length, `${kind}: alle ${reads.size} gelesenen Felder kommen in den Antworten vor${missing.length ? ` – fehlen: ${missing.join(', ')}` : ''}`);
  }
} catch (err) {
  ok(false, `error: ${/** @type {Error} */ (err).stack}`);
} finally {
  printer.srv.close();
  await s.stop();
}
