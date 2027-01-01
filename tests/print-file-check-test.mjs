// The card can still hold an older print file of the same name: the app books only a file that fits the running print (remaining time and layers).
// A Bambu stand-in through the real adapter and the real server, every spool worked out by hand. The judging itself: tests/unit/print-file-check.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { ok, waitUntil } from './helpers.mjs';
import { slotWorld, must, rows, load, rest, job, restart, close } from './spool-slot-world.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

const WAIT_MS = 45000, ONLY_OTHER = 'Auf dem Drucker liegt nur eine andere Datei mit diesem Namen';
const w = await slotWorld({ env: { LH_FAST_T0: String(Date.now()) } });
const [spool] = await load(w, [[{ rest: 1000 }]]);
let no = 0;

/** G-code of a plate: the remaining minutes at every tenth, as the slicer writes them. @param {number} minutes @param {number} layers */
const gcode = (minutes, layers) => [`; total layer number: ${layers}`,
  ...Array.from({ length: 11 }, (_, i) => `M73 P${i * 10} R${Math.round(minutes * (1 - i / 10))}`)].join('\n');
/** Put a print file on the card. @param {string} name @param {{ g: number, minutes: number, layers: number, day?: number, folder?: string }} spec */
function put(name, { g, minutes, layers, day = 2 }) {
  const slice = `<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="${minutes * 60}"/>`
    + `<filament id="1" type="PLA" color="#FF0000" used_g="${g}"/></plate></config>`;
  const data = zipFiles([['Metadata/slice_info.config', slice], ['Metadata/plate_1.gcode', gcode(minutes, layers)]]);
  w.card.push({ name: `${name}.gcode.3mf`, data, when: `Jan 0${day} 03:04` });
}
/** The printer starts a print; extra = further fields of its message. @param {string} name @param {object} extra @param {number} [percent] */
function run(name, extra, percent = 0) {
  Object.assign(w.printer, { state: 'RUNNING', percent, task: w.printer.task + 1, name, tray: 0, stage: 0, extra });
}
/** Grams of the booked print of the current job, null = not booked. @returns {number|null} */
const booked = () => (job(w)?.print_id ? rows(w, 'SELECT SUM(grams) AS g FROM print_items WHERE print_id = ?', job(w).print_id)[0].g : null);
/** Wait and compare what is booked. @param {string} title @param {number} grams */
async function books(title, grams) {
  await waitUntil(() => booked() !== null, WAIT_MS);
  ok(booked() === grams, `${title}: gebucht ${booked()}, erwartet ${grams} (${job(w)?.file_error || job(w)?.file_name})`);
}
/** Wait for the note that there is only another file. @param {string} title */
async function refused(title) {
  await waitUntil(() => job(w)?.file_error?.startsWith(ONLY_OTHER) || booked() !== null, WAIT_MS);
  ok(booked() === null && !!job(w)?.file_error?.startsWith(ONLY_OTHER), `${title}: gebucht ${booked()}, ${job(w)?.file_error}`);
  const kept = fs.readdirSync(path.join(w.app.data, 'printfiles')).filter((f) => f.startsWith(w.printer.name));
  ok(!job(w)?.file_name && !kept.length, `${title}: verworfene Datei bleibt liegen ${kept}`);
}
/** One scenario with its own print name; afterwards the print ends and the card is empty. @param {string} title @param {(name: string) => Promise<void>} body */
async function scenario(title, body) {
  const name = `probe-${no += 1}`;
  w.card.length = 0;
  try { await body(name); } catch (e) { ok(false, `${title}: ${e.message}`); }
  Object.assign(w.printer, { state: 'FINISH', percent: 100, extra: {} });
  await waitUntil(() => !job(w) || job(w).ended_at, WAIT_MS);
  Object.assign(w.printer, { state: 'IDLE', tray: 255 });
}
const real = { g: 40, minutes: 49, layers: 200 }, old = { g: 4, minutes: 33, layers: 90 };
const says = { mc_remaining_time: 49, total_layer_num: 200, spd_lvl: 2 };

