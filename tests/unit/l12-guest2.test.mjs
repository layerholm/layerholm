// Correction round l12-guest2 (guests, wishes, gateway): print wishes at the gateway (l12d2-1), state "Dateien" in the sync answer (l12-4),
// texts and display of the guest pages (l12d2-7, -8, -13, G1, G3). Every claim has a counter-check in the same test.
// The project fixes (l12d2-2, -3) are checked by tests/wish-flow-test.mjs against the running app.
// The guest pages (l12d2-7, -13, G1, G3) are clicked and measured in tests/ui-measure-l12-edge-test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stub, page } from './gateway-stubs.mjs';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { RequestError, createSync } from '../../layerholm/gateway/lib/sync.js';
import { PROTOCOL_LATEST } from '../../layerholm/gateway/lib/protocol.js';
import { createGatewayClient, createGatewayCollector } from '../../layerholm/lib/gateway/gateway-client.js';
import { createFeaturesSend } from '../../layerholm/lib/gateway/gateway-features.js';
import { iconHtml } from './browser-source.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** Source text of a file of the app. @param {string} rel @returns {string} */
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const T0 = 1_800_000_000;

/** Clock of the check. @returns {number} */
function nowSec() { return T0; }
/** Placeholder: does nothing. @returns {void} */
function noop() { /* nothing to do */ }
/** Placeholder: returns null. @returns {null} */
function nul() { return null; }
/** Placeholder: returns an empty list. @returns {any[]} */
function empty() { return []; }
/** Placeholder: waits for nothing. @returns {Promise<void>} */
async function nothing() { /* nothing to do */ }
/** Placeholder for the shortcut to the page: just a jump target. @returns {string} */
function target() { return '#x'; }

/** Gateway in memory with a guest. */
function layout() {
  const db = openDb(':memory:');
  const commands = createCommands({ db, nowSec });
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('k-anna', 7, 'Anna', 'anna', 'x', T0);
  return { db, commands, w: createWishes({ db, nowSec }), anna: { kid: 'k-anna', name: 'Anna' } };
}
/** Report features. @param {any} commands @param {Record<string, any>} f @param {string} id */
const report = (commands, f, id) => commands.runCommand({ command_id: `${id}-abcdefghij`, kind: 'features_set', pickup: false, catalog: false, ...f });

test('l12d2-1: meldet die App „Druckwünsche aus“, nimmt die Pforte keinen neuen Wunsch an; ohne Meldung oder bei „an“ geht es wie bisher', () => {
  const s = layout();
  assert.ok(s.w.createWish(s.anna, { title: 'Vase' }).ref, 'ohne Meldung der App (ältere App, neue Pforte): angenommen');
  report(s.commands, { wishes: false }, 'off');
  assert.throws(() => s.w.createWish(s.anna, { title: 'Dose' }), (e) => e instanceof RequestError && e.status === 503 && /keine Druckwünsche/.test(e.message));
  assert.equal(s.w.options().wishes_on, false, 'das Formular erfährt es');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 1, 'es gibt keinen stillen Wunsch, den die App nie zeigt');
  report(s.commands, { wishes: true }, 'on');
  assert.ok(s.w.createWish(s.anna, { title: 'Dose' }).ref, 'wieder an: angenommen');
  assert.equal(s.w.options().wishes_on, true);
  report(s.commands, {}, 'old');
  assert.ok(s.w.createWish(s.anna, { title: 'Rolle' }).ref, 'eine ältere App meldet „wishes“ nicht: der letzte Stand bleibt');
  assert.throws(() => report(s.commands, { wishes: 'yes' }, 'broken'), (e) => e instanceof RequestError && e.status === 400);
});

/**
 * Sender of the functions with a gateway stub that collects the messages.
 * @param {any[]} sent collected messages
 * @param {(() => boolean)|undefined} wishesOn state of the print wishes feature (without: like a caller before this change)
 * @returns {ReturnType<typeof createFeaturesSend>}
 */
function featureSender(sent, wishesOn) {
  /** Collect command to the gateway. @param {string} _kind @param {any} f @returns {Promise<void>} */
  async function post(_kind, f) { sent.push(f); }
  /** Statement stub. @returns {{ run: () => object }} */
  function statement() { return { run: Object }; }
  const db = /** @type {any} */ ({ prepare: statement });
  return createFeaturesSend({ db, client: () => ({ runCommand: post }), pickupOn: () => false, catalogOn: () => false, wishesOn });
}

