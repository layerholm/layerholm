// Shortcut for first-time users (audit run 6, Lb6-0 to Lb6-6, decision 9): fresh installation without preset storage locations; a storage location can
// be created directly; a serial number with spaces is accepted, a wrong one explains what it must look like; the pages deliver
// "+ Neuer Lagerort …" (+ New storage location), the shortcut and "Druck erfassen" (capture print). The operation itself was checked in Edge (375 and 1280 px).
// Printer address 192.0.2.10 = documentation network (no real device). Run: node tests/shortcut-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const places = (await call('GET', 'locations')).body;
  ok(Array.isArray(places) && places.length === 0, `frische Installation ohne vorbelegte Lagerorte (${places.length})`);
  ok((await call('POST', 'locations', { name: 'Regal Keller' })).status < 300, 'eigener Lagerort angelegt');
  const gut = await call('PUT', 'printer/config', { iface: 'bambu', ip: '192.0.2.10', serial: '01P 00A 1234 5678', enabled: false });
  ok(gut.status === 200 && gut.body.serial === '01P00A12345678', `Seriennummer mit Leerzeichen angenommen (${gut.status} ${gut.body.serial})`);
  const wrong = await call('PUT', 'printer/config', { iface: 'bambu', ip: '192.0.2.10', serial: 'AB-12', enabled: false });
  ok(wrong.status === 400 && /8 bis 20 Buchstaben und Ziffern/.test(wrong.body.error), `falsche Nummer erklärt das Format (${wrong.body.error})`);
  // Audit run 6, BT6-8: a JSON object is not a password (it used to become "[object Object]")
  const object = await call('POST', 'users', { name: 'object', password: { a: 'bbbbbbbbbbbb' }, role: 'workshop' });
  ok(object.status === 400, `Objekt als Passwort abgelehnt (${object.status} ${JSON.stringify(object.body)})`);
  const text = async (file) => (await fetch(`${s.H}/${file}`)).text();
  ok((await text('stock-basics.js')).includes('+ Neuer Lagerort …') &&
    (await text('locations.js')).includes('function locationsNewInSelection'), '„+ Neuer Lagerort …“ ausgeliefert');
  const auth = await text('setup.js');
  const toStock = auth.slice(auth.indexOf('function authShortcutToStock'), auth.indexOf('function authShortcutToStock') + 200);
  ok(toStock.includes("authShortcutSet('role');") && toStock.includes("location.hash = '#stock'") && !auth.includes("location.hash = '#goods-receipt'"),
    'Assistent endet bei der ersten Rolle, nicht im Wareneingang');
  ok((await text('printer.js')).includes("['record', 'Druck erfassen']") && (await text('printer-page.js')).includes('+ Drucker hinzufügen'), 'Reiter „Druck erfassen“, Knopf „+ Drucker hinzufügen“');
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
