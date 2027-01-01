// Email for notifications (feature "email"): the section "E-Mail-Versand (Mailserver)" appears under "Meldungen & Verbindungen"
// regardless of the channel, the page rebuilds itself after a feature switch, and the "additionally by email" option sends
// a mail after Telegram/ntfy too, without its failure disturbing the message. No browser and no network: source in vm,
// Telegram through a fetch stub, the mail server is a fake SMTP on 127.0.0.1.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pauseOver } from '../pause-over.mjs';
import fs from 'node:fs';
import net from 'node:net';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { source, cut } from './browser-source.mjs';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';

// ---------- UI (vm) ----------
const setting = source('settings.js');
const NOTIFY_CHANNEL_BOX = (setting.match(/^const settingsNotifyChannelBox = .*$/m) || [])[0];
const AI_NEEDS = (source('settings-groups.js').match(/^const grpAiNeeds = .*$/m) || [])[0];
const parts = ['function settingsLinkGroupsHtml', 'function settingsNotifyFormHtml', 'function settingsEmailBoxHtml', 'function settingsNtfyBoxHtml',
  'function settingsTelegramBoxHtml'].map((a) => cut(setting, a));

/**
 * Render the page "Meldungen & Verbindungen" with the settings and the feature state.
 * @param {{ features: Record<string, boolean>, admin?: boolean, nf: object }} o
 * @returns {{ html: string }}
 */
function page({ features, admin = true, nf }) {
  const ctx = vm.createContext({
    feat: (k) => !!features[k], settingsIsAdminUser: () => admin, grpOpen: () => '<details>', grpClose: '</details>', settingsHead: () => '',
    esc: (x) => String(x ?? ''), settingsNotifyTypesHtml: () => '', settingsTelegramGroupHtml: () => '', settingsEvMailNoteHtml: () => '', settingsEvTokenDeleteHtml: () => '',
    featBoxHtml: () => '',
    html: '',
  });
  vm.runInContext(`${NOTIFY_CHANNEL_BOX}\n${AI_NEEDS}\n${parts.join('\n')}\nhtml = settingsLinkGroupsHtml(${JSON.stringify(nf)});`, ctx);
  return ctx;
}
/** Notification settings (basis of the page tests) */
const NF = { type_labels: {}, email_to: '', tg_token_set: true };

test('Funktion an, Kanal Telegram: Kanal E-Mail, Häkchen und Mailserver-Abschnitt sind da', () => {
  const { html } = page({ features: { email: true, notify: true }, nf: { ...NF, channel: 'telegram' } });
  assert.match(html, /data-nfch="email"/);
  assert.match(html, /E-Mail-Versand \(Mailserver\)/);
  assert.match(html, /id="mail-settings"/);
  assert.match(html, /name="email_extra"/);
  assert.match(html, /<label class="check full" data-nfmail="extra">/, 'Häkchen bei Telegram sichtbar (nicht hidden)');
});

test('Mailserver-Abschnitt hängt nicht am Kanal (Aus, ntfy, E-Mail)', () => {
  for (const channel of ['off', 'ntfy', 'email']) {
    const { html } = page({ features: { email: true }, nf: { ...NF, channel } });
    assert.match(html, /id="mail-settings"/, `Kanal ${channel}`);
  }
});

test('Funktion aus oder kein Admin: weder Abschnitt noch Kanal noch Häkchen', () => {
  for (const o of [{ features: { email: false } }, { features: { email: true }, admin: false }]) {
    const { html } = page({ ...o, nf: { ...NF, channel: 'telegram' } });
    assert.doesNotMatch(html, /mail-settings/);
    if (!o.features.email) assert.doesNotMatch(html, /data-nfch="email"|email_extra/);
  }
});

