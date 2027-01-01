// Every message the code can send, once: each call of notify() in lib/ and server.js is read from the source, its arguments are run as written
// (names that are only known at run time become a placeholder) and sent through the real notification module to a ntfy stand-in in this process.
// Checked against the table below: kind, label of the kind, title, webhook event of before, ntfy priority, link, quiet hours, switching off.
// A new message without a row, or a row whose message is gone, turns this red. When a producer fires is tested with its own module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { walkSource } from '../../tools/source-walk.mjs';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { hourInTimeZone, TZ } from '../../layerholm/lib/util/util.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const FILES = [...walkSource(path.join(ROOT, 'lib')), path.join(ROOT, 'server.js')].filter((f) => f.endsWith('.js'));
/** A call that sends a message: the first argument is a word (or the constant of the gateway safety kind). */
const CALL = /(?<![\w.])((?:core\.)?notify(?:Quietly)?\(|quietReport\()(?=\s*(?:(?:core\.)?notify,\s*)?(?:'[a-z_]+'|SECURITY_KIND)\s*,)/g;
/** Its `notify('new', id)` tells the app about an imported wish, not the phone. */
const NOT_A_MESSAGE = /gateway-wish-import\.js$/;

/** Constants with a literal value, of every file (priorities, kind of the gateway, link targets). */
const CONSTANTS = Object.fromEntries(FILES.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/^ *(?:export )?const ([A-Z][A-Z0-9_]*) = ('[^'\n]*'|\d+\b)/gm)])
  .map((m) => [m[1], m[2].startsWith("'") ? m[2].slice(1, -1) : Number(m[2])]));

/** Stands for every value that exists only at run time: callable, has every property, prints as "x". @returns {any} */
function placeholder() {
  /** Any property or call gives the placeholder again. */
  const self = new Proxy(function () {}, { get: (_t, key) => (key === Symbol.toPrimitive ? () => 'x' : key === Symbol.iterator ? [][Symbol.iterator].bind([]) : self),
    apply: () => self });
  return self;
}
const JS_GLOBALS = new Set(['Date', 'Math', 'String', 'Number', 'Boolean', 'Array', 'Object', 'JSON', 'encodeURIComponent', 'undefined']);

/** The text between the bracket at `open` and its partner: the first closing bracket up to which the text parses as an argument list. */
function argumentsAt(text, open) {
  for (let end = text.indexOf(')', open); end > 0; end = text.indexOf(')', end + 1)) {
    const inner = text.slice(open + 1, end);
    try { new Function(`return async () => [${inner}]`); return inner; } catch { /* the bracket belongs to something inside */ }
  }
  throw new Error(`no end of the call: ${text.slice(open, open + 80)}`);
}

/** The arguments of a call, run as written. @param {string} source @param {Record<string, any>} [constants] @returns {any[]} */
function runArguments(source, constants = CONSTANTS) {
  const unknown = placeholder();
  /** A constant by its value, every other name as the placeholder. */
  const get = (t, name) => (typeof name === 'symbol' ? undefined : name in t ? t[name] : unknown);
  const scope = new Proxy(constants, { has: (_t, name) => typeof name === 'string' && !JS_GLOBALS.has(name), get });
  return new Function('scope', `with (scope) { return [${source.replace(/\bawait\s/g, '')}]; }`)(scope);
}

/** Every message of one source text. @param {string} text @returns {{ kind: string, msg: any }[]} */
function messagesIn(text) {
  return [...text.matchAll(CALL)].map((m) => {
    const args = runArguments(argumentsAt(text, m.index + m[1].length - 1));
    const [kind, , msg] = m[1] === 'quietReport(' ? args.slice(1) : args;
    return { kind: String(kind), msg };
  });
}

const FOUND = FILES.filter((f) => !NOT_A_MESSAGE.test(f)).flatMap((f) => messagesIn(fs.readFileSync(f, 'utf8'))
  .map((m) => ({ ...m, file: path.relative(ROOT, f).replace(/\\/g, '/') })));

/** Kind and label in the settings, one per line. */
const LABELS = Object.fromEntries(`
safety = Sicherheit: Rauchmelder, Notaus, Trockner lässt sich nicht ausschalten
print = Druck fertig oder abgebrochen (mit Knöpfen zum Buchen), Warteschlange und Hinweise im Druck
start = Beim Druckstart: Filament reicht evtl. nicht, falsches Material oder Start in der Ruhezeit
cool = Bett abgekühlt, Teil kann runter
hms = Druck pausiert und Druckerfehler (HMS) im Klartext
idle = Drucker im Leerlauf, auch automatisches Ausschalten
heat = Viele Drucker heizen gleichzeitig (Funktion „Heiz-Warnung“)
low = Rolle in der Mehrfarb-Einheit fast leer
detected = Neu erkannt: Mehrfarb-Einheit oder Bambu-Rolle
price = Preis-Hinweise (Wunschpreis, günstiger, wieder lieferbar)
stock = Sorte oder Kleinteil unter Mindestbestand
dry = Trocknen fertig oder Trockner ausgeschaltet
offer = Angebot über den Link angenommen oder abgelehnt (Funktion „Angebot per Link annehmen“)
dryrec = Trocknen empfohlen (lange offen, Mehrfarb-Einheit feucht)
shelf = Ladenhüter: offene Rollen lange unbenutzt (montags)
maint = Wartung fällig (je Drucker)
storage = Speicherplatz knapp / voll
backup = Sicherung: fehlgeschlagen, beschädigt, wieder in Ordnung oder Verschlüsselung geändert
wish = Druckwünsche: neu, geändert, Nachricht oder Abholtermin
guest_deleted = Gäste: Konto gelöscht oder alte App-Gäste entfernt
gateway = Gast-Zugang seit über 10 Minuten nicht erreichbar (und wieder erreichbar)
gateway_security = Gast-Zugang: Sicherheit (Anmeldeversuche, Virenfund, viele Abrufe, Programmdateien geändert; auch in der Ruhezeit)
certificate = Drucker-Zertifikat weicht ab (möglicherweise ein fremdes Gerät im Netz)
printer_address = Bambu-Drucker unter neuer IP-Adresse (Funktion „Bambu nach neuer IP wiederfinden“)
humid = Lager zu feucht (Hygrometer über Home Assistant)
virus = Virensignaturen veraltet (Prüfung der Gast-Uploads)
update = Neue Version von Layerholm erschienen (Funktion „Update-Prüfung“)
report = Monatsbericht (am 1. jedes Monats)
next = Vorschlag für den nächsten Druck (Funktion „Nächsten Druck vorschlagen“)
lent = Verliehene Rolle: überfällig oder noch im Drucker
due = Liefertermin eines Projekts naht / überfällig
power = Steckdosen: neu erkannt, neue IP-Adresse oder Zuordnung offen
dunning = Rechnung überfällig, nächste Mahnstufe fällig
receipt_archive = Belegarchiv: Belege/Kundendaten nicht abgelegt oder Datei mit anderem Inhalt
pickup = Fertiges liegt noch da (Funktion „An Abholung erinnern“)
`.trim().split('\n').map((line) => line.split(' = ')));

/** One row per message: file | kind | title ("x" = run-time value, "-" = built elsewhere) | ntfy priority | at once in quiet hours | link | event of before. */
const TABLE = `
lib/auth/detector-outage.js | safety | ⚠ Melder ausgefallen | 5 | at once | #settings?g=power&f=smoke-form |
lib/auth/detector-outage.js | safety | ✅ Melder wieder da | 5 | at once | #settings?g=power&f=smoke-form |
lib/auth/security.js | dry | 💧 Trockner ausgeschaltet | 3 | waits | #stock | dryrec
lib/auth/security.js | safety | ⚠ Trockner ließ sich nicht ausschalten | 5 | at once | #power |
lib/auth/security.js | safety | ⛔ Notaus: nicht alles ist aus | 5 | at once | #power |
lib/auth/security.js | safety | 🔥 Jetzt auch ausgeschaltet | 5 | at once | #power |
lib/auth/security.js | safety | 🔥 Melder schlägt an | 5 | at once | #power |
lib/auth/security.js | safety | 🔥 Melder schlägt an, Abschalten fehlgeschlagen! | 5 | at once | #power |
lib/backup/backup-test.js | backup | ⚠ Sicherung beschädigt | 3 | at once | #settings?g=backup&f=backup-check |
lib/billing/offer-release.js | offer | ✅ Angebot angenommen | 3 | waits | #projects?id=x |
lib/backup/backup-test.js | backup | ✅ Neue Sicherung ist in Ordnung | 3 | waits | #settings?g=backup&f=backup-check |
lib/backup/backup.js | backup | 💾 Fotos und Clips nicht gesichert | 4 | at once | #settings?g=backup&f=backup-list |
lib/backup/backup.js | backup | 💾 Komplettsicherung fehlgeschlagen | 4 | at once | #settings?g=backup&f=backup-settings |
lib/backup/backups.js | backup | 💾 Nächtliche Sicherung fehlgeschlagen | 4 | at once | #settings?g=backup&f=backup-list |
lib/backup/backups.js | backup | 🔐 Sicherungsverschlüsselung geändert | 3 | at once | #settings?g=backup |
lib/backup/offsite.js | backup | 💾 Sicherung auf dem Netzlaufwerk fehlgeschlagen | 4 | at once | #settings?g=backup&f=offsite-settings |
lib/billing/monthly-report.js | report | - | 3 | waits | #analysis |
lib/billing/receipt-archive.js | receipt_archive | - | 4 | at once | #settings?g=backup&f=receipt-archive-settings |
lib/core/maintenance.js | maint | 🔧 Wartung fällig: x | 3 | waits | #maintenance |
lib/core/maintenance.js | maint | 🔧 Wartung fällig: x | 3 | waits | #maintenance |
lib/core/status.js | virus | 🛡 Virensignaturen veraltet | 3 | waits | #status |
lib/core/update-check.js | update | 🎉 Neue Version von Layerholm | 3 | waits | #status |
lib/db/storage.js | storage | 💾 Speicherplatz wird knapp | 3 | waits | #settings?g=storage |
lib/gateway/gateway-outage.js | gateway | ✅ Gast-Zugang erreichbar | 3 | waits | #guests |
lib/gateway/gateway-security.js | gateway_security | ⚠ Gast-Zugang: Sicherheit | 4 | at once | #guests |
lib/guests/wish-files.js | gateway_security | ⚠ Virus in einem Druckwunsch | 3 | at once | #wishes | wish
lib/inventory/ams-detection.js | detected | 🧩 AMS erkanntx | 3 | waits | #settings?g=printer&f=ams-px&printer=x | low
lib/inventory/ams-occupancy.js | dry | 💧 Trocknen fertig | 3 | waits | #ams |
lib/inventory/drying-advice.js | dryrec | 💧 x Rollen sollten getrocknet werden | 3 | waits | #stock |
lib/inventory/drying-advice.js | dryrec | 💧 x ist feucht (x %) | 3 | waits | #ams |
lib/inventory/drying-advice.js | shelf | 📦 x Rollen liegen offen herum | 3 | waits | #stock |
lib/inventory/lent-slot.js | lent | 🤝 Verliehene Rolle noch im Drucker | 3 | waits | #ams | low
lib/inventory/rfid-spools.js | detected | 🔖 Neue Bambu-Rolle angelegt | 3 | waits | #ams | low
lib/inventory/small-parts.js | stock | 🔩 Kleinteil wird knapp | 3 | waits | #small-parts |
lib/inventory/stock-humidity.js | humid | 💧 Lager zu feucht | 3 | waits | #humidity |
lib/mail/notifications.js | due | 📅 Liefertermin x | 3 | waits | #projects |
lib/mail/notifications.js | dunning | 🧾 x für Rechnung x? | 3 | waits | #dunnings |
lib/mail/notifications.js | lent | 📦 x ist noch verliehen | 3 | waits | #stock-tools?t=lent |
lib/mail/notifications.js | low | 🧵 Rolle fast leer | 3 | waits | #ams |
lib/mail/notifications.js | pickup | 📦 Noch nicht abgeholt | 3 | waits | #projects |
lib/mail/notifications.js | price | ✅ Wieder lieferbar | 3 | waits | #purchase |
lib/mail/notifications.js | price | 💶 Wunschpreis erreicht | 3 | waits | #purchase |
lib/mail/notifications.js | price | 📉 Günstiger geworden | 3 | waits | #purchase |
lib/mail/notifications.js | stock | 📦 Mindestbestand unterschritten | 3 | waits | #purchase |
lib/power/outlet-owner.js | power | 🔌 Zu welchem Drucker gehört die Steckdose? | 3 | waits | #settings?g=power&f=pw-outlets |
lib/power/power-drying.js | power | 🔌 Steckdose erkannt | 3 | waits | #settings?g=power&f=pw-outlets | dry
lib/power/power-strips-search.js | power | 🔌 Steckdosenleiste hat eine neue IP | 3 | waits | #settings?g=power&f=pw-outlets |
lib/power/tasmota-relays.js | power | 🔌 Steckdose mit mehreren Relais | 3 | waits | #settings?g=power&f=pw-outlets |
lib/printers/heat-watch.js | heat | 🔥 Aufheizen zieht viel Strom | 3 | waits | #power |
lib/printers/printer-idle.js | idle | ⚠ Drucker nicht ausgeschaltetx | 3 | waits | #power |
lib/printers/printer-idle.js | idle | 💤 Drucker im Leerlaufx | 3 | waits | #power |
lib/printers/printer-idle.js | idle | 🔌 Drucker ausgeschaltetx | 3 | waits | #power |
lib/printers/printer-relocate.js | printer_address | Drucker unter neuer Adresse | 3 | waits | #printer?t=live |
lib/printers/printer-messages.js | cool | 🧊 x: Teil kann runterx | 3 | waits | #printer?p=x |
lib/printers/printer-messages.js | hms | ⏸ Druck pausiert: xx | 3 | at once | #printer?p=x |
lib/printers/printer-messages.js | hms | ⚠ Drucker meldetx | 3 | at once | #printer?p=x |
lib/printers/printer-messages.js | start | 🌙 Druck in der Ruhezeitx | 3 | waits | #printer?p=x | low
lib/printing/order-message.js | print | - | 3 | waits |  |
lib/printing/order-message.js | print | - | 3 | waits |  |
lib/printing/print-start-check.js | start | ⚖ x: Rest unbekannt | 3 | waits | #ams |
lib/printing/print-start-check.js | start | ⚠ x: Filament wird knapp | 3 | at once | #ams |
lib/printing/print-start-check.js | start | ⚠ x: Material passt nicht | 3 | at once | #printer |
lib/printing/print-wishes.js | wish | 🙋 Neuer Druckwunsch | 3 | waits | #wishes |
lib/printing/next-print.js | next | ⏭ Nächster Druck: xx | 3 | waits | #printer?p=x |
lib/printing/queue.js | print | 📋 Datei nicht übernommen | 3 | waits | #queue |
lib/printing/queue.js | print | 📋 In der Warteschlange | 3 | waits | #queue |
lib/printing/queue.js | print | 📋 Nächster Druck passtx | 3 | waits | #queue |
lib/printing/queue.js | print | 📋 Warteschlange: xx | 3 | waits | #queue |
lib/printing/queue.js | print | 📋 xx: x % | 3 | waits | #queue |
server.js | certificate | ⚠ Drucker-Zertifikat | 3 | at once | #settings?g=printer |
server.js | gateway_security | ⚠ Virus in einem Gast-Upload | 3 | at once | #wishes | wish
server.js | guest_deleted | 👤 Gast hat sein Konto gelöscht | 3 | waits | #guests |
server.js | guest_deleted | 👥 Alte App-Gäste entfernt | 3 | waits | #guests | wish
server.js | wish | - | 3 | waits |  |
`.trim().split('\n').filter(Boolean).map((row) => row.trimEnd());

/** The real module on an empty database; ntfy answers in this process. @param {Record<string, any>} more settings @returns {any} */
function world(more = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT)');
  const settings = { notify_channel: 'ntfy', ntfy_server: 'http://127.0.0.1:9', ntfy_topic: 'topic', notify_app_url: 'http://app.test', ...more };
  /** No webhooks, no job events. */
  const nothing = () => null;
  return createNotifications(/** @type {any} */ ({ db, getSettings: () => settings, featOn: () => true, getInterface: nothing, eventFromNotify: nothing }));
}
const sent = [];
const realFetch = globalThis.fetch;
/** ntfy stand-in. @param {any} url @param {any} options @returns {Promise<Response>} */
globalThis.fetch = async (url, options) => {
  assert.ok(String(url).startsWith('http://127.0.0.1:9'), `no network in this test: ${url}`);
  sent.push(JSON.parse(String(options.body)));
  return Response.json({ id: 'x' });
};
test.after(() => { globalThis.fetch = realFetch; });

/** Quiet hours that are on right now. */
function quietNow() {
  const hour = hourInTimeZone(TZ, new Date());
  return { notify_quiet_from: (hour + 23) % 24, notify_quiet_to: (hour + 2) % 24 };
}

/** The row of one message as the module really sends it. @returns {Promise<string>} */
async function rowOf({ file, kind, msg }) {
  const given = typeof msg === 'function' ? {} : msg; // a variable: the message is built elsewhere
  const message = { ...given, title: typeof given.title === 'string' ? given.title : '-', text: 'text', photo: undefined, buttons: undefined,
    hash: given.hash === undefined ? undefined : String(given.hash) };
  sent.length = 0;
  assert.equal(await world().notify(kind, null, message), true, `${file} ${message.title}: sent`);
  const [out] = sent;
  sent.length = 0;
  await world(quietNow()).notify(kind, null, message);
  const off = await world({ notify_types: { [kind]: false } }).notify(kind, null, message);
  assert.equal(off, kind === 'safety', `${file} ${message.title}: only safety messages cannot be switched off`);
  const link = out.click ? out.click.replace('http://app.test/', '') : '';
  return [file, kind, out.title, out.priority, sent.length ? 'at once' : 'waits', link, given.formerly ?? ''].join(' | ').trimEnd();
}

test('every message of the code matches its row: kind, title, urgency, quiet hours, link, former event', async () => {
  const rows = [];
  for (const message of FOUND) rows.push(await rowOf(message));
  assert.deepEqual(rows.sort(), [...TABLE].sort());
});

test('every kind has a label, and the settings show exactly these labels', () => {
  assert.deepEqual({ ...world().NOTIFY_TYPES }, LABELS);
  assert.deepEqual([...new Set(FOUND.map((m) => m.kind))].sort(), Object.keys(LABELS).sort());
});

test('counter-proof: a new call is found, and it has no row', () => {
  const found = messagesIn("await notify('low', `k:${id}`, { title: `New ${name} (${a ? 'b' : 'c'})`, hash: '#x' }); quietReport(notify, 'virus', k, { title: 'V' });");
  assert.deepEqual(found.map((m) => [m.kind, m.msg.title]), [['low', 'New x (b)'], ['virus', 'V']]);
  assert.ok(!TABLE.some((row) => row.includes('New x')));
});
