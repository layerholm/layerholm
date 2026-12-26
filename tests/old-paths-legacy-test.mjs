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
  ['GET', 'auth/listen', 'auth/bind'], ['GET', 'rechnung/offen', 'invoices/open'], ['GET', 'rechnung/pruefen', 'invoices/check'], ['GET', 'rechnung/buch', 'invoices/ledger'],
  ['GET', 'rechnung/buch.csv', 'invoices/ledger.csv'], ['GET', 'rechnung/mahnliste', 'invoices/reminder-list'], ['GET', 'rechnung/mahnungen', 'invoices/reminders'],
  ['GET', 'rechnung/auswahl', 'invoices/selection'], ['POST', 'rechnung/9/storno', 'invoices/9/cancel', {}], ['POST', 'rechnung/9/gutschrift', 'invoices/9/credit-note', {}],
  ['POST', 'rechnung/9/zahlung', 'invoices/9/payment', {}],
  ['GET', 'verkauf/tafel', 'sales/board'], ['GET', 'verkauf/kalender', 'sales/calendar'], ['GET', 'verkauf/kunden', 'sales/customers'],
  ['GET', 'verkauf/personen/jahre', 'sales/people/years'], ['GET', 'verkauf/jahr.csv?year=2026', 'sales/year.csv?year=2026'],
  ['GET', 'komfort/leiste', 'comfort/tabbar'], ['GET', 'komfort/startseite', 'comfort/startpage'], ['GET', 'komfort/bericht', 'comfort/report'],
  ['GET', 'komfort/alles.zip', 'comfort/all.zip'],
  ['GET', 'sicherheit/status', 'safety/status'], ['POST', 'sicherheit/notaus', 'safety/emergency-stop', {}], ['PUT', 'sicherheit/rauch', 'safety/smoke', {}],
  ['GET', 'sicherung', 'backup-plan'], ['GET', 'sicherung/schaetzen', 'backup-plan/estimate'], ['GET', 'sicherung/verschluesselung', 'backup-plan/encryption'],
  ['POST', 'sicherung/komplett', 'backup-plan/full', {}],
  ['GET', 'belegarchiv', 'receipt-archive'], ['GET', 'kaufbeleg', 'purchase-receipts'], ['GET', 'kaufbeleg/beleg', 'purchase-receipts/receipt'],
  ['GET', 'reparatur', 'repairs'], ['GET', 'diagnose/1', 'diagnosis/1'], ['GET', 'zubehoer', 'accessories'], ['GET', 'zusatzfelder', 'extra-fields'],
  ['GET', 'teilrollen', 'partial-spools'], ['GET', 'rueckverfolgung/1', 'traceback/1'], ['GET', 'schnittstelle/keys', 'interface/keys'],
  ['GET', 'etikettendrucker', 'label-printers'], ['GET', 'farbtabelle?m=x&mat=y', 'color-table?m=x&mat=y'], ['GET', 'inventur', 'stocktaking'],
  ['GET', 'inventur/missing', 'stocktaking/missing'], ['GET', 'lagerplus/verliehen', 'stockplus/lent'], ['GET', 'lagerplus/sorten', 'stockplus/sorts'],
  ['GET', 'druckplus/uebersicht', 'printplus/overview'], ['GET', 'druckplus/modelle', 'printplus/models'], ['GET', 'druckplus/statistik', 'printplus/stats'],
  ['GET', 'umzug/nas/stand', 'migration/nas/state'], ['GET', 'waskostet/optionen', 'what-costs/options'], ['GET', 'pforte/status', 'gateway/status'],
  ['GET', 'pforte/gaeste', 'gateway/guests'], ['GET', 'pforte/zugang', 'gateway/access'], ['GET', 'sorte/liste', 'sort-card/list'],
  ['GET', 'sorte/von', 'sort-card/from'], ['GET', 'ki/settings', 'ai/settings'], ['GET', 'zeitraffer/status', 'timelapse/status'],
  ['GET', 'storage/dateien?art=archiv', 'storage/files?art=archiv'], ['GET', 'export/lager.csv', 'export/stock.csv'], ['GET', 'export/kosten.csv', 'export/costs.csv'],
  ['GET', 'export/drucke.csv', 'export/prints.csv'], ['GET', 'library/neu', 'library/new'],
  ['GET', 'wishes/auskunft/1', 'wishes/data-info/1'], ['GET', 'labels/bogen.html?kind=rolle&ids=1', 'labels/sheet.html?kind=rolle&ids=1'],
  ['GET', 'labels/muster.3mf?ids=1', 'labels/sample.3mf?ids=1'], ['GET', 'power/ha-steckdosen', 'power/ha-outlets'], ['POST', 'status/virenscan', 'status/virus-scan', {}],
  ['POST', 'status/kamera', 'status/camera', {}], ['POST', 'alerts/speicher', 'alerts/storage', {}], ['GET', 'blick', 'glance'],
  ['POST', 'emptyspools/abgang', 'emptyspools/outflow', {}], ['POST', 'purchases/1/zulauf', 'purchases/1/inflow', {}],
  ['POST', 'wishes/1/rueckfrage', 'wishes/1/question', {}], ['POST', 'wishes/1/projekt', 'wishes/1/project', {}],
  ['GET', 'unkosten', 'overhead_contributions'], ['GET', 'unkosten/9', 'overhead_contributions/9'],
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
  const own = ['public', 'alerts', 'auth', 'mail', 'printer', 'status', 'purchases', 'emptyspools', 'profiles'];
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
  ok(API_ALIASES.size > 30, `Alias-Tabelle ist gefüllt (${API_ALIASES.size} Bereiche)`);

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
  const guarded = /^(rechnung|belegarchiv|kaufbeleg|pforte|umzug|diagnose|rueckverfolgung|sorte|wishes|labels)/;
  for (const [m, , newPath, body] of PAIRS.filter((p) => p[0] === 'GET' && !guarded.test(p[1]))) {
    const r = await call(m, newPath, body);
    ok(!(r.status === 404 && /Unbekannte Anfrage/.test(r.text)), `neuer Pfad ${newPath} ist bekannt (${r.status})`);
  }

  // 2. No redirect: method, body and cookie arrive (a POST with a body creates something)
  const raw = await fetch(`${s.H}/api/zubehoer`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', cookie: call.jar.a, origin: s.H },
    body: JSON.stringify({ description: 'Schraube M3', category: 'Zubehör', price: 1, date: '2026-11-01' }) });
  ok(raw.status === 201 || raw.status === 200, `alter Pfad antwortet ohne Redirect, mit Erfolg (${raw.status})`);
  const created = await call('GET', 'accessories');
  ok(JSON.stringify(created.body).includes('Schraube M3'), 'POST auf den alten Pfad legt etwas an (Körper und Cookie kamen an)');

  // 3. Security: no old path bypasses a check
  /** POST from a foreign page. @param {string} path Path after /api/ @returns {Promise<Response>} */
  const foreign = (path) => fetch(`${s.H}/api/${path}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', cookie: call.jar.a,
    origin: 'http://fremd.example', 'sec-fetch-site': 'cross-site' }, body: '{}' });
  for (const [oldPath, newPath] of [['zubehoer', 'accessories'], ['rechnung/9/storno', 'invoices/9/cancel'], ['sicherung/komplett', 'backup-plan/full']]) {
    ok((await foreign(oldPath)).status === 403 && (await foreign(newPath)).status === 403, `CSRF: fremde Seite ${oldPath} wie ${newPath} → 403`);
  }
  /** Status without login. @param {string} p Path after /api/ @returns {Promise<number>} */
  const anon = async (p) => (await fetch(`${s.H}/api/${p}`, { redirect: 'manual' })).status;
  for (const [oldPath, newPath] of [['rechnung/offen', 'invoices/open'], ['verkauf/tafel', 'sales/board'], ['pforte/gaeste', 'gateway/guests']]) {
    ok(await anon(oldPath) === 401 && await anon(newPath) === 401, `ohne Anmeldung: ${oldPath} wie ${newPath} → 401`);
  }
  // Role: workshop may not cancel, "Nur ansehen" no invoices, guest gateway admin only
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
  await denied('werk', 'GET', 'pforte/gaeste', 'gateway/guests', 'Werkstatt: Gast-Pforte');
  await denied('werk', 'GET', 'komfort/alles.zip', 'comfort/all.zip', 'Werkstatt: alles.zip');
  await denied('werk', 'GET', 'unkosten', 'overhead_contributions', 'Werkstatt: Unkostenbeiträge (D1)');
  await denied('leser', 'GET', 'unkosten', 'overhead_contributions', 'Nur ansehen: Unkostenbeiträge (D1)');
  await denied('leser', 'GET', 'sorte/von', 'sort-card/from', 'Nur ansehen: Sorten-Nummer');
  // API key: may never trigger these actions, not even via the old name
  const key = (await call('POST', 'schnittstelle/keys', { name: 'skript', rights: 'write' })).body.key;
  /** Status code of a call with an API key. @param {string} m Method @param {string} p Path after /api/ @returns {Promise<number>} */
  const viaKey = async (m, p) => (await fetch(`${s.H}/api/${p}`, {
    method: m, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: m === 'GET' ? undefined : '{}' })).status;
  ok(await viaKey('POST', 'sicherheit/notaus') === 403 && await viaKey('POST', 'safety/emergency-stop') === 403, 'API-Schlüssel: Notaus 403 (alt und neu)');
  ok(await viaKey('POST', 'pforte/gaeste') === 403 && await viaKey('POST', 'gateway/guests') === 403, 'API-Schlüssel: Gast anlegen 403 (alt und neu)');
  ok(await viaKey('GET', 'zubehoer') === 200 && await viaKey('GET', 'accessories') === 200, 'Gegenprobe: API-Schlüssel darf lesen (alt und neu 200)');
  // Feature lock: feature off -> 404 as with the new path
  await setFeatures(call, { accessories: false, stocktake: false });
  for (const [oldPath, newPath] of [['zubehoer', 'accessories'], ['inventur', 'stocktaking']]) {
    const a = await call('GET', oldPath), b = await call('GET', newPath);
    ok(a.status === 404 && b.status === 404 && /ausgeschaltet/.test(a.text) && shape(a) === shape(b), `Funktion aus: ${oldPath} wie ${newPath} → 404`);
  }
  await setFeatures(call, { accessories: true, stocktake: true });

  // 4. Log: at most one line per old path (an hour apart), none for the new path
  /** Lines in the log for an old path. @param {string} text Path @returns {number} */
  const lines = (text) => (s.log().match(new RegExp(`Alter API-Pfad ${text} `, 'g')) || []).length;
  for (let i = 0; i < 4; i++) await call('GET', 'zubehoer');
  await call('GET', 'accessories');
  await waitUntil(() => lines('/api/zubehoer') > 0);
  ok(s.log().includes('Alter API-Pfad /api/zubehoer ist veraltet, bitte /api/accessories verwenden'), 'Log nennt den alten und den neuen Pfad');
  ok(lines('/api/zubehoer') === 1, `über 15 Aufrufe des alten Pfads: genau eine Log-Zeile (${lines('/api/zubehoer')})`);
  ok(!/Alter API-Pfad \/api\/accessories/.test(s.log()), 'neuer Pfad erzeugt keine Zeile');
  // Pages that have nothing to do with the table stay untouched
  ok((await call('GET', 'spools')).status === 200 && (await call('GET', 'v1/info')).status !== 500, 'unveränderte Pfade (spools, v1) laufen wie vorher');
} finally {
  await s.stop();
}
