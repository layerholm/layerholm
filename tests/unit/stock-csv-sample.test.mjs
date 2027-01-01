// The stock CSV marks samples in its column "Probe"; the own import reads the mark back, files without the column still work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewApp } from './lh-app.helpers.mjs';

/** Import a CSV file as the page does it. @param {any} call @param {string} csv */
async function load(call, csv) {
  const read = await call('POST', 'import/file?name=stock.csv&kind=spools', Buffer.from(csv), 'a', 'application/octet-stream');
  const run = await call('POST', 'import/run', { token: read.body.token, mapping: read.body.mapping });
  assert.ok(run.status < 300, run.text);
}

test('the sample mark goes out in the CSV and comes back', async () => {
  const { app, must, call } = await reviewApp();
  try {
    const spool = { manufacturer: 'Small Ltd', material: 'PLA', weight_g: 1000, price: 20 };
    await must('POST', 'spools', { ...spool, color: 'Rot' });
    await must('POST', 'spools', { ...spool, color: 'Blau', weight_g: 50, price: 5, is_sample: true });
    const csv = (await call('GET', 'export/stock.csv')).text;
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
    assert.ok(lines[0].endsWith(';Probe;Weitere Farben;Rollennummer;Verliehen an'), lines[0]);
    const probe = lines[0].split(';').indexOf('Probe');
    assert.deepEqual(lines.slice(1).map((l) => [l.split(';')[2], l.split(';')[probe]]).sort(), [['Blau', 'ja'], ['Rot', '']]);
    for (const s of await must('GET', 'spools')) await must('DELETE', `spools/${s.id}`);
    await load(call, csv);
    assert.deepEqual((await must('GET', 'spools')).map((s) => [s.color, Number(s.is_sample)]).sort(), [['Blau', 1], ['Rot', 0]]);
    await load(call, 'Hersteller;Material;Farbe\r\nOld Ltd;PETG;Gelb');
    assert.equal((await must('GET', 'spools')).find((s) => s.color === 'Gelb').is_sample, 0);
  } finally { await app.stop(); }
});
