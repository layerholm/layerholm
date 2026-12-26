// Imprint and privacy policy for guests who are also customers (setting guest_customers), and the privacy notice of the gateway.
// Checks: payload only when on, gateway rejects texts that are too long, shows text only when on and only as text, placeholder notice of the app, sentences in the notice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { payload } from '../../layerholm/lib/gateway/gateway-settings.js';
import { legalText, LEGAL_TEXT_MAX } from '../../layerholm/lib/billing/legal-texts.js';
import { backupMonths } from '../../layerholm/lib/core/retention.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { legalTextsRead, LEGAL_MAX as GATEWAY_LEGAL_MAX } from '../../layerholm/gateway/lib/legal-texts.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { source, cut, guestPluralSource } from './browser-source.mjs';

/** File of the gateway as text. @param {string} p @returns {string} */
const gatewaySource = (p) => fs.readFileSync(new URL(`../../layerholm/gateway/public/${p}`, import.meta.url), 'utf8');

/** Gateway in memory with commands. @returns {{ db: any, override: (extra: object) => any }} */
function gateway() {
  const db = openDb(':memory:');
  const b = createCommands({ db, nowSec: () => 1_800_000_000 });
  let n = 0;
  /** Command settings_set with a fresh ID. @param {object} extra Fields @returns {any} */
  const send = (extra) => b.runCommand({ command_id: `recht-${String(++n).padStart(8, '0')}`, kind: 'settings_set', ...extra });
  return { db, override: send };
}

test('Nutzlast: Texte gehen nur mit „an“ hinaus, „aus“ meldet nur guests_are_customers false', () => {
  const out = payload({ guest_customers: 0, guest_imprint: 'Impressum X', guest_privacy_policy: 'Erklärung Y' });
  assert.equal(out.guests_are_customers, false);
  assert.ok(!('imprint' in out) && !('privacy_policy' in out), 'aus: keine Texte');
  const enabled = payload({ guest_customers: 1, guest_imprint: 'Impressum X\r\nZeile 2', guest_privacy_policy: 'Erklärung Y' });
  assert.equal(enabled.guests_are_customers, true);
  assert.equal(enabled.imprint, 'Impressum X\nZeile 2');
  assert.equal(enabled.privacy_policy, 'Erklärung Y');
  assert.equal(payload({ guest_customers: 1 }).imprint, '', 'an ohne Text: leer');
  assert.equal(payload({ backup_months: 13 }).backup_months, 13);
  assert.ok(!('backup_months' in payload({})));
});

test('App: Text bleibt mit Zeilenumbrüchen, Steuerzeichen fallen weg, zu lang wird abgelehnt', () => {
  assert.equal(legalText('a\r\nb\u0000c\n\n'), 'a\nb c');
  assert.throws(() => legalText('x'.repeat(LEGAL_TEXT_MAX + 1)), /zu lang/);
  assert.throws(() => legalText({}), /Ungültig/);
  for (const z of ['\u0085', '\u009f', '\u2028', '\u2029', '\u202e', '\u2066', '\u2069']) assert.equal(legalText(`a${z}b`), 'a b', `U+${z.codePointAt(0)} fällt weg`);
  assert.equal(legalText('Ä ö ß – „x“ \u00a0 ok'), 'Ä ö ß – „x“ \u00a0 ok', 'Gegenprobe: gewöhnliche Zeichen bleiben');
  assert.equal(LEGAL_TEXT_MAX, GATEWAY_LEGAL_MAX, 'App und Pforte rechnen mit derselben Grenze');
});

test('Sicherungsdauer: Vorgabe rund 13 Monate, kürzere und längere Stufen folgen', () => {
  assert.equal(backupMonths({}), 13);
  assert.equal(backupMonths({ backup_levels: { local: { daily: 7, weekly: 4, monthly: 3, yearly: 0 }, nas: { daily: 7, weekly: 4, monthly: 3, yearly: 0 },
    complete: { daily: 2, weekly: 2, monthly: 3, yearly: 0 } } }), 4);
  assert.equal(backupMonths({ backup_levels: { nas: { daily: 7, weekly: 4, monthly: 12, yearly: 3 } } }), 36);
});

