// german-all: allow legacy names (old API paths of the German area names are the test subject)
// Old API paths (R32 stage 2b): every old path answers like the new one, for every role, without a redirect, and no check is bypassed
// (CSRF, login, role, feature lock, API key). The entry point rewrites the path before all checks (lib/http/api-aliases.js).
// Counter-check: with an empty alias table (lib/http/api-aliases.tsv) this test is red.
// Usage: node tests/old-paths-legacy-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';

const { FEATURES } = await import('../layerholm/lib/core/features.js');
const { API_ALIASES } = await import('../layerholm/lib/http/api-aliases.js');
const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');

/** [method, old path, new path, body]: the same answer per pair for every role */
const PAIRS = [
  ['GET', 'rechnung/offen', 'invoices/open'], ['GET', 'rechnung/pruefen', 'invoices/check'], ['GET', 'rechnung/buch', 'invoices/ledger'],
  ['GET', 'rechnung/buch.csv', 'invoices/ledger.csv'], ['GET', 'rechnung/mahnliste', 'invoices/reminder-list'], ['GET', 'rechnung/mahnungen', 'invoices/reminders'],
  ['GET', 'rechnung/auswahl', 'invoices/selection'], ['POST', 'rechnung/9/storno', 'invoices/9/cancel', {}], ['POST', 'rechnung/9/gutschrift', 'invoices/9/credit-note', {}],
  ['POST', 'rechnung/9/zahlung', 'invoices/9/payment', {}],
  ['GET', 'verkauf/tafel', 'sales/board'], ['GET', 'verkauf/kalender', 'sales/calendar'], ['GET', 'verkauf/kunden', 'sales/customers'],
  ['GET', 'verkauf/personen/jahre', 'sales/people/years'], ['GET', 'verkauf/jahr.csv?year=2026', 'sales/year.csv?year=2026'],
  ['GET', 'komfort/leiste', 'comfort/tabbar'], ['GET', 'komfort/startseite', 'comfort/startpage'], ['GET', 'komfort/bericht', 'comfort/report'],
  ['GET', 'komfort/alles.zip', 'comfort/all.zip'],
  ['GET', 'schnittstelle/keys', 'interface/keys'], ['GET', 'umzug/nas/stand', 'migration/nas/state'],
  ['GET', 'export/lager.csv', 'export/stock.csv'], ['GET', 'export/kosten.csv', 'export/costs.csv'], ['GET', 'export/drucke.csv', 'export/prints.csv'],
  ['GET', 'labels/bogen.html?kind=rolle&ids=1', 'labels/sheet.html?kind=rolle&ids=1'], ['GET', 'labels/muster.3mf?ids=1', 'labels/sample.3mf?ids=1'],
];

/**
 * Answer for the comparison: status and body without changing fields (times, identifiers, counters).
 * @param {{ status: number, text: string, body: any }} r Answer
 * @returns {string}
 */
const shape = (r) => `${r.status} ${String(r.text).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, 'T').replace(/"(last_used|created_at|at|ts|date)":"[^"]*"/g, '"$1":"x"')}`;

/**
 * Paths of the table that do not occur in PAIRS: every old area of the table must be checked at least once.
 * @returns {string[]}
 */