test('Häkchen nur bei ntfy/Telegram sichtbar, Empfängerfeld bei E-Mail oder gesetztem Häkchen', () => {
  /** Render the page for the channel. @param {object} nf @returns {string} */
  const line = (nf) => page({ features: { email: true }, nf: { ...NF, ...nf } }).html;
  assert.match(line({ channel: 'off' }), /data-nfmail="extra" hidden/);
  assert.match(line({ channel: 'email' }), /data-nfmail="extra" hidden/);
  assert.match(line({ channel: 'email' }), /data-nfmail="to">/);
  assert.match(line({ channel: 'telegram', email_extra: false }), /data-nfmail="to" hidden/);
  assert.match(line({ channel: 'telegram', email_extra: true }), /data-nfmail="to">/);
  assert.match(line({ channel: 'telegram', email_extra: true }), /name="email_extra" checked/);
});

/**
 * The real page redraw after a switch, on a stand-in page.
 * @param {boolean} onSettingsPage is the feature list of the settings on screen?
 * @param {Record<string, any>} [more] further stand-ins
 * @returns {{ ctx: any, redraws: number[] }}
 */
function switchPage(onSettingsPage, more = {}) {
  const redraws = /** @type {number[]} */ ([]);
  const ctx = vm.createContext({
    vatSwitchWarning: () => '',
    /** Stand-in of the page: scrollTo. */
    window: { scrollY: 7, scrollTo: () => {} }, renderSettings: async () => redraws.push(1), fail: (/** @type {Error} */ e) => { throw e; },
    $: (/** @type {string} */ sel) => (sel === '#set-features' && onSettingsPage ? {} : null), $$: () => [], ...more,
  });
  vm.runInContext(cut(source('feature-switches.js'), 'async function featPageNew'), ctx);
  return { ctx, redraws };
}

test('Funktionsschalter baut die Einstellungsseite neu auf (vorher blieb sie veraltet)', async () => {
  /** Stand-in of the page: featSwitchSet. */
  const stubs = { FEAT_BY_KEY: {}, featWithDependent: () => ({ email: true }), api: async () => ({}), featSwitchSet: () => {}, applyFeatures: () => {},
    /** Stand-in of the page: featUpdateCounts. */
    featUpdateCounts: () => {}, featToggleText: () => '', toast: () => {}, state: {} };
  for (const onSettingsPage of [true, false]) {
    const { ctx, redraws } = switchPage(onSettingsPage, stubs);
    vm.runInContext(cut(source('feature-switches.js'), 'async function featToggle'), ctx);
    await ctx.featToggle({}, { checked: true, dataset: { feat: 'email' } });
    assert.equal(redraws.length, onSettingsPage ? 1 : 0, 'nur auf der Einstellungsseite, nicht im Einrichtungs-Assistenten');
  }
});

test('auch nach einem Wechsel der Nutzungsart wird neu aufgebaut', async () => {
  let change = /** @type {any} */ (null);
  /** Stand-in of the page: addEventListener. */
  const radio = { value: 'selling', addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => { change = fn; } };
  const { ctx, redraws } = switchPage(true, {
    /** Stand-in of the page: usageUpdate. */
    usageSwitch: async () => true, legacyValue: (/** @type {string} */ _k, /** @type {string} */ v) => v, usageUpdate: () => {}, featSettingsHtml: () => '',
    /** Stand-in of the page: featWireSettings. */
    featWireSettings: () => {}, overheadWireHint: () => {}, usageOpenShow: async () => {}, usageLiabilityCatchUp: async () => false,
  });
  Object.assign(ctx, { $$: () => [radio], state: { settings: {} } });
  vm.runInContext(cut(source('usage-kind.js'), 'function usageWire'), ctx);
  ctx.usageWire({});
  await change();
  await new Promise((r) => setImmediate(r));
  assert.equal(redraws.length, 1);
});

// ---------- Sending (server) ----------
/** @type {{ to: string[], data: string }[]} */
const mails = [];
/**
 * Reply of the fake SMTP server to a command line (line without CRLF); null = mail text is being collected. RCPT to 'kaputt@…' fails.
 * @param {string} command command line
 * @param {{ to: string[] }} mail mail being built
 * @returns {string}
 */