test('Pforte: Schalter aus zeigt nichts, an zeigt die Texte, aus löscht sie wieder (Gegenprobe: alte App ohne Feld ändert nichts)', () => {
  const { db, override: send } = gateway();
  assert.deepEqual(legalTextsRead(db), { customers: false, imprint: '', privacy_statement: '' });
  send({ guests_are_customers: true, imprint: '<b>Muster</b>\nZeile 2', privacy_policy: 'Erklärung' });
  const on = legalTextsRead(db);
  assert.equal(on.customers, true);
  assert.equal(on.imprint, '<b>Muster</b>\nZeile 2', 'als Text gespeichert, nicht verändert');
  send({ workshop: 'Nur Name' });
  assert.equal(legalTextsRead(db).imprint, '<b>Muster</b>\nZeile 2', 'ohne Feld bleibt alles');
  send({ guests_are_customers: false });
  assert.deepEqual(legalTextsRead(db), { customers: false, imprint: '', privacy_statement: '' });
  send({ guests_are_customers: true });
  assert.equal(legalTextsRead(db).imprint, '', 'nach „aus“ sind die Texte gelöscht');
});

test('Pforte: zu lange Texte, Nicht-Text, Steuerzeichen und Texte ohne Schalter sind ein 400', () => {
  const { db, override: send } = gateway();
  assert.throws(() => send({ guests_are_customers: true, imprint: 'x'.repeat(GATEWAY_LEGAL_MAX + 1) }), /zu lang/);
  assert.throws(() => send({ guests_are_customers: true, imprint: 5 }), /ungültig/);
  assert.throws(() => send({ guests_are_customers: true, privacy_policy: 'a\u0000b' }), /Steuerzeichen/);
  for (const z of ['\u0085', '\u009f', '\u2028', '\u2029', '\u202a', '\u202e', '\u2066', '\u2069']) {
    assert.throws(() => send({ guests_are_customers: true, imprint: `a${z}b` }), /Steuerzeichen/, `U+${z.codePointAt(0)?.toString(16)}`);
  }
  send({ guests_are_customers: true, imprint: 'Ä ö ß – „x“\u00a0ok\tTab' }); // counter-check: ordinary characters pass
  assert.throws(() => send({ imprint: 'ohne Schalter' }), /guests_are_customers/);
  assert.throws(() => send({ guests_are_customers: 'yes' }), /guests_are_customers/);
  send({ guests_are_customers: true, imprint: 'x'.repeat(GATEWAY_LEGAL_MAX) });
  assert.equal(legalTextsRead(db).imprint.length, GATEWAY_LEGAL_MAX, 'genau an der Grenze geht');
});

test('Pforte: Sicherungsdauer wird gemerkt, unsinnige Werte sind ein 400', () => {
  const { override: send } = gateway();
  send({ backup_months: 13 });
  assert.throws(() => send({ backup_months: 0 }), /sicherung_monate/);
  assert.throws(() => send({ backup_months: 100000 }), /sicherung_monate/);
});

/** Mock element with children and text. @param {string} tag @returns {any} */
function el(tag) {
  /** @type {any} */
  const e = { tag, textContent: '', className: '', href: '', children: [], attr: {},
    /** Append children. @param {...any} k */
    append(...k) { this.children.push(...k); },
    /** Set attribute. @param {string} n @param {string} v */
    setAttribute(n, v) { this.attr[n] = v; } };
  return e;
}
/** Entire text of a fake element. @param {any} e @returns {string} */
const text = (e) => [e.textContent, ...e.children.map(text)].join(' ');

/** Load the privacy script of the gateway in a mock UI. @returns {any} */
function privacyScript() {
  const ctx = vm.createContext({ document: { createElement: el } });
  vm.runInContext(guestPluralSource(), ctx);
  vm.runInContext(`${gatewaySource('privacy-text.js')}\nthis.privacyFull = privacyFull; this.privacyFooter = privacyFooter; this.privacyWithFooter = privacyWithFooter;`, ctx);
  return ctx;
}

