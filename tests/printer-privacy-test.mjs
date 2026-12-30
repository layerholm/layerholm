// Printer and camera addresses, serial numbers and IDs stay with the admin.
// One server for all parts, run in this order: the camera error part overwrites the address of every printer.
import { ok, setFeatures, sharedServer } from './helpers.mjs';
import crypto from 'node:crypto';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { CAMERA_LABEL, CAMERA_LOG_AREA } from '../layerholm/lib/camera/extra-camera.js';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'printer-privacy-password' });

// ---------- view-printer-secrets ----------
// sicher2-F6: the printer's IP address and serial number go only to admins, not to view-only users (also not via printer/config, printers, printer/list).
{
  const S = s;
  const api = peer();
  const PW = randomBytes(9).toString('hex');
  const IP = '10.77.66.55', SERIAL = '01P00A000000042', FOUND = '10.77.66.56', BEFORE = '10.77.66.54';
  try {
    for (const [name, role, who] of [['nurlesen', 'view', 'v'], ['halle', 'workshop', 'w']]) {
      await api('POST', 'users', { name, password: PW, role });
      await api('POST', 'auth/login', { name, password: PW }, who);
    }
    const printer = (await api('GET', 'printers')).body[0];
    ok((await api('PUT', 'printer/config', { id: printer.id, ip: IP, serial: SERIAL })).status === 200, 'Drucker mit IP und Seriennummer');
    // legacy settings from the single-printer era (still present in old databases)
    const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
    const put = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    put.run('printer_ip', JSON.stringify(IP)); put.run('printer_serial', JSON.stringify(SERIAL));
    // a printer that was looked for and found under another address
    db.prepare('UPDATE printers SET ip_found = ?, ip_before = ? WHERE id = ?').run(FOUND, BEFORE, printer.id);
    db.close();
    await setFeatures(api, { printer_relocate: true });
    /**
     * Which responses contain the IP or serial number?
     * @param {string} who account
     * @returns {Promise<string[]>} paths with a hit
     */
    async function leaks(who) {
      const out = [];
      for (const p of ['settings', 'printer/config', 'printers', 'printer/list', 'printer/live', 'printer/raw']) {
        const r = await api('GET', p, undefined, who);
        if ([IP, SERIAL, FOUND, BEFORE].some((x) => r.text.includes(x))) out.push(p);
      }
      return out;
    }
    const view = await leaks('v');
    ok(view.length === 0, `„Nur ansehen“ sieht weder IP noch Seriennummer (Treffer: ${view.join(', ') || 'none'})`);
    const admin = await api('GET', 'settings');
    ok(admin.text.includes(IP) && admin.text.includes(SERIAL), 'Gegenprobe: Admin sieht die alten Werte in den Einstellungen');
    ok((await api('GET', 'printer/config')).text.includes(IP), 'Gegenprobe: Admin sieht die IP unter printer/config');
    ok((await api('GET', 'settings', undefined, 'w')).status === 200, 'Werkstatt liest die Einstellungen weiter');
    ok((await leaks('w')).includes('printer/list'), 'Gegenprobe: Werkstatt sieht den Hinweis auf die neue Adresse');
    ok((await leaks('w')).includes('printers'), 'Gegenprobe: Werkstatt (Druckerrechte) sieht die Druckerliste mit Adresse wie bisher');
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- extra-camera-spools ----------
// Address of the extra camera for admins only (counter-test run 4, B1/B3): many IP cameras want credentials in the query
// (?user=…&password=…). So only an admin sees the address: via GET printer/config (admin only, lib/auth/auth.js) and the
// printer list GET printers (lib/db/tables-routes.js stripPrinter). Workshop and "view only" get at most kamera_set.
// Setting and changing the address is in the log, without the address itself.
{
  const call = peer();
  const PW = crypto.randomBytes(9).toString('hex');
  const SECRET = 'KameraGeheim1';
  const CAMERA = `http://192.0.2.77/cgi-bin/api.cgi?cmd=Snap&user=admin&password=${SECRET}`;

  /**
   * Entries of the log (table app_log) for the extra camera.
   * @returns {Array<{ text: string, user: string|null }>}
   */
  function printerLog() {
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    try { return /** @type {any[]} */ (db.prepare('SELECT text, user FROM app_log WHERE area = ? AND text LIKE ? ORDER BY id').all(CAMERA_LOG_AREA,
      `${CAMERA_LABEL}%`)); } finally { db.close(); }
  }

  try {
    const st = (await call('GET', 'settings')).body;
    await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), extra_camera: true } } });
    for (const [name, role] of [['shop', 'workshop'], ['viewer', 'view']]) {
      await call('POST', 'users', { name, password: PW, role });
      await call('POST', 'auth/login', { name, password: PW }, name);
    }
    const pid = (await call('GET', 'printers')).body[0].id;
    const set = await call('PUT', 'printer/config', { id: pid, camera_url: CAMERA });
    ok(set.status === 200 && set.body.camera_url === CAMERA, `Admin setzt die Zusatzkamera (${set.status})`);
    ok((await call('GET', `printer/config?id=${pid}`)).body.camera_url === CAMERA, 'Admin: printer/config mit Adresse');
    const adminList = (await call('GET', 'printers')).body.find((p) => p.id === pid);
    ok(adminList.camera_url === CAMERA && !('code' in adminList), 'Admin: Drucker-Liste mit Adresse, ohne Zugangscode');

    for (const who of ['shop', 'viewer']) {
      const cfg = await call('GET', `printer/config?id=${pid}`, undefined, who);
      ok(cfg.status === 403 && !JSON.stringify(cfg.body).includes(SECRET), `${who}: printer/config gesperrt (${cfg.status})`);
      const list = await call('GET', 'printers', undefined, who);
      const one = await call('GET', `printers/${pid}`, undefined, who);
      ok(list.status === 200 && !JSON.stringify(list.body).includes(SECRET) && !JSON.stringify(one.body).includes(SECRET),
        `${who}: Drucker-Liste und einzelner Drucker ohne Kamera-Adresse`);
      const line = list.body.find((p) => p.id === pid);
      ok(line && !('camera_url' in line) && line.camera_set === true, `${who}: nur kamera_set`);
      ok(!JSON.stringify((await call('GET', 'printer/list', undefined, who)).body).includes(SECRET), `${who}: printer/list ohne Adresse`);
    }

    // B3: setting, changing and removing are in the log – with printer name and user, without the address
    await call('PUT', 'printer/config', { id: pid, camera_url: CAMERA });
    await call('PUT', 'printer/config', { id: pid, camera_url: `${CAMERA}x` });
    await call('PUT', 'printer/config', { id: pid, camera_url: '' });
    const entries = printerLog();
    const name = adminList.name;
    ok(entries.length === 3 && entries.filter((e) => e.text === `Zusatzkamera geändert: ${name}`).length === 2
      && entries[2].text === `Zusatzkamera entfernt: ${name}` && entries.every((e) => e.user === 'chef'),
    `Protokoll: zweimal geändert, einmal entfernt, gleiche Adresse kein Eintrag (${entries.map((e) => e.text).join(' | ')})`);
    ok(!JSON.stringify(entries).includes(SECRET) && !JSON.stringify(entries).includes('192.0.2.77'), 'Protokoll ohne die Adresse');
  } catch (err) {
    ok(false, `Abbruch: ${err.stack}`);
  } finally {
    const errs = s.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError/.test(x));
    ok(!errs.length, `keine Programmfehler im Log${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
  }
}

// ---------- camera-error-address ----------
// Test run 9 (pass 4, A9d-03): GET printers hides the printer address from "view only" and API keys (A9b-05),
// the error message of GET printer/snapshot (502 "Kamera: connect ... 192.0.2.77:6000") still revealed it.
// Now it says "Drucker" there; admin still sees the message in full. The test environment blocks the network - never a real printer.
// A9d-04: device_id (formerly geraet_kennung) and installation_id were in GET settings (also for view only) - that let a foreign
// package pass as "from this machine". Counter-probe (6270ce5): IP visible, IDs in settings.
{
  const call = peer();
  const IP = '192.0.2.77';
  const PW = crypto.randomBytes(9).toString('hex');
  try {
    await setFeatures(call, { api_keys: true }, 'a');
    const dr = await call('POST', 'printers', { name: 'Testdrucker' }, 'a');
    const w = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    try { w.prepare('UPDATE printers SET ip = ?, serial = ?, code = ?').run(IP, 'SNTEST0000001', '12345678'); } finally { w.close(); }
    ok(dr.status === 201, `Drucker angelegt (${dr.status})`);
    await call('POST', 'users', { name: 'reader', password: PW, role: 'view' }, 'a');
    await call('POST', 'auth/login', { name: 'reader', password: PW }, 'v');
    const key = (await call('POST', 'interface/keys', { name: 'tablet', rights: 'read' }, 'a')).body.key;
    const filePath = `printer/snapshot?printer=${dr.body.id}`;
    const admin = await call('GET', filePath, undefined, 'a');
    const view = await call('GET', filePath, undefined, 'v');
    const withKey = await fetch(`${s.H}/api/${filePath}`, { headers: { authorization: `Bearer ${key}` } });
    const keyText = await withKey.text();
    ok(admin.status === 502 && view.status === 502 && withKey.status === 502, `Kamera nicht erreichbar → 502 (${admin.status}, ${view.status}, ${withKey.status})`);
    ok(!JSON.stringify(view.body).includes(IP), `Nur ansehen: keine Adresse (${JSON.stringify(view.body).slice(0, 140)})`);
    ok(!keyText.includes(IP), `Lese-Schlüssel: keine Adresse (${keyText.slice(0, 140)})`);
    ok(JSON.stringify(admin.body).includes(IP), `Admin sieht die Meldung unverändert (${JSON.stringify(admin.body).slice(0, 140)})`);
    // A9e-05: a hostname (or IPv6) of the printer also stays hidden from view only
    const w2 = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    try { w2.prepare('UPDATE printers SET ip = ?').run('printer-workshop.invalid'); } finally { w2.close(); }
    const ans2 = await call('GET', filePath, undefined, 'v');
    ok(ans2.status === 502 && !JSON.stringify(ans2.body).includes('printer-workshop'), `Nur ansehen: kein Hostname (${JSON.stringify(ans2.body).slice(0, 140)})`);
    // A9d-04: device ID and installation ID do not go to the browser (not even to view only or keys)
    const setting = [await call('GET', 'settings', undefined, 'a'), await call('GET', 'settings', undefined, 'v')].map((r) => r.body);
    ok(setting.every((e) => e && !('device_id' in e) && !('installation_id' in e)), 'A9d-04: keine Kennungen in GET settings');
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

await s.stop();