function smtpAnswer(command, mail) {
  const word = command.slice(0, command.indexOf(' ') < 0 ? undefined : command.indexOf(' ')).toUpperCase();
  if (word === 'RCPT' && /kaputt@/.test(command)) return '550 Postfach gibt es nicht';
  if (word === 'RCPT') mail.to.push(command);
  return { EHLO: '250 8BITMIME', MAIL: '250 ok', RCPT: '250 ok', DATA: '354 los', QUIT: '221 tschüss' }[word] || '502 nö';
}
/** Fake mail server on 127.0.0.1: accepts mails and stores them in mails. */
const smtp = net.createServer((sock) => {
  let rest = '', inData = false, mail = { to: /** @type {string[]} */ ([]), data: '' };
  /**
   * Answer one line of the conversation.
   * @param {string} line_ line without CRLF
   * @returns {void}
   */
  const line = (line_) => {
    if (inData && line_ !== '.') { mail.data += `${line_}\r\n`; return; }
    if (inData) { inData = false; mails.push(mail); mail = { to: [], data: '' }; sock.write('250 gespeichert\r\n'); return; }
    const answer = smtpAnswer(line_, mail);
    inData = answer.startsWith('354');
    sock.write(`${answer}\r\n`);
    if (answer.startsWith('221')) sock.end();
  };
  sock.write('220 schein ESMTP\r\n');
  sock.on('data', (d) => { const z = (rest + d.toString('latin1')).split('\r\n'); rest = z.pop() || ''; z.forEach(line); });
  sock.on('error', () => {});
});
await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
const SMTP_PORT = /** @type {net.AddressInfo} */ (smtp.address()).port;

/** @type {{ url: string, body: string }[]} */
const telegram = [];
const realFetch = globalThis.fetch;
let telegramError = false;
/** fetch stub: only Telegram is answered, everything else (so any real network) throws. @param {any} url @param {any} opts @returns {Promise<any>} */
globalThis.fetch = async (url, opts) => {
  if (!String(url).startsWith('https://api.telegram.org/')) throw new Error(`kein Netz im Test: ${url}`);
  telegram.push({ url: String(url), body: String(opts && opts.body) });
  return telegramError ? Response.json({ ok: false, description: 'Bad Gateway' }, { status: 502 }) : Response.json({ ok: true });
};

/** Error class like HttpError of the core (with code). */
class ErrorWithCode extends Error {
  /**
   * Error with status.
   * @param {number} code HTTP status
   * @param {string} text message
   */
  constructor(code, text) { super(text); this.code = code; }
}
/** Job event from a notification: no effect in the test. @returns {void} */
function noEvent() { /* nothing to do */ }
/** Defaults of every test: mail server (fake SMTP), Telegram access, channel Telegram, feature "email" on */
const SHARED = { smtp_host: '127.0.0.1', smtp_port: SMTP_PORT, smtp_secure: 'none', smtp_from: 'werkstatt@example.org',
  tg_token: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', tg_chat: '42', notify_channel: 'telegram', ui: { features: { email: true } } };
/**
 * In-memory database with the tables the notifications need.
 * @returns {DatabaseSync}
 */
function newDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT); CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT);'
    + 'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);');
  return db;
}
/**
 * Notifications with in-memory database and own settings.
 * @param {Record<string, any>} settings
 * @returns {{ b: any, settings: Record<string, any> }}
 */