function uncoveredAreas() {
  const done = new Set(PAIRS.map((p) => p[1].split(/[/?]/)[0]));
  // Areas that only rename subpaths (labels, wishes, ...), and those that have their own check below
  const own = [];
  return [...API_ALIASES.keys()].filter((old) => !done.has(old) && !own.includes(old));
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  for (const [name, role] of [['werk', 'workshop'], ['leser', 'view']]) {
    await call('POST', 'users', { name, password: PW, role });
    await call('POST', 'auth/login', { name, password: PW }, name);
  }
  ok(uncoveredAreas().length === 0, `Alle Bereiche der Alias-Tabelle sind geprüft (offen: ${uncoveredAreas().join(', ') || '–'})`);
  ok(API_ALIASES.size >= 7, `Alias-Tabelle ist gefüllt (${API_ALIASES.size} Bereiche)`);

  // 1. Same answer for every role: old and new path
  let changedAnswer = 0;
  for (const who of ['a', 'werk', 'leser']) {
    for (const [m, oldPath, newPath, body] of PAIRS) {
      const newer = await call(m, newPath, body, who);
      const older = await call(m, oldPath, body, who);
      if (shape(older) !== shape(newer)) { changedAnswer++; ok(false, `${who}: ${m} ${oldPath} antwortet anders als ${newPath} (${older.status} gegen ${newer.status})`); }
    }
  }
  // The exports must really deliver: old equal to new is not enough if both are 404 (run 12 s12-1)
  for (const kind of ['stock', 'costs', 'prints']) {
    const r = await call('GET', `export/${kind}.csv`);
    ok(r.status === 200 && /^\uFEFF?[^\n]*;/.test(r.text), `Export ${kind}.csv liefert eine CSV-Datei (${r.status})`);
  }
  ok(changedAnswer === 0, `${PAIRS.length} Paare × 3 Rollen: alter und neuer Pfad antworten gleich`);
  // The new paths really exist (no 404 "Unbekannte Anfrage" on both sides): a sample that must succeed for the admin
  const guarded = /^(rechnung|umzug|labels)/;
  for (const [m, , newPath, body] of PAIRS.filter((p) => p[0] === 'GET' && !guarded.test(p[1]))) {
    const r = await call(m, newPath, body);
    ok(!(r.status === 404 && /Unbekannte Anfrage/.test(r.text)), `neuer Pfad ${newPath} ist bekannt (${r.status})`);
  }

  // 2. No redirect: method, body and cookie arrive (a POST with a body creates something)
  const raw = await fetch(`${s.H}/api/schnittstelle/keys`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', cookie: call.jar.a, origin: s.H },
    body: JSON.stringify({ name: 'ohne-umleitung', rights: 'read' }) });
  ok(raw.status === 201 || raw.status === 200, `alter Pfad antwortet ohne Redirect, mit Erfolg (${raw.status})`);
  ok((await call('GET', 'interface/keys')).text.includes('ohne-umleitung'), 'POST auf den alten Pfad legt etwas an (Körper und Cookie kamen an)');

  // 3. Security: no old path bypasses a check
  /** POST from a foreign page. @param {string} path Path after /api/ @returns {Promise<Response>} */
  const foreign = (path) => fetch(`${s.H}/api/${path}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', cookie: call.jar.a,
    origin: 'http://fremd.example', 'sec-fetch-site': 'cross-site' }, body: '{}' });
  for (const [oldPath, newPath] of [['schnittstelle/keys', 'interface/keys'], ['rechnung/9/storno', 'invoices/9/cancel'], ['verkauf/kunden', 'sales/customers']]) {
    ok((await foreign(oldPath)).status === 403 && (await foreign(newPath)).status === 403, `CSRF: fremde Seite ${oldPath} wie ${newPath} → 403`);
  }
  /** Status without login. @param {string} p Path after /api/ @returns {Promise<number>} */
  const anon = async (p) => (await fetch(`${s.H}/api/${p}`, { redirect: 'manual' })).status;
  for (const [oldPath, newPath] of [['rechnung/offen', 'invoices/open'], ['verkauf/tafel', 'sales/board'], ['schnittstelle/keys', 'interface/keys']]) {
    ok(await anon(oldPath) === 401 && await anon(newPath) === 401, `ohne Anmeldung: ${oldPath} wie ${newPath} → 401`);
  }
  // Role: workshop may not cancel, "Nur ansehen" no invoices
  /**
   * Both paths (old and new) return 403 for the role.
   * @param {string} who Account
   * @param {string} m method
   * @param {string} oldPath old path
   * @param {string} newPath new path
   * @param {string} label Text for the message
   */
  const denied = async (who, m, oldPath, newPath, label) => {
    const a = await call(m, oldPath, m === 'GET' ? undefined : {}, who), b = await call(m, newPath, m === 'GET' ? undefined : {}, who);
    ok(a.status === 403 && b.status === 403, `${label}: ${oldPath} wie ${newPath} → 403 (${a.status}, ${b.status})`);
  };
  await denied('werk', 'POST', 'rechnung/9/storno', 'invoices/9/cancel', 'Werkstatt: Storno');
  await denied('leser', 'GET', 'rechnung/offen', 'invoices/open', 'Nur ansehen: Rechnungen');
  await denied('werk', 'GET', 'komfort/alles.zip', 'comfort/all.zip', 'Werkstatt: alles.zip');
  // API key: may never manage keys, not even via the old name
  const key = (await call('POST', 'schnittstelle/keys', { name: 'skript', rights: 'write' })).body.key;
  /** Status code of a call with an API key. @param {string} m Method @param {string} p Path after /api/ @returns {Promise<number>} */
  const viaKey = async (m, p) => (await fetch(`${s.H}/api/${p}`, {
    method: m, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: m === 'GET' ? undefined : '{}' })).status;
  ok(await viaKey('POST', 'schnittstelle/keys') === 403 && await viaKey('POST', 'interface/keys') === 403, 'API-Schlüssel: Schlüssel anlegen 403 (alt und neu)');
  ok(await viaKey('GET', 'verkauf/kalender') === await viaKey('GET', 'sales/calendar'), 'Gegenprobe: API-Schlüssel liest alt wie neu');
  // Removed paths that only the own browser used answer like any unknown path
  const gone = await call('GET', 'zubehoer');
  ok(gone.status === 404 && (await call('GET', 'accessories')).status === 200, `entfernter Browser-Pfad: 404, der neue: 200 (${gone.status})`);

  // 4. Log: at most one line per old path (an hour apart), none for the new path
  /** Lines in the log for an old path. @param {string} text Path @returns {number} */
  const lines = (text) => (s.log().match(new RegExp(`Alter API-Pfad ${text} `, 'g')) || []).length;
  for (let i = 0; i < 4; i++) await call('GET', 'verkauf/kunden');
  await call('GET', 'sales/customers');
  await waitUntil(() => lines('/api/verkauf/kunden') > 0);
  ok(s.log().includes('Alter API-Pfad /api/verkauf/kunden ist veraltet, bitte /api/sales/customers verwenden'), 'Log nennt den alten und den neuen Pfad');
  ok(lines('/api/verkauf/kunden') === 1, `über mehrere Aufrufe des alten Pfads: genau eine Log-Zeile (${lines('/api/verkauf/kunden')})`);
  ok(!/Alter API-Pfad \/api\/sales/.test(s.log()), 'neuer Pfad erzeugt keine Zeile');
  // Pages that have nothing to do with the table stay untouched
  ok((await call('GET', 'spools')).status === 200 && (await call('GET', 'v1/info')).status !== 500, 'unveränderte Pfade (spools, v1) laufen wie vorher');
} finally {
  await s.stop();
}