test('l12d2-1: die App meldet ihren Stand „Druckwünsche“ an die Pforte und meldet neu, wenn er sich ändert', async () => {
  const sent = /** @type {any[]} */ ([]);
  let wishes = false;
  const features = featureSender(sent, () => wishes);
  await features.dispatch();
  assert.equal(sent[0].wishes, false);
  assert.equal(await features.dispatch(), false, 'unverändert: nichts neu senden');
  wishes = true;
  await features.dispatch();
  assert.equal(sent[1].wishes, true);
  await featureSender(sent, undefined).dispatch();
  assert.equal(sent[2].wishes, true, 'ohne Angabe gilt „an“ (Aufrufer ohne die neue Zeile)');
});

test('l12-4: die Pforte nennt in ihrer Antwort auf die Abfrage, ob sie Dateien annimmt; die App liest es und die Oberfläche zeigt es', async () => {
  const db = openDb(':memory:');
  /** Answer of the gateway to the app's query. @param {boolean} files GATEWAY_FILES @returns {Record<string, any>} */
  const answer = (files) => /** @type {any} */ (createSync({ db, config: { eventPage: 100, files, dataFolder: '', appDataDirs: [] }, keyVersion: 1,
    nowSec }).events(new URL('http://x/sync/events')));
  assert.equal(answer(true).files_on, true);
  assert.equal(answer(false).files_on, false, 'Gegenprobe: GATEWAY_FILES aus');
  /** Client whose gateway sends this body. @param {object} body @returns {ReturnType<typeof createGatewayClient>} */
  const client = (body) => createGatewayClient({ address: 'http://127.0.0.1:3101', key: Buffer.alloc(32, 1),
    fetchFn: /** @type {any} */ (async () => new Response(JSON.stringify(body))) });
  const base = { protocol: PROTOCOL_LATEST, events: [], until_seq: 0, open: 0 };
  assert.equal((await client({ ...base, files_on: false }).events(0)).files_on, false);
  assert.equal((await client({ ...base, files_on: 'yes' }).events(0)).files_on, null, 'kein Wahrheitswert: unbekannt');
  assert.equal((await client(base).events(0)).files_on, null, 'ältere Pforte: unbekannt');
  const { client: c } = stub([page([], { files_on: true }), page([], {})]);
  const collector = createGatewayCollector({ client: c, handleEvent: nothing });
  await collector.once();
  assert.equal(collector.status().filesOn, true);
  await collector.once();
  assert.equal(collector.status().filesOn, null, 'nach einer Antwort ohne Angabe wieder unbekannt');
});

/** Guest page in a vm. @param {Record<string, boolean>} features @returns {any} */
function guestsPage(features) {
  /** Is the feature on? @param {string} k @returns {boolean} */
  function feat(k) { return Boolean(features[k]); }
  const ctx = vm.createContext({ iconHtml, esc: String, ROUTES: {}, state: { settings: {} }, jumpTarget: target, $: nul, $$: empty, feat, legacyValue: (_, v) => v });
  vm.runInContext(read('public/gateway-guests.js'), ctx);
  return ctx;
}

test('l12-4: Gäste-Seite zeigt den Zustand „Dateien“ der Pforte statt nur eines Hinweises', () => {
  const g = guestsPage({ guest_gateway_files: true });
  const off = g.guestAdminFilesNoteHtml({ gateway_files: false });
  assert.match(off, /Dateien sind im Gast-Zugang noch aus/);
  assert.doesNotMatch(off, /<details[^>]* open/, 'Anleitung zugeklappt, die Überschrift sagt, dass Dateien aus sind');
  assert.match(off, /GATEWAY_FILES=1/);
  const an = g.guestAdminFilesNoteHtml({ gateway_files: true });
  assert.match(an, /nimmt Dateien von Gästen an/);
  assert.doesNotMatch(an, /GATEWAY_FILES/, 'Gegenprobe: nimmt sie an, braucht es keine Anleitung');
  const unknownState = g.guestAdminFilesNoteHtml({ gateway_files: null });
  assert.doesNotMatch(unknownState, /<details[^>]* open/);
  assert.match(unknownState, /GATEWAY_FILES=1/, 'ältere Pforte: Anleitung zugeklappt wie bisher');
  assert.equal(guestsPage({}).guestAdminFilesNoteHtml({ gateway_files: false }), '', 'Funktion „Modelle der Gäste“ aus: nichts');
});

