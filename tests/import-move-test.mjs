// Move from Spoolman, Bambuddy and CSV: export files, Spoolman address (home network only, read only), duplicates, types, undo, limits, formulas
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const spoolmanList = [
  { id: 1, registered: '2025-03-01T10:00:00Z', price: 21.5, initial_weight: 1000, remaining_weight: 640, used_weight: 360, location: 'Regal A',
    comment: 'Charge A', archived: false,
    filament: { name: 'PLA Matte Blau', material: 'PLA', vendor: { name: 'Polymaker' }, color_hex: '2244AA', settings_extruder_temp: 215, settings_bed_temp: 60 } },
  { id: 2, registered: '2025-04-02T10:00:00Z', initial_weight: 1000, remaining_weight: 1000, used_weight: 0, archived: false,
    filament: { name: 'PETG Schwarz', material: 'PETG', vendor: { name: 'eSun' }, color_hex: '000000', price: 17.9, settings_extruder_temp: 240, settings_bed_temp: 75 } },
  { id: 3, archived: true, filament: { name: 'Alt', material: 'ABS', vendor: { name: 'Alt' } } },
];
// Fake Spoolman on this machine; remembers which requests arrived (read only)
const seen = [];
const spoolman = http.createServer((req, res) => {
  seen.push(`${req.method} ${req.url}`);
  if (req.url.startsWith('/redirect')) { res.writeHead(302, { location: 'http://203.0.113.9/api/v1/spool' }); res.end(); return; }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(spoolmanList));
});
await new Promise((r) => spoolman.listen(0, '127.0.0.1', r));
const sport = spoolman.address().port;
const S = await startServer();
const call = client(S.H, { strictMode: true });
/**
 * Upload a file (preview), throw errors.
 * @param {string} name file name
 * @param {string} text content
 * @returns {Promise<any>} preview
 */
function raw(name, text) {
  return call('POST', `import/file?name=${encodeURIComponent(name)}&kind=spools`, Buffer.from(text), 'a', 'application/octet-stream');
}
/**
 * Upload a file and return the whole answer with status.
 * @param {string} name file name
 * @param {string} text content
 * @returns {Promise<any>} Answer with status and body
 */
