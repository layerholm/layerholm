// Unit tests: a printer nobody has set up must not pose as an H2C (head of the card, AMS page; f13n-2, f13n-4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { iconHtml } from './browser-source.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const ctx = vm.createContext({ iconHtml, esc: (s) => String(s), feat: () => false, terms: (t) => t, printerRefreshAmsK: Boolean, legacyValue: (_, v) => v,
  jumpLinkHtml: (label) => `<a>${label}</a>`, printerStatusHtml: () => '', lvIsBambu: () => true, byRole: (admin) => admin,
  store: { get: (_, d) => d, set: Boolean }, document: { addEventListener: Boolean } });
for (const f of ['terms.js', 'printer-drawings.js', 'settings-printer.js', 'ams-graphic.js']) vm.runInContext(fs.readFileSync(path.join(PUBLIC, f), 'utf8'), ctx, { filename: f });
/** Run code in the browser context. @param {string} code @returns {any} */
const browser = (code) => vm.runInContext(code, ctx);

test('printed signs on an own clip can be deleted like all others (handbook chapter labels)', async () => {
  const printed = { own: [{ code: 'E-1', printed_at: '2026-12-01', location: null }] };
  let body = '';
  Object.assign(ctx, { ROUTES: {}, fmtDate: (d) => d, $: () => null, $$: () => [], api: async (_, path) => (path === 'caps/info' ? { caps: [] } : printed),
    formOpenModal: (o) => { body = o.body; }, fail: (e) => { throw e; } });
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'labels.js'), 'utf8'), ctx, { filename: 'labels.js' });
  await browser("labelsManageLabels('compartment')");
  assert.match(body, /E-1.*Eigener Clip/s);
});

test('head of the card: no model name and no AMS without address, serial number or model', () => {
  const fresh = JSON.stringify({ id: 1, name: 'Neu', iface: 'bambu', active: 1 });
  assert.equal(browser(`prnSetTypeText(${fresh})`), 'noch nicht eingerichtet');
  assert.doesNotMatch(browser(`prnSetFoldHeadHtml(${fresh}, [])`), /H2C|AMS/);
  assert.match(browser('prnSetTypeText({ iface: "bambu", ip: "10.0.0.5" })'), /^H2C · /);
  assert.match(browser('prnSetTypeText({ iface: "prusalink", model: "MK4" })'), /MK4.* · PrusaLink/);
});

test('AMS page of a printer that is not set up: the sentence has one verb', () => {
  const html = browser('lvLiveAmsHtml({ enabled: true, status: "off", ams: [], configured: false, printer: { id: 1 } }, [], null)');
  assert.match(html, /Trag die Angaben unter <a>[^<]+<\/a> ein\./);
  assert.doesNotMatch(html, /eintragen/);
});

test('p14d N4: a printer that is not reachable says when the slots appear', () => {
  /** AMS box of a set up printer in this status. @param {string} status @returns {string} */
  const live = (status) => browser(`lvLiveAmsHtml({ enabled: true, status: "${status}", ams: [], configured: true, printer: { id: 1 } }, [], null)`);
  assert.match(live('error'), /Die Fächer erscheinen hier, sobald die App den Drucker erreicht\./);
  assert.doesNotMatch(live('connected'), /Die Fächer erscheinen/);
});

test('p14d N13: the user dialog explains every role and shows the minimum password length at the field', () => {
  Object.assign(ctx, { isAdmin: Boolean, ICON: {}, feat: Boolean });
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'auth-ui.js'), 'utf8'), ctx, { filename: 'auth-ui.js' });
  const html = browser('authUserDialogBodyHtml({ roles: { admin: "Admin", workshop: "Werkstatt", view: "Nur ansehen" } }, null)');
  assert.match(html, /Mindestens 8 Zeichen\.<\/small><\/label>/);
  for (const shown of ['Admin', 'Werkstatt', 'Nur ansehen']) assert.match(html, new RegExp(`<b>${shown}</b> [^<]+\\.`));
});

test('AMS page of an unreachable printer with units in the app shows their slots instead of contradicting the head line', () => {
  Object.assign(ctx, { amsSlotName: (u, slot) => `${u.name} · Fach ${slot}`, stockRemainingInfo: () => null, stockSpoolTitle: (s) => s.color });
  const units = JSON.stringify([{ id: 1, name: 'AMS A', slot_list: [{ slot: 1, spool: { color: 'Rot' } }, { slot: 2, spool: null }] }]);
  const html = browser(`lvLiveAmsHtml({ enabled: true, status: "error", ams: [], configured: true, printer: { id: 1 } }, ${units}, null)`);
  assert.match(html, /erreicht den Drucker gerade nicht\. In der App steht:/);
  assert.match(html, /AMS A · Fach 1: Rot<\/button>/);
  assert.doesNotMatch(html, /Die Fächer erscheinen/);
});