test('Datenschutzhinweis der Pforte: IP 7 Tage, Löschliste, Sicherungen, Dienste dazwischen, Selbstlöschung', () => {
  const ctx = privacyScript();
  const target = el('div');
  ctx.privacyFull(target, {});
  const t = text(target);
  assert.match(t, /Schutz der Anmeldung\. Die Pforte löscht die volle Adresse nach 7 Tagen/);
  assert.match(t, /Löschliste[\s\S]*nur eine Nummer und einen verschlüsselten Abdruck deines Namens/);
  assert.match(t, /Zurückspielen einer Sicherung holt gelöschte Gäste und ihre Daten nicht zurück/);
  assert.match(t, /Sicherungen bleiben bis zu rund 13 Monate, die Kopie auf dem NAS eingeschlossen/);
  assert.match(t, /Reverse-Proxy[\s\S]*DynDNS-Anbieter[\s\S]*nicht deine[\s\S]*Zertifizierungsstelle[\s\S]*Let's Encrypt[\s\S]*öffentlich protokolliert/);
  assert.match(t, /löscht die Werkstatt alles von dir: Konto, Sitzungen, Einladungen, alle Wünsche \(auch angenommene\) mit Nachrichten, Links, Antworten, /);
  assert.match(t, /Terminen und Abholung, Fotos, Dateien/);
  assert.match(t, /Druckaufträge, die die Werkstatt schon gedruckt hat, bleiben in ihrer eigenen Übersicht ohne deinen Namen und ohne deine Dateien/);
  assert.match(t, /noch nicht gedruckte Aufträge in der Warteschlange, Protokollzeilen mit deinem Namen/);
  assert.match(t, /Steht dein Name auf einer Rechnung, bleibt er dort/);
  assert.match(t, /Meldungen, die sie schon verschickt hat[\s\S]*nicht zurückholen/);
  const withValue = el('div');
  ctx.privacyFull(withValue, { ip_days: 3, backup_months: 4 });
  assert.match(text(withValue), /nach 3 Tagen/);
  const long = el('div');
  ctx.privacyFull(long, { ip_days: 30 });
  assert.match(text(long), /volle Adresse nach 7 Tagen/, 'mehr als 7 Tage gibt es nicht');
  assert.match(text(withValue), /rund 4 Monate/);
  assert.doesNotMatch(text(withValue), /rund 13 Monate/, 'Gegenprobe: eigene Werte ersetzen die Vorgabe');
});

test('Fußlinks der Pforte: nur bei „Gäste sind auch Kunden“', () => {
  const ctx = privacyScript();
  assert.equal(ctx.privacyFooter({ customers: false }), null);
  assert.equal(ctx.privacyFooter({}), null);
  const foot = ctx.privacyFooter({ customers: true });
  assert.deepEqual(foot.children.map((/** @type {any} */ a) => [a.href, a.textContent]), [['/imprint', 'Impressum'], ['/privacy-statement', 'Datenschutzerklärung']]);
  assert.equal(ctx.privacyWithFooter({ customers: false }).tag, 'details', 'ohne Schalter bleibt es die Kurzfassung allein');
  assert.equal(ctx.privacyWithFooter({ customers: true }).tag, 'div');
});

/**
 * Run the page legal.js with a mock UI and the server's answer.
 * @param {string} path Path of the page
 * @param {any} answer Answer from /api/auth/legal-texts
 * @returns {Promise<any>} the drawn card
 */
async function legalPage(path, answer) {
  const app = { replacedFlag: /** @type {any} */ (null),
    /** Replace page. @param {any} k new card */
    replaceChildren(k) { this.replacedFlag = k; } };
  /** Mock answer of the server. @returns {Promise<any>} */
  const fetchStub = async () => ({ status: 200, text: async () => JSON.stringify(answer) });
  /** Mock search for the container. @returns {any} */
  const container = () => app;
  const document = { createElement: el, getElementById: container };
  const ctx = vm.createContext({ document, location: { pathname: path }, fetch: fetchStub, JSON, String, GUEST_DIALECT_HEADERS: {} });
  vm.runInContext(gatewaySource('legal.js'), ctx);
  await new Promise((r) => setTimeout(r, 10));
  return app.replacedFlag;
}

test('Seite /impressum: Text mit Zeilenumbrüchen nur als Text, ohne Schalter „nicht hinterlegt“', async () => {
  const raw = '<script>alert(1)</script>\nZeile 2';
  const card = await legalPage('/imprint', { customers: true, imprint: raw, privacy_statement: 'D' });
  const block = card.children.find((/** @type {any} */ k) => k.className === 'legal-text');
  assert.equal(block.textContent, raw, 'unverändert als textContent, nie als HTML');
  assert.ok(!card.children.some((/** @type {any} */ k) => 'innerHTML' in k));
  const dse = await legalPage('/privacy-statement', { customers: true, imprint: 'I', privacy_statement: 'Erklärung' });
  assert.equal(dse.children[0].textContent, 'Datenschutzerklärung');
  assert.equal(dse.children.find((/** @type {any} */ k) => k.className === 'legal-text').textContent, 'Erklärung');
  const out = await legalPage('/imprint', { customers: false, imprint: raw, privacy_statement: '' });
  assert.ok(!out.children.some((/** @type {any} */ k) => k.className === 'legal-text'), 'Schalter aus: kein Text');
  assert.match(text(out), /nicht hinterlegt/);
});

/**
 * Load section and notice of the app from the source text.
 * @returns {any} Functions legalHintHtml, legalSectionHtml, legalUnfinished and the examples
 */
function appScript() {
  const q = source('legal-texts.js');
  /** Escape like esc() of the app. @param {unknown} v @returns {string} */
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /** Switch stub. @param {string} n @param {boolean} an @returns {string} */
  const grpSwitchHtml = (n, an) => `<switch ${n}${an ? ' checked' : ''}>`;
  const ctx = vm.createContext({ esc, grpSwitchHtml, RegExp, String });
  vm.runInContext(`${q}\nthis.legalHintHtml = legalHintHtml; this.legalSectionHtml = legalSectionHtml; this.legalUnfinished = legalUnfinished;
    this.bsp = [LEGAL_EXAMPLE_IMPRESSUM, LEGAL_EXAMPLE_PRIVACY, LEGAL_EXAMPLE_ROW, LEGAL_MAX_CHARS];`, ctx);
  return ctx;
}

test('App: Beispiel hat Platzhalter und den Satz zur Prüfung; Hinweis erscheint, bis alle Platzhalter weg sind', () => {
  const a = appScript();
  const [imp, dse, line, max] = a.bsp;
  for (const b of [imp, dse]) {
    assert.ok(b.includes(line) && line.includes('Lass den Text prüfen, bevor du ihn nutzt.'));
    assert.ok(a.legalUnfinished(b), 'Beispiel gilt als unfertig');
    assert.ok(b.length < max, 'Beispiel passt in die Grenze');
    assert.doesNotMatch(b, /—|–/, 'keine Gedankenstriche');
  }
  assert.equal(a.legalHintHtml({ guest_customers: 0, guest_imprint: imp }), '', 'Schalter aus: kein Hinweis');
  assert.match(a.legalHintHtml({ guest_customers: 1, guest_imprint: imp, guest_privacy_policy: 'Fertig.' }), /Impressum ist noch nicht angepasst/);
  assert.match(a.legalHintHtml({ guest_customers: 1, guest_imprint: '', guest_privacy_policy: '' }), /Impressum und Datenschutzerklärung sind noch nicht angepasst/);
  const done = { guest_customers: 1, guest_imprint: 'Fertig, Max Muster.', guest_privacy_policy: 'Auch fertig.' };
  assert.equal(a.legalHintHtml(done), '', 'Gegenprobe: ohne Platzhalter kein Hinweis');
});

test('App: Abschnitt zeigt bei „aus“ nur den Schalter, bei „an“ zwei Felder mit Beispiel, gespeicherter Text hat Vorrang und wird maskiert', () => {
  const a = appScript();
  const out = a.legalSectionHtml({ guest_customers: 0 });
  assert.match(out, /legal_customers/);
  assert.ok(!out.includes('<textarea'));
  const an = a.legalSectionHtml({ guest_customers: 1 });
  assert.equal((an.match(/<textarea/g) || []).length, 2);
  assert.ok(an.includes('BEISPIELTEXT'));
  assert.match(an, /Lass den Text prüfen, bevor du ihn nutzt\./);
  const own = a.legalSectionHtml({ guest_customers: 1, guest_imprint: '<img src=x>', guest_privacy_policy: 'Eigener Text' });
  assert.ok(own.includes('&lt;img src=x&gt;') && !own.includes('<img'), 'escaped');
  assert.ok(own.includes('Eigener Text'));
});