function rawAnswer(name, text) {
  return call.plain('POST', `import/file?name=${encodeURIComponent(name)}&kind=spools`, Buffer.from(text), 'a', 'application/octet-stream');
}
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });

  // ---- Spoolman: export as a JSON file ----
  const pj = await raw('spools.json', JSON.stringify(spoolmanList));
  ok(pj.count === 2 && pj.skipped === 0, `Spoolman-JSON: ${pj.count} Rollen, archivierte fehlen (${pj.skipped} übersprungen)`);
  ok(pj.view[0].title === 'Polymaker PLA Matte Blau' || /Polymaker PLA/.test(pj.view[0].title), `Vorschau: ${pj.view[0].title} | ${pj.view[0].sub}`);
  ok(/Rest 640 g/.test(pj.view[0].sub) && /Regal A/.test(pj.view[0].sub) && /21,50/.test(pj.view[0].sub), `Restgewicht, Ort und Preis in der Vorschau: ${pj.view[0].sub}`);
  const run = await call('POST', 'import/run', { token: pj.token, mapping: pj.mapping });
  ok(run.created === 2 && run.sorts === 2, `Import: ${run.created} Rollen, ${run.sorts} Sorten`);
  const spools = await call('GET', 'spools');
  const blue = spools.find((s) => s.manufacturer === 'Polymaker');
  const blueFields = blue ? [blue.remaining_g, blue.location, blue.price, blue.color_hex] : [];
  ok(JSON.stringify(blueFields) === JSON.stringify([640, 'Regal A', 21.5, '#2244aa']), `Rolle übernommen: ${JSON.stringify(blueFields)}`);
  const sorts = await call('GET', 'sorts');
  const sortBlue = sorts.find((s) => s.manufacturer === 'Polymaker');
  const sortTemps = sortBlue ? [String(sortBlue.nozzle_temp), String(sortBlue.bed_temp)] : [];
  ok(sortTemps.join() === '215,60', `Sorte mit Temperaturen: ${sortTemps}`);

  // ---- duplicates ----
  const again = await raw('spools.json', JSON.stringify(spoolmanList));
  ok(again.count === 0 && again.duplicates === 2, `Zweiter Lauf: ${again.count} neu, ${again.duplicates} Dubletten`);
  const refused = await call.plain('POST', 'import/run', { token: again.token, mapping: again.mapping });
  ok(refused.status === 400 && /schon vorhanden/.test(refused.body.error), `Nur Dubletten: abgelehnt (${refused.body.error})`);
  const withDup = await call('POST', 'import/run', { token: again.token, mapping: again.mapping, skip_duplicates: false, dry: true });
  ok(withDup.count === 2, `Dubletten mitnehmen: ${withDup.count} würden angelegt`);

  // ---- Undo: spools and types ----
  const undo = await call('POST', 'import/undo');
  ok(undo.removed === 2 && undo.kept === 0, 'Rückgängig: beide Rollen weg');
  ok((await call('GET', 'spools')).length === 0, 'keine Rolle mehr');
  ok(!(await call('GET', 'sorts')).some((s) => s.manufacturer === 'Polymaker'), 'Sorte aus dem Import ist mit weg');

  // ---- Spoolman: CSV-Export ----
  const csv = 'id,registered,price,initial_weight,remaining_weight,used_weight,location,archived,filament.name,filament.vendor.name,filament.material,'
    + 'filament.color_hex,filament.settings_extruder_temp,filament.settings_bed_temp\n'
    + '1,2025-03-01T10:00:00Z,19.9,1000,500,500,Box 2,false,Silk Gold,SUNLU,PLA,D4AF37,210,55\n';
  const pc = await raw('export.csv', csv);
  ok(pc.count === 1 && /SUNLU PLA Silk Gold/.test(pc.view[0].title) && /Rest 500 g/.test(pc.view[0].sub), `Spoolman-CSV: ${pc.view[0].title} | ${pc.view[0].sub}`);

  // ---- Bambuddy-CSV ----
  const bud = 'id,material,subtype,brand,color_name,rgba,label_weight,core_weight,weight_used,cost_per_kg,storage_location,note,remaining\n'
    + '1,PLA,Basic,Bambu Lab,Jade White,FFFFFFFF,1000,250,250,19.99,Regal 1,erste Rolle,750\n'
    + '2,PETG,,,Grau,8A8D8F,750,250,0,24,,,750\n';
  const pb = await raw('bambuddy.csv', bud);
  ok(pb.count === 2, `Bambuddy-CSV erkannt: ${pb.count} Rollen`);
  const first = pb.view[0];
  ok(/Bambu Lab PLA Basic Jade White/.test(first.title) && /Rest 750 g/.test(first.sub) && /19,99/.test(first.sub) && /Regal 1/.test(first.sub),
    `Bambuddy Zeile 1: ${first.title} | ${first.sub}`);
  ok(/Unbekannt PETG Grau/.test(pb.view[1].title) && /750 g · neue Rolle/.test(pb.view[1].sub) && /18,00/.test(pb.view[1].sub),
    `Bambuddy Zeile 2: ${pb.view[1].title} | ${pb.view[1].sub}`);

  // ---- CSV: formulas stay text ----
  const evil = 'Hersteller;Material;Farbe;Notiz\n=cmd|\' /C calc\'!A0;PLA;+SUM(1+1);@HYPERLINK("http://x")\n\'-2+3;PETG;-Rot;\n';
  const pe = await raw('evil.csv', evil);
  const re = await call('POST', 'import/run', { token: pe.token, mapping: pe.mapping });
  const stored = (await call('GET', 'spools')).filter((s) => /cmd|SUM|2\+3|HYPERLINK|Rot/.test(JSON.stringify(s)));
  const texts = stored.map((x) => [x.manufacturer, x.color, x.notes].join('|')).sort();
  ok(re.created === 2 && texts.join(' / ') === '-2+3|-Rot| / =cmd|\' /C calc\'!A0|+SUM(1+1)|@HYPERLINK(http://x)', `Texte wie geschrieben: ${texts.join(' / ')}`);
  const exported = String(await call('GET', 'export/stock.csv'));
  ok(!/(^|;)"?[=+\-@][^;]*(cmd|SUM|HYPERLINK|Rot|2\+3)/m.test(exported) && /'=cmd/.test(exported), 'der Export entschärft jede Formel');

  // ---- limits ----
  const many = `Hersteller;Material\n${'A;PLA\n'.repeat(5001)}`;
  const big = await rawAnswer('many.csv', many);
  ok(big.status === 400 && /Zu viele Zeilen/.test(big.body.error), `5001 Zeilen: abgelehnt (${big.body.error})`);
  const bad = await rawAnswer('broken.json', '{"a": [1,2');
  ok(bad.status === 400 && /nicht lesbar/.test(bad.body.error), `kaputtes JSON: ${bad.body.error}`);
  const wrong = await rawAnswer('wrong.json', '{"hello":"world"}');
  ok(wrong.status === 400, `fremdes JSON: ${wrong.body.error}`);

  // ---- Spoolman address ----
  const live = await call('POST', 'import/spoolman', { url: `http://127.0.0.1:${sport}` });
  ok(live.count === 2 && seen.every((x) => x.startsWith('GET ')) && seen.length === 1, `Spoolman live: ${live.count} Rollen, Anfragen ${seen.join(', ')}`);
  const outside = await call.plain('POST', 'import/spoolman', { url: 'http://8.8.8.8:7912' });
  ok(outside.status === 400 && /Heimnetz/.test(outside.body.error), `öffentliche Adresse abgelehnt (${outside.body.error})`);
  const redirected = await call.plain('POST', 'import/spoolman', { url: `http://127.0.0.1:${sport}/redirect` });
  ok(redirected.status === 400 && !seen.some((x) => x.includes('203.0.113')), `Weiterleitung ins Internet wird nicht gefolgt (${redirected.body.error})`);
  ok(seen.every((x) => x.startsWith('GET ')), 'Spoolman nur gelesen');
} finally { spoolman.close(); await S.stop(); }