test('l12d2-1: Gäste-Seite sagt klar, wenn Druckwünsche aus sind, und die Pforte einzuschalten bringt sie mit', async () => {
  assert.match(guestsPage({}).guestAdminWishesOffHtml(), /Druckwünsche sind aus[\s\S]*guest-admin-wishes-on/);
  assert.equal(guestsPage({ wishes: true }).guestAdminWishesOffHtml(), '', 'Gegenprobe: an, kein Hinweis');
  const saved = /** @type {any[]} */ ([]);
  /** Dependencies of a function: only itself. @param {string} k @returns {Record<string, boolean>} */
  function featWithDependent(k) { return { [k]: true }; }
  /** Remember saving the settings. @param {string} _m @param {string} _p @param {any} body @returns {Promise<object>} */
  async function api(_m, _p, body) { saved.push(body.ui.features); return {}; }
  const stubs = { esc: String, ROUTES: {}, state: { settings: {} }, $: nul, $$: empty, feat: nul, applyFeatures: noop, toast: noop, featSwitchSet: noop,
    routerSetTitle: noop, isAdmin: nul, view: {}, guestAdminPage: nothing, jumpTarget: target, featWithDependent, api };
  const ctx = vm.createContext(stubs);
  vm.runInContext(read('public/gateway-guests.js'), ctx);
  const html = ctx.guestAdminWithoutGatewayHtml({ enabled: false });
  assert.match(html, /guest-admin-on/);
  vm.runInContext("guestAdminFeaturesOn(['guest_gateway', 'wishes'], 'x')", ctx);
  await new Promise((done) => setTimeout(done, 0));
  assert.deepEqual({ ...saved[0] }, { guest_gateway: true, wishes: true });
});

test('l12d2-8: Termin in der Wunschkarte sagt, wer vorgeschlagen und wer bestätigt hat', () => {
  const ctx = vm.createContext({ iconHtml });
  vm.runInContext(read('public/gateway-pickup.js'), ctx);
  const text = ctx.pickupAppointmentState;
  assert.equal(text({ appointment_by: 'guest', appointment_state: 'confirmed' }), 'vom Gast vorgeschlagen, von dir bestätigt');
  assert.equal(text({ appointment_by: 'workshop', appointment_state: 'confirmed' }), 'von dir vorgeschlagen, vom Gast bestätigt');
  assert.equal(text({ appointment_by: 'guest', appointment_state: 'proposed' }), 'vom Gast vorgeschlagen');
  assert.doesNotMatch(text({ appointment_by: 'guest', appointment_state: 'confirmed' }), /bestätigt vom Gast/, 'Gegenprobe: der alte Satz fehlt');
});

test('p14d N5: the guests page starts with the invitation, the file instructions come below it, closed', () => {
  const g = guestsPage({ guest_gateway_files: true });
  g.inviteLoginUrl = () => '';
  const html = g.guestAdminAreaHtml({ guests: [], access: {}, platform: 'Linux',
    status: { connected: true, guest_address: 'https://guest.example', gateway_files: false, self_test: { separation: 'ok', permission_system: true } } });
  const at = html.indexOf('Gast einladen');
  assert.ok(at >= 0 && at < html.indexOf('guest-admin-files-hint'), 'Einladung steht über dem Technikblock');
  assert.ok(at < html.indexOf('emergency-area'), 'Einladung steht über dem Notfall-Block');
});

test('pickup: an agreed appointment stays deletable while the pieces are printed again', () => {
  const ctx = vm.createContext({ iconHtml, esc: String, fmtDate: String, feat: () => true, isAdmin: () => true });
  vm.runInContext(read('public/gateway-pickup.js'), ctx);
  const wish = { id: 7, gateway_ref: 'g', status: 'accepted', appointment_day: '2027-01-05', appointment_by: 'guest', appointment_state: 'confirmed' };
  const html = ctx.pickupHtml(wish);
  assert.match(html, /data-pickup-appointment-remove="7"/);
  assert.doesNotMatch(html, /data-pickup-ready|data-pickup-suggestion/, 'nothing the server refuses before the wish is printed');
  assert.doesNotMatch(ctx.pickupHtml({ ...wish, appointment_state: 'proposed' }), /data-pickup-confirm/);
  assert.equal(ctx.pickupHtml({ ...wish, appointment_day: null }), '');
});