function build(settings) {
  const db = newDatabase();
  const s = { ...SHARED, ...settings };
  /**
   * Set a setting (replaces the core).
   * @param {string} k
   * @param {any} v
   * @returns {void}
   */
  const save = (k, v) => { s[k] = v; };
  /** Test defaults, on top of them what the app saves into the settings table. @returns {Record<string, any>} */
  const all = () => {
    const saved = db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(String(r.value))]);
    return { ...s, ...Object.fromEntries(saved) };
  };
  const b = createNotifications(/** @type {any} */ ({
    db, HttpError: ErrorWithCode, today: () => '2026-12-10', getRow: () => undefined, readBody: async (req) => req.body,
    reply: (res, code, body) => body, setSettingValue: save, queryId: () => 0, getSettings: () => all(), effRemaining: () => null, spoolLabel: () => '',
    listShopping: () => [], featOn: (k) => !!(s.ui.features || {})[k], TZ: 'Europe/Berlin', getInterface: () => null, eventFromNotify: noEvent,
    buildJobDoneMsg: () => ({}),
  }));
  return { b, settings: s, db };
}
/** Reset counters. @returns {void} */
const empty = () => { mails.length = 0; telegram.length = 0; telegramError = false; };
/** Mute console.error. @param {() => Promise<void>} fn @returns {Promise<string[]>} */
async function still(fn) {
  const old = console.error, z = [];
  /** Record a line. @param {...unknown} a */
  console.error = (...a) => { z.push(a.join(' ')); };
  try { await fn(); } finally { console.error = old; }
  return z;
}
const MESSAGE = { title: '🖨 Druck fertig', text: 'Vogelhaus ist fertig.' };

test('Schalter an: Telegram UND Mail, Mail an email_to', async () => {
  empty();
  const { b } = build({ notify_email_extra: true, notify_email_to: 'ich@example.org' });
  assert.equal(await b.notify('print', null, MESSAGE), true);
  assert.equal(telegram.length, 1);
  assert.equal(mails.length, 1);
  assert.match(mails[0].to[0], /ich@example\.org/);
  assert.equal(b.lastError(), null);
});

test('email_to leer: Mail geht an die Absender-Adresse', async () => {
  empty();
  const { b } = build({ notify_email_extra: true });
  await b.notify('print', null, MESSAGE);
  assert.match(mails[0].to[0], /werkstatt@example\.org/);
});

test('Schalter aus (Vorgabe): nur Telegram, keine Mail', async () => {
  empty();
  const { b } = build({});
  await b.notify('print', null, MESSAGE);
  assert.equal(telegram.length, 1);
  assert.equal(mails.length, 0);
});

test('Funktion „email“ aus: auch mit gesetztem Schalter keine Mail', async () => {
  empty();
  const { b } = build({ notify_email_extra: true, ui: { features: { email: false } } });
  assert.equal(b.notifyConfig().email_extra, false);
  await b.notify('print', null, MESSAGE);
  assert.equal(telegram.length, 1);
  assert.equal(mails.length, 0);
});

test('Mailfehler bricht die Telegram-Meldung nicht ab, steht aber unter „Letzter Fehler“', async () => {
  empty();
  const { b } = build({ notify_email_extra: true, notify_email_to: 'kaputt@example.org' });
  const lines = await still(async () => { assert.equal(await b.notify('print', 'k-error', MESSAGE), true); });
  assert.equal(telegram.length, 1, 'Telegram ging raus');
  assert.equal(mails.length, 0);
  assert.match(String(b.lastError()), /^E-Mail: .*550/);
  assert.ok(lines.some((z) => /zusätzliche E-Mail/.test(z)));
  // the one-time key stays taken: no second Telegram for the same message
  assert.equal(await b.notify('print', 'k-error', MESSAGE), false);
  assert.equal(telegram.length, 1);
});

test('Mailserver nicht erreichbar: Telegram kommt trotzdem an', async () => {
  empty();
  const { b } = build({ notify_email_extra: true, smtp_port: 1 });
  await still(async () => { assert.equal(await b.notify('print', null, MESSAGE), true); });
  assert.equal(telegram.length, 1);
  assert.match(String(b.lastError()), /^E-Mail:/);
});

