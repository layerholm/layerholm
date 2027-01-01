// Comfort: monthly report, ZIP export (Excel + CSV), start page per user; bot: group + file (Telegram only as a stub)
import crypto from 'node:crypto';
import { zipList } from '../layerholm/lib/util/zip3mf.js';
import { createBot } from '../layerholm/lib/bot/bot.js';
import { ok, startServer, client } from './helpers.mjs';
import { BOT_CMD } from './legacy/german-data.mjs';
import { localDay } from './local-day.mjs';
import { README_FILE } from '../layerholm/lib/util/user-file-names.js';
const S = await startServer();
const call = client(S.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const month = localDay().slice(0, 7); // the app's month, not the UTC month (differs after midnight)
  const sp = await call('POST', 'spools', { manufacturer: 'Testa', material: 'PETG', color: 'Rot', weight_g: 1000, price: 20, purchase_date: `${month}-01` });
  await call('POST', 'expenses', { date: `${month}-01`, category: 'Zubehör', description: 'Düse', price: 9.5 });
  const rep = await call('GET', `comfort/report?month=${month}`);
  ok(rep.title.includes(String(new Date().getFullYear())) && rep.data.bought.n === 1 && /Rolle gekauft/.test(rep.text) && /Düse|Ausgaben/.test(rep.text), `Bericht: ${rep.text.replace(/\n/g, ' | ')}`);
  let sendErr = ''; try { await call('POST', `comfort/report?month=${month}`, {}); } catch (e) { sendErr = e.message; }
  ok(/400/.test(sendErr), 'Senden ohne Benachrichtigung → verständlicher Fehler');
  // ZIP
  const zr = await fetch(`${S.B}comfort/all.zip`, { headers: { cookie: call.jar.a } });
  const zbuf = Buffer.from(await zr.arrayBuffer());
  const names = zipList(zbuf).map((e) => e.name || e);
  ok(zr.ok && names.some((n) => /\.xlsx$/.test(n)) && names.includes('csv/Rollen.csv') && names.includes(README_FILE), `ZIP: ${names.slice(0, 8).join(', ')} …`);
  ok(!names.some((n) => /settings|users|sessions/i.test(n)), 'ZIP ohne Einstellungen/Benutzer');
  const xl = names.find((n) => /\.xlsx$/.test(n));
  // xlsx is itself a ZIP – sheets there?
  const { readZipEntries } = await import('../layerholm/lib/util/zip3mf.js');
  const inner = readZipEntries(zbuf, (n) => n === xl, true)[xl];
  const innerNames = zipList(inner).map((e) => e.name || e);
  ok(innerNames.includes('xl/workbook.xml') && innerNames.some((n) => /sheet1\.xml$/.test(n)), `Excel-Mappe: ${innerNames.length} Teile`);
  const wb = readZipEntries(inner, (n) => n === 'xl/workbook.xml')['xl/workbook.xml'];
  ok(/name="Rollen"/.test(wb) && /name="Kosten"/.test(wb), 'Blätter Rollen und Kosten');
  // start page
  await call('PUT', 'comfort/startpage', { page: 'printer' });
  ok((await call('GET', 'comfort/startpage')).page === 'printer', 'Startseite gespeichert');
  let bad = ''; try { await call('PUT', 'comfort/startpage', { page: '../x' }); } catch (e) { bad = e.message; }
  ok(/400/.test(bad), 'ungültige Startseite abgelehnt');
  void sp;
} catch (e) { console.log('FEHLER', e.message); process.exitCode = 1; }
finally { await S.stop(); const errs = S.log().split('\n').filter((l2) => /error|exception/i.test(l2)); if (errs.length) console.log('Log:', errs.slice(0, 8).join('\n')); }

// ---------- Bot with a Telegram fake ----------
const sent = [];
const realFetch = globalThis.fetch;
/**
 * Fake the Telegram interface: deliver files, collect sent messages in "sent".
 * @param {string|URL} url address
 * @param {RequestInit} [opt] options
 * @returns {Promise<Response>} made-up response
 */
globalThis.fetch = async (url, opt = {}) => {
  const u = String(url);
  if (u.includes('/getFile')) return new Response(JSON.stringify({ ok: true, result: { file_path: 'documents/x.gcode' } }));
  if (u.includes('/file/bot')) return new Response('; gcode\nG1 X1\n');
  let body = {}; try { body = JSON.parse(opt.body); } catch { /* FormData */ }
  sent.push({ method: u.split('/').pop(), body });
  return new Response(JSON.stringify({ ok: true, result: {} }));
};
let pending = null, queued = null;
const feats = { tg_group: true, tg_file: true };
const bot = createBot({ getConfig: () => ({}), getKi: () => ({}), log: { error() {} },
  data: { feat: (k) => feats[k] !== false, groupPending: (c, t) => { pending = { c, t }; }, queueFile: async (buf, name) => { queued = { len: buf.length, name }; return { file: name, plates: 1 }; },
    spools: () => [], rest: () => 0, ams: () => [], live: () => ({}), printers: () => [] } });
const cfg = { tg_token: '1:x', tg_chat: '100', tg_group: '', app_url: '' };
await bot._handle(cfg, { chat: { id: -6, type: 'group', title: 'Familie' }, from: { id: 999 }, text: BOT_CMD.group });
ok(!pending, 'Fremder schreibt die Gruppen-Anweisung → nicht angenommen');
await bot._handle(cfg, { chat: { id: -5, type: 'group', title: 'Familie' }, from: { id: 100 }, text: BOT_CMD.group });
ok(pending && pending.c === '-5' && pending.t === 'Familie', 'Besitzer meldet die Gruppe mit dem Gruppen-Befehl');
await bot._handle({ ...cfg, tg_group: '-5' }, { chat: { id: -5, type: 'group' }, text: BOT_CMD.image });
ok(/In der Gruppe gehen/.test(sent[sent.length - 1].body.text || ''), 'Gruppe: Bild-Befehl (Kamera) gesperrt');
let before = sent.length;
await bot._handle({ ...cfg, tg_group: '-5' }, { chat: { id: -5, type: 'group' }, text: 'wo ist petg' });
ok(sent.length === before, 'Gruppe: freier Text wird ignoriert');
before = sent.length;
await bot._handle({ ...cfg, tg_group: '-5' }, { chat: { id: -5, type: 'group' }, text: BOT_CMD.help });
ok(sent.length > before && String(sent[sent.length - 1].body.chat_id) === '-5', 'Gruppe: Befehl beantwortet');
await bot._handle(cfg, { chat: { id: 100, type: 'private' }, document: { file_name: 'part.gcode', file_id: 'f', file_size: 20 } });
ok(queued && queued.name === 'part.gcode' && /Warteschlange/.test(sent[sent.length - 1].body.text), 'Datei an den Bot → Warteschlange');
await bot._handle(cfg, { chat: { id: 100, type: 'private' }, document: { file_name: 'foto.jpg', file_id: 'f' } });
ok(/keine geslicte/.test(sent[sent.length - 1].body.text), 'falsche Datei abgelehnt');
queued = null;
await bot._handle({ ...cfg, tg_group: '-5' }, { chat: { id: -5, type: 'group' }, document: { file_name: 'part.gcode', file_id: 'f' } });
ok(!queued, 'Datei aus der Gruppe wird nicht übernommen');
await bot._handle(cfg, { chat: { id: 777, type: 'private' }, text: BOT_CMD.stock });
ok(/privaten/.test(sent[sent.length - 1].body.text || ''), 'fremder Chat abgewiesen');
globalThis.fetch = realFetch;
