// Switched-off functions are also locked on the server (lib/core/feature-lock.js): all functions off → their
// API areas answer with 404; all on → the same calls as before (no lock). Plus the exceptions that another
// enabled function needs (small parts for spare parts, sockets for dryers, thumbnail for wishes) and the
// scale via device key.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const { FEATURES: FEATURES } = await import('../layerholm/lib/core/features.js');
const all = (an) => Object.fromEntries(FEATURES.map((f) => [f.key, an]));

// Calls that stand and fall with the function (read-only or without effect)
const AREAS = [
  ['GET', 'library'], ['GET', 'library/1/thumb'], ['GET', 'customers'], ['GET', 'nfc/tags'], ['GET', 'scale/log'], ['GET', 'scale/config'],
  ['GET', 'spooltag/last'], ['POST', 'spooltag/raw'], ['POST', 'spooltag/decode'],
  ['GET', 'humidity'], ['GET', 'partial-spools'], ['POST', 'partial-spools'], ['GET', 'calib'], ['GET', 'calib/k'], ['GET', 'parts'],
  ['GET', 'planned'], ['GET', 'planned/count'], ['GET', 'power/stats'], ['GET', 'power/config'],
  ['GET', 'stocktaking'], ['GET', 'stocktaking/missing'], ['GET', 'insights'], ['GET', 'review'], ['GET', 'monthreview'], ['GET', 'badges'], ['GET', 'maintenance'],
  ['GET', 'diagnosis/1'], ['GET', 'diagnosis/1/file'], ['GET', 'accessories'], ['GET', 'products'],
  // For friends and acquaintances (lib/guests/friends.js)
  ['GET', 'what-costs/options'], ['GET', 'overhead_contributions'], ['GET', 'glance'],
  // Clean up data with selection: only the file list (storage/dateien); storage status always stays available
  ['GET', 'storage/files?kind=archive'],
];

/**
 * Response of the lock? (404 with the hint to 'Einstellungen › Funktionen' (Settings › Functions))
 * @param {{ status: number, body: any }} r response
 * @returns {boolean}
 */
const locked = (r) => r.status === 404 && /ausgeschaltet/.test(String((r.body && r.body.error) || ''));

const S = await startServer();
const api = client(S.H);
/**
 * Set the feature switches (like 'Einstellungen › Funktionen').
 * @param {Record<string, boolean>} f Key → on/off
 * @returns {Promise<number>} HTTP status
 */
async function toggle(f) {
  return (await setFeatures(api, f)).status;
}
/**
 * Call from the list 'BEREICHE'.
 * @param {string} m method
 * @param {string} p path after /api/
 * @returns {Promise<{ status: number, body: any }>}
 */
const callApi = (m, p) => api(m, p, m === 'POST' ? {} : undefined);
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });

  ok(await toggle(all(true)) === 200, 'alle Funktionen an');
  for (const [m, p] of AREAS) {
    const r = await callApi(m, p);
    ok(!locked(r), `an: ${m} ${p} → ${r.status}, nicht gesperrt`);
  }

  ok(await toggle(all(false)) === 200, 'alle Funktionen aus');
  for (const [m, p] of AREAS) {
    const r = await callApi(m, p);
    ok(locked(r), `aus: ${m} ${p} → 404 (${r.status})`);
  }
  // Chip reader with device key (s12d2-5): locked without the "Waage" (scale) and "NFC" functions, reachable with either one
  await toggle({ nfc: true });
  ok(!locked(await api('GET', 'spooltag/last')), 'nur NFC an: GET spooltag/last erreichbar');
  await toggle({ nfc: false, scale: true });
  ok(!locked(await api('GET', 'spooltag/last')), 'nur Waage an: GET spooltag/last erreichbar (ESP32-Leser)');
  await toggle({ scale: false });
  ok((await api('GET', 'settings')).status === 200, 'aus: GET settings bleibt erreichbar (sonst ließe sich nichts wieder einschalten)');
  ok((await api('GET', 'spools')).status === 200, 'aus: GET spools (keine abschaltbare Funktion) bleibt erreichbar');
  // Scale without login: never successful with a wrong key
  const scale = await fetch(`${S.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': 'wrong' }, body: '{}' });
  ok(scale.status >= 400, `aus: POST scale mit falschem Geräteschlüssel → ${scale.status}`);

  // Exceptions: another enabled function needs the area
  await toggle({ spare_parts: true });
  ok(!locked(await api('GET', 'parts')), 'nur Ersatzteile an: GET parts erreichbar (Wartung zeigt Ersatzteile)');
  await toggle({ spare_parts: false, dryer: true });
  ok(!locked(await api('GET', 'power/config')), 'nur Trockner an: GET power/config erreichbar (Dose zuordnen)');
  ok(locked(await api('GET', 'power/stats')), 'nur Trockner an: GET power/stats gesperrt (Auswertung gehört zu Strom)');
  // reading values from Home Assistant needs its access, and the form with the access saves through power/config
  for (const key of ['printer_sensors', 'humidity']) {
    await toggle({ ...all(false), [key]: true });
    ok(!locked(await api('PUT', 'power/config', {})), `nur ${key} an: Zugang zu Home Assistant speicherbar`);
    ok(locked(await api('GET', 'power/stats')), `nur ${key} an: Auswertung bleibt gesperrt`);
  }
  await toggle({ dryer: false, wishes: true });
  ok(locked(await api('GET', 'library')), 'nur Wünsche an: GET library gesperrt');
  ok(!locked(await api('GET', 'library/1/thumb')), 'nur Wünsche an: Vorschaubild eines Modells nicht gesperrt (Bild am Wunsch)');
} finally {
  S.stop();
}
