// k13b-02/03/05..10: the statements about data, recipients and files in the documents for operators and guests. The defaults
// named in the register are compared with the constants of the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/** A file of the repository. @param {string} rel @returns {string} */
const read = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** The table row of a document that starts like this. @param {string} text @param {string} start @returns {string} */
const row = (text, start) => text.split('\n').find((l) => l.startsWith(`| ${start}`)) ?? '';
const register = read('docs/legal/PROCESSING-RECORD.md');
/** A number that stands behind a name in a source file. @param {string} rel @param {RegExp} pattern @returns {string} */
const constant = (rel, pattern) => read(rel).match(pattern)?.[1] ?? assert.fail(`${rel}: ${pattern}`);

// source guard: legal text against code constants
test('register: receipt archive, camera, print archive and AI access are listed with the defaults of the code', () => {
  const keep = constant('layerholm/lib/billing/receipt-archive.js', /DEFAULT_CUSTOMERS = \{[^}]*keep: (\d+)/);
  const days = constant('layerholm/lib/camera/timelapse.js', /DEFAULT_KEEP_DAYS = (\d+)/);
  const mb = constant('layerholm/lib/db/storage.js', /storage_archive_max_mb: (\d+)/);
  assert.ok(row(register, 'Belegarchiv').includes(`Vorgabe ${keep}`));
  assert.ok(row(register, 'Kamera und Zeitraffer').includes(`${days} Tage`));
  assert.ok(row(register, 'Druckarchiv').includes(`${mb} MB`));
  assert.match(row(register, 'KI-Assistent-Schnittstelle'), /MCP/);
});

// source guard: legal texts
test('cloud AI: register and component list name everything that goes out, redaction only for mails and receipts', () => {
  const cloud = row(register, 'Cloud-KI');
  for (const part of [/Bestellmails/, /Spulen-Etiketts/, /Preisprüfung/, /Telegram-Fragen/, /Ausgaben/]) assert.match(cloud, part);
  for (const f of ['docs/legal/THIRD-PARTY.md', 'layerholm/THIRD-PARTY.md']) {
    const ai = row(read(f), 'KI-Anbieter');
    assert.match(ai, /Telegram-Fragen/, f);
    assert.match(ai, /nur aus Bestellmails und Kaufbelegen/, f);
  }
});

// source guard: texts guests read
test('guests: privacy text and sample policy name the notification services and no longer deny any passing on', () => {
  const gateway = read('layerholm/gateway/public/privacy-text.js'), sample = read('layerholm/public/legal-texts.js');
  for (const text of [gateway, sample]) for (const service of [/Telegram/, /ntfy/, /Webhook/]) assert.match(text, service);
  assert.doesNotMatch(gateway, /keine Weitergabe/);
});

// source guard: legal text; the code leaves names out of dunning and lending messages (tests of the notifications)
test('register: messages carry titles, person names only if a title holds them', () => {
  const messages = row(register, 'Telegram, ntfy');
  assert.match(messages, /Personennamen stehen nur darin, wenn sie in diesen Titeln stehen/);
  assert.doesNotMatch(messages, /Kunden oder Gästen/);
});

// source guard: two documents with the same statements
test('disclaimer: idle switch-off and the secrets that reach the browser, as handbook and SECURITY.md say', () => {
  const disclaimer = read('docs/legal/DISCLAIMER.md'), security = read('SECURITY.md');
  assert.match(disclaimer, /Leerlauf-Abschaltung/);
  assert.doesNotMatch(disclaimer, /gehen nie an den Browser/);
  for (const secret of [/Schlüssel der Waage/, /API-Schlüssel/, /Webhook-Geheimnisse/, /Wiederherstellungscode/]) for (const t of [disclaimer, security]) assert.match(t, secret);
});

// source guard: documents
test('SECURITY.md and the add-on docs say that Docker and the add-on hide where a request comes from', () => {
  const sentence = read('SECURITY.md').split('die App lehnt Anfragen aus dem Internet ohne HTTPS ab.')[1]?.slice(0, 260) ?? '';
  assert.match(sentence, /Docker[\s\S]*Home-Assistant-Add-on[\s\S]*3000/);
  assert.match(read('homeassistant/layerholm/DOCS.md'), /Port 3000 und 8443 nie ins Internet/);
});
