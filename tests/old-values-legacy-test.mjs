// german-all: allow legacy names (old words, old fields and old paths of earlier versions are the test subject)
// What a printed code or an address of an earlier version still sends is read; request fields that only our own browser sent are not,
// answers carry only the new names, and the old guest paths of the app stay gone. Usage: node tests/old-values-legacy-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');

/** An old label kind. */
async function oldWords() {
  const spool = await call('POST', 'spools', { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_total: 1000, weight_remaining: 1000, cap_no: 5 });
  /** @param {string} kind */
  const label = async (kind) => (await call('GET', `labels/item.svg?kind=${kind}&id=${spool.body.id}&format=62x29`)).text;
  ok(await label('rolle') === await label('spool'), 'old kind word gives the same label');
}

/** Old request fields of "What does it cost?" and no old names in the answers. */
async function oldFields() {
  await call('PUT', 'settings', { usage_type: 'friends' });
  const glance = await call('GET', 'glance');
  ok(glance.status === 200 && !('knapp' in glance.body), 'Auf einen Blick: ohne den alten Namen');
  ok(!('material_hilfe_vorgabe' in (await call('GET', 'settings')).body), 'Einstellungen: ohne den alten Namen der Material-Hilfe');
  ok(!('zubehoer_ort' in (await call('GET', 'suggest')).body), 'Vorschläge: ohne zubehoer_ort');
  const now = await call('POST', 'what-costs', { grams: 50, seconds: 7200, power: false, failed_prints: false, rounding: 'exact' });
  const old = await call('POST', 'what-costs', { gramm: 50, sekunden: 7200 });
  ok(now.status === 200 && old.body.sum !== now.body.sum, `Was kostet das?: alte Feldnamen gelten nicht mehr (${old.status}, ${old.body.sum} statt ${now.body.sum})`);
  const oldNames = ['teile', 'summe', 'gerundet', 'gramm', 'sekunden', 'euro_je_kg', 'drucker', 'vorgabe'];
  ok(oldNames.every((n) => !(n in now.body)), 'Was kostet das?: Antwort ohne alte Namen');
  const options = (await call('GET', 'what-costs/options')).body;
  ok(!('rundungen' in options) && !('strompreis' in options), 'Was kostet das?: Optionen ohne alte Namen');
}

/** An unknown result word is refused, never booked as a success. */
async function unknownResult() {
  const bad = await call('POST', 'prints', { name: 'Alt', result: 'fehl' });
  ok(bad.status === 400, `Druck mit altem Ergebniswort: abgelehnt statt als gut gebucht (${bad.status})`);
  ok((await call('POST', 'prints', { name: 'Neu', result: 'failed' })).status === 201, 'Gegenprobe: das neue Wort wird gebucht');
}

/** The guest paths that the app had before the gateway. */
async function oldGuestPaths() {
  for (const [m, p] of [['GET', 'einladungen'], ['POST', 'einladungen'], ['GET', 'public/einladung/abc'], ['POST', 'public/einladung/abc'], ['GET', 'gast'],
    ['GET', 'pforte/umzug'], ['POST', 'pforte/umzug/hinweg'], ['POST', 'pforte/umzug/rueckweg']]) {
    const r = await call(m, p, m === 'POST' ? {} : undefined);
    ok(r.status === 404 || r.status === 400 && /ID/.test(JSON.stringify(r.body)), `${m} /api/${p}: nicht mehr da (${r.status})`);
  }
  for (const p of ['/e/abc', '/gast', '/gast/abc']) {
    const r = await fetch(`${s.H}${p}`, { redirect: 'manual' });
    const text = await r.text();
    ok(r.status === 404 || !/Passwort|Gast-Konto anlegen|Einladung einlösen/.test(text), `${p}: keine Gast-Seite der App (${r.status})`);
  }
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await oldWords();
  await oldGuestPaths();
  await oldFields();
  await unknownResult();
} catch (e) {
  ok(false, /** @type {Error} */ (e).stack || String(e));
} finally {
  await s.stop();
}
