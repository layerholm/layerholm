// "Weigh with scale" without a chip: the scale (model of its firmware, scale-firmware-model.mjs) against the real server with the real job
// (lib/scale/scale-rest.js, POST /api/scale/pending field rest). Writer and reader together: the model sends only what and when the firmware sends.
// No real scale. Run: node tests/scale-rest-firmware-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { ok, startServer, client, setFeatures, tempDir, TESTS } from './helpers.mjs';
import { createScale, firmwareLogic, runScales } from './scale-firmware-model.mjs';

const clockDir = tempDir('scale-clock-'), clockFile = path.join(clockDir, 'offset');
let offset = 0;
/** Let the server's clock run ahead. @param {number} ms @returns {void} */
const advance = (ms) => { offset += ms; fs.writeFileSync(clockFile, String(offset)); };
const server = await startServer({ env: { LAYERHOLM_TEST_CLOCK_FILE: clockFile }, args: ['--import', pathToFileURL(path.join(TESTS, 'scale-clock-preload.mjs')).href] });
let s = server;
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
const logic = firmwareLogic();
let key = '';

/** Request of the scale with the device key. @param {string} route @param {object} body @param {string} [withKey] @returns {Promise<any>} */
async function post(route, body, withKey = key) {
  const r = await fetch(`${s.B}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': withKey }, body: JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* no JSON */ }
  return { status: r.status, body: json, bytes: Buffer.byteLength(text) };
}
/** A scale. @param {object} [o] version, name @returns {any} */
const scaleOf = (o) => createScale({ logic, post, ...o });
/** Time passes. @param {number} ms @param {...any} scales @returns {Promise<void>} */
const run = (ms, ...scales) => runScales(scales, ms, advance);
/** Job state of the app. @returns {Promise<any>} */
const job = async () => (await call('GET', 'scale/rest')).body.job;
/** Start a job in the app. @param {number} id @param {string} [scale] @returns {Promise<any>} */
const start = (id, scale = 'Waage') => call('POST', 'scale/rest', { spool_id: id, scale });
/** End the job. @returns {Promise<any>} */
const cancel = () => call('POST', 'scale/rest/cancel', {});
/** Switches of Settings › Scale. @param {object} f @returns {Promise<any>} */
const switches = (f) => call('PUT', 'scale/config', f);
/** Remaining weight of a roll. @param {number} id @returns {Promise<number>} */
const remaining = async (id) => (await call('GET', `spools/${id}`)).body.remaining_g;
/** A roll with 200 g empty spool. @returns {Promise<any>} */
const spool = async () => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, status: 'opened',
  remaining_g: 800, tare_g: 200 })).body;
/** End the job and take the rolls off, so the next case starts clean. @param {...any} scales @returns {Promise<void>} */
const reset = async (...scales) => { await cancel(); for (const x of scales) x.lift(); await run(1000, ...scales); };
/** number of the job in the last poll of a scale, 0 = none. @param {any} x @returns {number} */
const lastNr = (x) => x.polls.at(-1)?.body?.rest?.nr || 0;

/** New installation: the scale has never sent a measurement, only asked; chipless weighing must still be possible. @returns {Promise<any>} */
async function firstPoll() {
  const A = await spool(), w = scaleOf();
  ok((await start(A.id)).status === 409, 'vor der ersten Abfrage: keine Waage eingerichtet');
  await run(1000, w);
  ok(w.polls.length === 1 && w.polls[0].status === 200 && w.polls[0].body.wait === null && w.polls[0].body.rest === null,
    `Stufe 2 aus, Lager-Wiegen aus: pending antwortet 200 mit wait und rest null (${JSON.stringify(w.polls[0])})`);
  const info = (await call('GET', 'scale/rest')).body;
  ok(info.scales.length === 1 && info.scales[0].name === 'Waage', 'eine Waage, die nur fragt, ist eingerichtet (ohne Chip schickt sie vorher keine Messung)');
  return A;
}
/** Without chip: with and without job, roll lying before the job, confirm. @param {any} A spool @returns {Promise<void>} */
async function withoutChip(A) {
  const w = scaleOf();
  w.place(850);
  await run(60000, w);
  ok(w.sends.length === 0 && w.state === 6 && lastNr(w) === 0, `ohne Chip, ohne Auftrag: nichts gesendet, „Rolle wählen“ (Zustand ${w.state})`);
  await start(A.id); // the roll is already lying on the scale
  await run(8000, w);
  const sent = w.sends[0];
  ok(w.sends.length === 1 && JSON.stringify(sent.body) === '{"grams":850}' && sent.answer.rest_weigh === true,
    `Rolle liegt schon, dann Auftrag: genau eine Messung nur mit Gewicht (${JSON.stringify(w.sends.map((x) => x.body))})`);
  const a = await job();
  ok(a.state === 'ready' && a.result.net === 650 && w.polls.at(-1).body.rest !== null, 'Ergebnis steht in der App, rest bleibt gesetzt, solange es zum Bestätigen steht');
  await run(30000, w);
  ok(w.sends.length === 1, 'je Auftrag nur einmal gesendet');
  ok(await remaining(A.id) === 800, 'ohne Bestätigen nichts gespeichert');
  await call('POST', 'scale/rest/confirm', { nr: a.result.nr });
  await run(5000, w);
  ok(await remaining(A.id) === 650 && lastNr(w) === 0 && w.sends.length === 1, 'bestätigt: Rest 650 g, danach rest null und keine weitere Messung');
  await reset(w);
  await placedAgain(A, w);
}
/** Roll taken off and placed again while the job is open: a new measurement each time. @param {any} A spool @param {any} w scale @returns {Promise<void>} */
async function placedAgain(A, w) {
  await start(A.id);
  w.place(700);
  await run(12000, w);
  ok(w.sends.length === 2 && (await job()).result.net === 500, 'neu aufgelegt mit Auftrag: neue Messung');
  w.lift();
  await run(1000, w);
  w.place(720);
  await run(12000, w);
  ok(w.sends.length === 3 && (await job()).result.net === 520, 'bei stehendem Ergebnis neu aufgelegt: die neue Messung ersetzt es');
  await reset(w);
}
/** Chip read and sent before the job; chip while the job is known. @param {any} A spool @returns {Promise<void>} */
async function withChip(A) {
  const chip = { uid: '04A1B2C3D4E5F6', url: `http://app/S/${A.id}` }, w = scaleOf();
  w.place(850, chip);
  await run(5000, w);
  ok(w.sends.length === 1 && w.sends[0].answer.rest_weigh === undefined, 'Chip: sofort gesendet, noch ohne Auftrag');
  await start(A.id);
  await run(8000, w);
  await run(30000, w);
  ok(w.sends.length === 2 && w.sends[1].body.url === chip.url && (await job()).state === 'ready', `Chip schon gesendet, dann Auftrag: genau einmal neu (${w.sends.length})`);
  await reset(w);
  await start(A.id);
  w.place(850, chip);
  await run(20000, w);
  ok(w.sends.length === 3 && (await job()).state === 'ready', `Chip bei laufendem Auftrag: nur einmal (${w.sends.length - 2})`);
  await reset(w);
}
/** The job ends between poll and measurement. @param {any} A spool @returns {Promise<void>} */
async function jobEndsBetween(A) {
  const e = scaleOf();
  e.place(850);
  await run(8000, e);
  await start(A.id);
  // the job ends right after the answer to the poll, before the measurement arrives
  const real = e.post;
  /** End the job as soon as the scale has read its number. */
  e.post = async (route, body) => {
    const r = await real(route, body);
    if (route === 'scale/pending' && r.body.rest) await cancel();
    return r;
  };
  await run(8000, e);
  e.post = real;
  const unknown = e.sends.length === 1 && e.sends[0].answer.known === false;
  ok(unknown && e.state === 6, `Auftrag zu Ende zwischen pending und Messung: known false, zurück zu „Rolle wählen“ (${e.state})`);
  await run(30000, e);
  ok(e.sends.length === 1 && lastNr(e) === 0, 'danach keine weitere Messung');
  await start(A.id);
  await run(8000, e);
  ok(e.sends.length === 2 && e.sends[1].answer.rest_weigh === true, 'neuer Auftrag: wieder genau eine Messung');
  await reset(e);
}
/** Two scales: only the one of the job learns about it and sends. @param {any} A spool @returns {Promise<void>} */
async function twoScales(A) {
  const main = scaleOf(), shop = scaleOf({ name: 'Werkstatt' });
  await post('scale', { grams: 1000, scale: 'Werkstatt' });
  await start(A.id, 'Werkstatt');
  main.place(900);
  shop.place(850);
  await run(20000, main, shop);
  ok(main.sends.length === 0 && lastNr(main) === 0 && main.polls.length > 3, 'zwei Waagen: die andere bekommt rest null und sendet nichts');
  ok(shop.sends.length === 1 && lastNr(shop) > 0 && (await job()).result.net === 650, 'zwei Waagen: die gewählte sendet ihr Gewicht');
  await reset(main, shop);
}
/** Level 2 and stock weighing on: wait and rest side by side. @param {any} A spool @returns {Promise<void>} */
async function levelTwo(A) {
  await switches({ level2: true, stock: true });
  const B = await spool(), w = scaleOf();
  await call('POST', 'scale/wait', { spool_id: B.id, place: 'Regal üäö 😀 sehr langer Platz mit Fach' });
  await start(A.id);
  await run(1000, w);
  const p = w.polls.at(-1);
  ok(p.body.wait?.id === B.id && p.body.rest?.nr > 0 && p.bytes <= 512, `Stufe 2: wait und rest zusammen, Antwort passt in den Puffer der Waage (${p.bytes} Byte)`);
  w.place(850);
  await run(12000, w);
  ok(w.sends.length === 1 && (await job()).result.net === 650, 'Stufe 2 an: ohne Chip einmal gesendet, Ergebnis für die Rolle des Auftrags');
  await call('POST', 'scale/wait', { spool_id: null });
  await reset(w);
  await switches({ level2: false, stock: false });
}
/** Firmware 2.7 reads only wait: nothing changes for it; chipless it needs "choose roll" on the scale (level 2). @param {any} A spool @returns {Promise<void>} */
async function oldFirmware(A) {
  const w = scaleOf({ version: '2.7' });
  await start(A.id);
  await run(1000, w);
  ok(w.polls[0].status === 200 && w.polls[0].body.wait === null, '2.7: leere Waage fragt, 200 mit wait null');
  w.place(850);
  await run(20000, w);
  ok(w.sends.length === 0 && w.state === 6, '2.7 ohne Chip: sendet von selbst nichts, zeigt „Rolle wählen“');
  await switches({ level2: true });
  await w.pick(A.id);
  ok(w.sends.length === 1 && (await job()).result.net === 650, '2.7: „Rolle wählen“ mit derselben Rolle liefert das Ergebnis (wie es das Fenster sagt)');
  await switches({ level2: false });
  await reset(w);
  await start(A.id);
  w.place(850, { url: `http://app/S/${A.id}` });
  await run(5000, w);
  ok((await job()).state === 'ready', '2.7 mit Chip und Auftrag: wie bisher');
  await reset(w);
}
/** Job number: new for every job, also after a restart and with a clock set back. @param {any} A spool @returns {Promise<void>} */
async function jobNumbers(A) {
  const seen = [];
  /** Start a job and read its number like the scale. @returns {Promise<void>} */
  const next = async () => { await start(A.id); seen.push((await post('scale/pending', {})).body.rest.nr); await cancel(); };
  await next();
  await next();
  s = await s.restartServer();
  await next();
  advance(-30 * 24 * 3600 * 1000);
  await next();
  advance(30 * 24 * 3600 * 1000);
  ok(seen.every((n, i) => Number.isInteger(n) && n > 0 && n <= 2147483647 && (i === 0 || n > seen[i - 1])),
    `Auftragsnummer je Auftrag neu und größer, auch nach Neustart und zurückgestellter Uhr, passt in 32 Bit (${seen.join(', ')})`);
}
/** The scale reads the number as a signed 32-bit integer: never above, also with a stored number at the limit; two jobs in one second differ. */
async function jobNumberLimit(A) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  /** Start a job and read its number like the scale. @returns {Promise<number>} */
  const next = async () => { await start(A.id); const nr = (await post('scale/pending', {})).body.rest.nr; await cancel(); return nr; };
  const one = await next(), two = await next();
  ok(two === one + 1 || two > one, `zwei Aufträge direkt nacheinander haben verschiedene Nummern (${one}, ${two})`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'scale_job_nr'").run('2147483647');
  const top = await next();
  ok(Number.isInteger(top) && top >= 1 && top <= 2147483647 && (top | 0) === top, `gemerkte Nummer an der Grenze: die nächste passt weiter in 32 Bit (${top})`);
  db.close();
}
/** rest ends with the job: deadline, old result, switch. @param {any} A spool @returns {Promise<void>} */
async function restEnds(A) {
  /** rest of a poll right now. @returns {Promise<any>} */
  const rest = async () => (await post('scale/pending', {})).body.rest;
  await start(A.id);
  ok(await rest() !== null, 'wartender Auftrag: rest gesetzt');
  advance(121000);
  ok(await rest() === null, 'Frist vorbei: rest null');
  await start(A.id);
  await post('scale', { grams: 850 });
  advance(9 * 60000);
  ok(await rest() !== null, 'Ergebnis zum Bestätigen: rest gesetzt');
  advance(2 * 60000);
  ok(await rest() === null, 'Ergebnis zu alt: rest null');
  await cancel();
}
/** A poll every 2 to 3 seconds stays below the limit of the device key; the limit itself still applies. @returns {Promise<void>} */
async function throttle() {
  advance(120000);
  const w = scaleOf();
  w.place(850);
  await run(10 * 60000, w);
  ok(w.polls.length > 200 && w.polls.every((p) => p.status === 200), `10 Minuten mit ruhiger Rolle: ${w.polls.length} Abfragen, keine gedrosselt`);
  let denied = 0;
  for (let i = 0; i < 200; i += 1) { advance(2000); if ((await post('scale/pending', {})).status !== 200) denied += 1; }
  ok(denied === 0, `alle 2 s eine Abfrage: keine gedrosselt (${denied})`);
  advance(120000);
  let limited = false;
  for (let i = 0; i < 130; i += 1) limited = (await post('scale/pending', {})).status === 429 || limited;
  ok(limited, 'Gegenprobe: mehr als 120 in einer Minute bekommen weiter 429');
  advance(120000);
}
/** All switches off, wrong key, scale feature off: as strict as before. @param {any} A spool @returns {Promise<void>} */
async function closed(A) {
  ok((await post('scale/pending', {}, 'f'.repeat(24))).status === 401, 'falscher Schlüssel: 401');
  ok((await post('scale/recent', {})).status === 401, 'Rest wiegen an, Stufe 2 aus: die übrigen Stufe-2-Wege bleiben zu');
  await switches({ rest: false });
  const w = scaleOf();
  await run(1000, w);
  ok(w.polls[0].status === 401 && w.polls.length === 1, 'alles aus: pending wie bisher 401, die Waage pausiert');
  await switches({ level2: true });
  const two = await post('scale/pending', {});
  ok(two.status === 200 && two.body.rest === null && two.body.wait === null, 'nur Stufe 2: 200, rest null');
  await switches({ level2: false, rest: true });
  await start(A.id);
  await setFeatures(call, { scale: false });
  ok((await post('scale/pending', {})).status === 404, 'Funktion Waage aus: 404, auch mit Auftrag');
  await setFeatures(call, { scale: true, nfc: true });
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { scale: true, nfc: true });
  key = (await call('GET', 'scale/config')).body.key;
  const A = await firstPoll();
  await withoutChip(A);
  await call('PUT', `spools/${A.id}`, { remaining_g: 800 });
  await withChip(A);
  await jobEndsBetween(A);
  await twoScales(A);
  await levelTwo(A);
  await oldFirmware(A);
  await jobNumbers(A);
  await jobNumberLimit(A);
  await restEnds(A);
  await throttle();
  await closed(A);
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally {
  await s.stop();
  fs.rmSync(clockDir, { recursive: true, force: true });
}
