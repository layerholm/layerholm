// Settings › empty spools: "BambuLab" and "Bambu Lab" are one maker and one line, a typed weight stays, stored own values survive.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
/** Lines of the settings page for this maker and size. @param {number} [size] */
const lines = async (size = 1000) => (await call('GET', 'spool_tare')).body.filter((r) => /bambu ?lab/i.test(r.manufacturer) && r.weight_g === size);
/** Save one line. @param {string} manufacturer @param {number|null} grams @param {number} [size] */
const save = (manufacturer, grams, size = 1000) => call('PUT', 'spool_tare', { items: [{ manufacturer, weight_g: size, grams }] });
/** Write into the database behind the app. @param {string} sql */
function db(sql) { const d = new DatabaseSync(path.join(S.data, 'layerholm.db')); d.exec(sql); d.close(); }
try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  ok((await lines())[0]?.manufacturer === 'Bambu Lab', 'a new installation presets "Bambu Lab"');

  // an older database: the preset under "BambuLab", the rolls say "Bambu Lab"
  db("DELETE FROM spool_tare WHERE manufacturer LIKE 'bambu%'; INSERT INTO spool_tare VALUES ('BambuLab', 237)");
  await setFeatures(call, { scale: true });
  await call('PUT', 'scale/config', { level2: true });
  const id = (await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA', weight_g: 1000 })).body.id;
  await call('POST', 'spools', { manufacturer: 'BambuLab', material: 'PLA', weight_g: 1000 });
  let l = await lines();
  const got = JSON.stringify(l.map((r) => [r.manufacturer, r.own, r.spools]));
  ok(l.length === 1 && l[0].manufacturer === 'Bambu Lab' && l[0].own === 237 && l[0].spools === 2, `one line with both rolls (${got})`);

  await save('Bambu Lab', 250);
  l = await lines();
  ok(l.length === 1 && l[0].own === 250, `the typed weight stays (${l[0]?.own})`);
  /** Empty-spool weight the scale takes. */
  const weigh = async () => (await call('POST', 'scale', { grams: 700, spool_id: id })).body.tare;
  ok(await weigh() === 250, 'and the scale uses it');

  // both spellings stored: the entered value wins over the preset, nothing is deleted by reading
  db("DELETE FROM spool_tare WHERE manufacturer LIKE 'bambu%'; INSERT INTO spool_tare VALUES ('BambuLab', 244), ('Bambu Lab', 237)");
  ok((await lines())[0].own === 244 && await weigh() === 244, 'an entered value under the other spelling is the one that counts');
  const d = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  ok(d.prepare("SELECT COUNT(*) AS n FROM spool_tare WHERE manufacturer LIKE 'bambu%'").get().n === 2, 'reading changes nothing');
  d.close();
  await save('Bambu Lab', null);
  ok((await lines())[0].own === null, 'an emptied field does not come back with the other spelling');

  await save('BambuLab', 800, 3000);
  await save('Bambu Lab', 820, 3000);
  l = await lines(3000);
  ok(l.length === 1 && l[0].own === 820, `3 kg: one line too (${JSON.stringify(l.map((r) => r.own))})`);
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