// Changed on 23.12. (decision of the planning session): the destinations are independent. Before, a failing phone channel kept the additional
// mail back too; with a wrong bot token no message ever arrived anywhere and it expired after 3 or 14 days.
test('Telegram scheitert: Meldung gilt als nicht gesendet, die Mail geht trotzdem raus und nur Telegram wird wiederholt', async () => {
  empty(); telegramError = true;
  const { b, db } = build({ notify_email_extra: true });
  await still(async () => { assert.equal(await b.notify('print', 'k-tg', MESSAGE), false); });
  assert.equal(mails.length, 1);
  assert.match(String(b.lastError()), /Telegram/);
  telegramError = false; telegram.length = 0;
  pauseOver(db);
  await b.flushQuiet();
  assert.equal(telegram.length, 1);
  assert.equal(mails.length, 1, 'keine zweite Mail');
});

test('Ruhezeit und Meldungsarten gelten für beide Wege', async () => {
  empty();
  const hour = Number.parseInt(new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false }), 10) % 24; // „18 Uhr“
  const { b } = build({ notify_email_extra: true, notify_quiet_from: hour, notify_quiet_to: (hour + 1) % 24, notify_types: { start: false } });
  assert.equal(await b.notify('print', null, MESSAGE), true, 'collected');
  assert.equal(telegram.length + mails.length, 0, 'in der Ruhezeit weder Telegram noch Mail');
  assert.equal(await b.notify('start', null, MESSAGE), false, 'abgeschaltete Art: gar nichts');
  assert.equal(telegram.length + mails.length, 0);
  assert.equal(await b.notify('print', null, { ...MESSAGE, urgent: true }), true);
  assert.equal(telegram.length, 1, 'Dringendes kommt sofort');
  assert.equal(mails.length, 1);
});

test('Kanal E-Mail allein bleibt möglich: genau eine Mail, kein Telegram', async () => {
  empty();
  const { b } = build({ notify_channel: 'email', notify_email_extra: true, notify_email_to: 'ich@example.org' });
  await b.notify('print', null, MESSAGE);
  assert.equal(telegram.length, 0);
  assert.equal(mails.length, 1);
});

test('Testnachricht: beide Wege; Mailfehler wird gemeldet, Telegram ging trotzdem raus', async () => {
  empty();
  const gut = build({ notify_email_extra: true });
  await gut.b.notifyRoutes({ req: {}, res: {}, url: new URL('http://x/'), method: 'POST', action: 'test' });
  assert.equal(telegram.length, 1);
  assert.equal(mails.length, 1);
  empty();
  const bad = build({ notify_email_extra: true, notify_email_to: 'kaputt@example.org' });
  await still(async () => {
    await assert.rejects(() => bad.b.notifyRoutes({ req: {}, res: {}, url: new URL('http://x/'), method: 'POST', action: 'test' }), /zusätzlicher Weg ging nicht/);
  });
  assert.equal(telegram.length, 1);
});

test('Speichern: email_extra wird übernommen und nur mit der Funktion „email“ wirksam', async () => {
  const { b, settings } = build({});
  /** Save settings. @param {object} body @returns {Promise<any>} */
  const put = (body) => b.notifyRoutes({ req: { body, headers: {} }, res: {}, url: new URL('http://x/'), method: 'PUT', action: 'config' });
  assert.equal((await put({ email_extra: true })).email_extra, true);
  assert.equal((await put({ email_extra: false })).email_extra, false);
  assert.equal((await put({ email_extra: 'on' })).email_extra, true, 'Formularwert „on“');
  settings.ui = { features: { email: false } };
  settings.notify_email_extra = true;
  assert.equal(b.notifyConfig().email_extra, false);
});

// ---------- Quiet-hours queue: send first, then delete ----------
/** Hour in Berlin. @returns {number} */
const berlinHour = () => Number.parseInt(new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false }), 10) % 24;
/** Lines in the queue. @param {DatabaseSync} db @returns {number} */
const queueSize = (db) => Number(/** @type {any} */ (db.prepare('SELECT COUNT(*) n FROM notify_queue').get()).n);
/**
 * Collect messages during quiet hours, then end quiet hours (messages are in the queue).
 * @param {Record<string, any>} [extra] further settings
 * @returns {Promise<{ b: any, settings: Record<string, any>, count: () => number }>}
 */