// first: the app keeps every field a printer ever sent, this printer has sent none yet
await scenario('Drucker ohne Angaben', async (name) => {
  put(name, old);
  run(name, {});
  await books('Ohne Angaben bucht die App wie bisher', 4);
});
await scenario('Nur die alte Datei da', async (name) => {
  put(name, old);
  run(name, says);
  await refused('Nur die alte Datei da');
  const listed = (await must(w, 'GET', 'printer/jobs')).find((j) => j.name === name);
  ok(listed?.spool_id === spool, `ohne Datei ist die gemeldete Rolle vorgewählt: ${listed?.spool_id}`);
  ok(listed?.auto_reasons.some((r) => r.text.startsWith(ONLY_OTHER)), `Karte nennt den Grund: ${JSON.stringify(listed?.auto_reasons)}`);
});
await scenario('Richtige Datei kommt erst nach dem Start', async (name) => {
  put(name, old);
  run(name, says);
  await refused('Vor dem Eintreffen');
  w.card.length = 0; // same name on the printer: the new file replaces the old one
  put(name, { ...real, day: 3 });
  await books('Richtige Datei kommt erst nach dem Start', 40);
});
await scenario('Richtige Datei wird beim Start noch gesendet', async (name) => {
  put(name, real);
  const [sent] = w.card, all = sent.data;
  sent.data = all.subarray(0, all.length - 60); // the directory at the end of the ZIP is not there yet
  run(name, says);
  await waitUntil(() => job(w)?.file_error || booked() !== null, WAIT_MS);
  ok(booked() === null && !job(w).file_name && /noch nicht vollständig/.test(job(w).file_error), `halbe Datei: ${booked()}, ${job(w).file_name}, ${job(w).file_error}`);
  sent.data = all;
  await books('Richtige Datei wird beim Start noch gesendet', 40);
});
await scenario('Richtige Datei in anderem Ordner, anders geschrieben', async (name) => {
  put(name, { ...old, day: 5 });
  put(name, real);
  const right = w.card.pop();
  w.fake.folders['/model'].push({ ...right, name: `${name.toUpperCase().replace('-', '_')}.3mf` });
  run(name, says);
  await books('Anderer Ordner, andere Schreibweise und Endung', 40);
  w.fake.folders['/model'].length = 0;
});
await scenario('Neuere falsche, ältere richtige Datei', async (name) => {
  put(name, { g: 18, minutes: 229, layers: 700, day: 5 });
  put(name, real);
  w.card[1].name = `${name}_2.gcode.3mf`;
  run(name, says);
  await books('Die nächste passende Datei zählt', 40);
});
await scenario('Alte, aber richtige Datei', async (name) => {
  put(name, { ...real, day: 1 });
  run(name, says);
  await books('Alte, aber richtige Datei', 40);
});
await scenario('Altwerte vom Druck davor', async (name) => {
  put(name, old);
  run(name, { mc_remaining_time: 0, total_layer_num: 90, spd_lvl: 2 }, 100);
  await waitUntil(() => !!job(w)?.file_name, WAIT_MS);
  await new Promise((resolve) => setTimeout(resolve, 2000)); // nothing may happen while the old values stand: the time itself is the test
  ok(booked() === null && !!job(w)?.file_name, `Altwerte: noch nichts entschieden (gebucht ${booked()}, ${job(w)?.file_name})`);
  Object.assign(w.printer, { percent: 0, extra: says });
  await refused('Altwerte, dann die echten Werte');
});
await scenario('Neustart mitten im Druck', async (name) => {
  put(name, old);
  run(name, { mc_remaining_time: 0, total_layer_num: 0, spd_lvl: 2 });
  await waitUntil(() => !!job(w)?.file_name, WAIT_MS);
  await restart(w);
  Object.assign(w.printer, { percent: 40, extra: { ...says, mc_remaining_time: 29 } });
  await refused('Neustart mitten im Druck');
});
await scenario('Tempo leise, richtige Datei', async (name) => {
  put(name, real);
  run(name, { ...says, mc_remaining_time: 80, spd_lvl: 1 }, 10);
  await books('Leise: die Restzeit zählt nicht', 40);
});
await scenario('Tempo leise, falsche Datei', async (name) => {
  put(name, old);
  run(name, { ...says, spd_lvl: 1 }, 10);
  await refused('Leise: die Schichtzahl zählt');
});
await scenario('Drucker ohne Restzeit, falsche Datei', async (name) => {
  put(name, old);
  run(name, { total_layer_num: 200 }, 5);
  await refused('Ohne Restzeit: die Schichtzahl zählt');
});
ok(rest(w, [spool])[0] === 1000 - 40 * 6 - 4, `Rest der Rolle ${rest(w, [spool])[0]}`);
await close(w);