async function queued(extra = {}) {
  const h = berlinHour();
  const built = build({ notify_quiet_from: h, notify_quiet_to: (h + 1) % 24, ...extra });
  await built.b.notify('print', null, MESSAGE);
  await built.b.notify('wish', null, { title: 'Wunsch', text: 'Zweite' });
  built.settings.notify_quiet_from = null; built.settings.notify_quiet_to = null; // quiet hours over
  return { ...built, count: () => queueSize(built.db) };
}

test('Nachschicken: Versand scheitert, Meldungen bleiben in der Warteschlange und kommen beim nächsten Lauf an', async () => {
  empty();
  const q = await queued();
  assert.equal(q.count(), 2);
  telegramError = true;
  await still(() => q.b.flushQuiet());
  assert.equal(q.count(), 2, 'nichts gelöscht, solange der Versand scheitert');
  assert.match(String(q.b.lastError()), /Telegram/, 'Fehler steht unter Mehr › Status');
  telegramError = false; empty();
  pauseOver(q.db);
  await q.b.flushQuiet();
  assert.equal(q.count(), 0);
  assert.equal(telegram.length, 2, 'jede Meldung genau einmal');
  await q.b.flushQuiet();
  assert.equal(telegram.length, 2, 'kein Doppelversand');
  assert.equal(q.b.lastError(), null);
});

test('sicher3: die Meldung wird erst nach dem erfolgreichen Senden gelöscht, nie davor (auch bei abgebrochener Verbindung)', async () => {
  empty();
  const q = await queued();
  const seen = /** @type {number[]} */ ([]);
  const hold = globalThis.fetch;
  try {
    /** Connection drops; the send call sees the queue meanwhile. @returns {Promise<never>} */
    globalThis.fetch = async function lost() {
      seen.push(q.count());
      throw new Error('Verbindung abgebrochen');
    };
    await still(() => q.b.flushQuiet());
    pauseOver(q.db);
    await still(() => q.b.flushQuiet()); // second run, error again
    assert.deepEqual(seen, [2, 2], 'beim Senden stehen beide Meldungen noch in der Warteschlange, die zweite wartet hinter der ersten');
    assert.equal(q.count(), 2, 'nach zwei Fehlern ist nichts verloren');
  } finally { globalThis.fetch = hold; }
  empty();
  pauseOver(q.db);
  await q.b.flushQuiet();
  assert.equal(telegram.length, 2, 'jede Meldung beim dritten Lauf genau einmal');
  assert.equal(q.count(), 0);
  await q.b.flushQuiet();
  assert.equal(telegram.length, 2, 'kein Doppelversand');
});

test('Nachschicken: zwei Läufe gleichzeitig senden jede Meldung nur einmal', async () => {
  empty();
  const q = await queued();
  await Promise.all([q.b.flushQuiet(), q.b.flushQuiet()]);
  assert.equal(telegram.length, 2);
  assert.equal(q.count(), 0);
});

test('Nachschicken: zu alte Meldung wird mit Hinweis verworfen, dringende bleibt länger', async () => {
  empty();
  const q = await queued();
  const db = q.db;
  const old = new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString();
  db.prepare('UPDATE notify_queue SET ts = ?').run(old);
  db.prepare("UPDATE notify_queue SET msg = json_set(msg, '$.urgent', json('true')) WHERE type = 'wish'").run();
  telegramError = true;
  const log = await still(() => q.b.flushQuiet());
  assert.equal(q.count(), 1, 'die normale ist nach 3 Tagen weg, die dringende bleibt');
  assert.ok(log.some((l) => /verworfen/.test(l)), 'das Verwerfen steht im Protokoll');
  assert.match(String(q.b.lastError()), /Telegram/);
});

test('Dringende Meldung, deren Versand scheitert, geht nicht verloren, sondern wird erneut versucht', async () => {
  empty(); telegramError = true;
  const { b, db } = build({});
  await still(async () => { assert.equal(await b.notify('hms', null, { title: '⚠ Pforte: Sicherheit', text: 'x', urgent: true }), false); });
  assert.equal(queueSize(db), 1, 'in der Warteschlange');
  telegramError = false; empty();
  await b.flushQuiet();
  assert.equal(telegram.length, 1);
  assert.equal(queueSize(db), 0);
});

test('Dringende Meldung in der Ruhezeit: Wiederholung läuft auch dann, normale Meldungen warten', async () => {
  empty(); telegramError = true;
  const h = berlinHour();
  const { b, db } = build({ notify_quiet_from: h, notify_quiet_to: (h + 1) % 24 });
  await still(async () => { await b.notify('hms', null, { title: 'urgent', text: 'x', urgent: true }); });
  await b.notify('print', null, MESSAGE); // normal ones: collected
  assert.equal(queueSize(db), 2);
  telegramError = false; empty();
  await b.flushQuiet();
  assert.equal(telegram.length, 1, 'nur die dringende');
  assert.equal(queueSize(db), 1);
});

test('Normale Meldung ohne Schlüssel: scheitert der Sofortversand, kommt sie in die Warteschlange; gleiche nur einmal', async () => {
  empty(); telegramError = true;
  const { b, db } = build({});
  await still(async () => { await b.notify('print', null, MESSAGE); await b.notify('print', null, MESSAGE); await b.notify('print', null, { ...MESSAGE, text: 'anderer Text' }); });
  assert.equal(queueSize(db), 2, 'zwei verschiedene, die gleiche nur einmal');
  telegramError = false; empty();
  pauseOver(db);
  await b.flushQuiet();
  assert.equal(telegram.length, 2);
  assert.equal(queueSize(db), 0);
});

test('a failed message with a one-time key waits in the queue (tests/unit/send-retry.test.mjs has the rest)', async () => {
  empty(); telegramError = true;
  const { b, db } = build({});
  await still(async () => { await b.notify('print', 'k-x', MESSAGE); });
  assert.equal(queueSize(db), 1);
  assert.ok(db.prepare("SELECT 1 FROM alert_state WHERE key = 'n:k-x'").get(), 'the key stays taken while the message waits');
});

test('Telegram-Gruppe scheitert: Meldung kam an, Fehler steht trotzdem unter Status', async () => {
  empty();
  const { b } = build({ tg_group: '-100', tg_group_types: ['print'], ui: { features: { email: true, tg_group: true } } });
  const real = globalThis.fetch;
  const gone = () => Response.json({ ok: false, description: 'Gruppe weg' }, { status: 502 }); // a body can be read once
  globalThis.fetch = async (url, opts) => (JSON.parse(String(opts.body)).chat_id === '-100' ? gone() : real(url, opts));
  try { await still(async () => { assert.equal(await b.notify('print', null, MESSAGE), true); }); } finally { globalThis.fetch = real; }
  assert.match(String(b.lastError()), /Telegram-Gruppe/);
});

// a hook, not a test: a test would close the mail server for every test that runs after it
test.after(async () => {
  globalThis.fetch = realFetch;
  await new Promise((r) => smtp.close(r));
});

test('every notify call in the app names a known notification type (a wrong name sends nothing, e.g. the dunning reminder)', () => {
  const known = new Set(Object.keys(build({}).b.NOTIFY_TYPES));
  const root = new URL('../../layerholm/lib/', import.meta.url);
  /** @type {string[]} */
  const unknown = [];
  /**
   * Collect the notification types named in the sources of a folder.
   * @param {URL} dir folder
   * @returns {void}
   */
  const scan = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) { scan(url); continue; }
      if (!entry.name.endsWith('.js')) continue;
      for (const m of fs.readFileSync(url, 'utf8').matchAll(/\bnotify\(\s*'([a-z_]+)'\s*,\s*(?:`|'|null)/g)) if (!known.has(m[1])) unknown.push(`${entry.name}: ${m[1]}`);
    }
  };
  scan(root);
  assert.deepEqual(unknown, []);
  assert.ok(known.has('dunning'));
});
