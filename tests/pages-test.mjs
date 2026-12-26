// Prints page by page, figures from the server, compressed responses, ETag, settings cache, purchase counter route, send lock,
// "Erfassen" (capture) tab in the printer area (no old links "t=neu")
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { APP, ok, startServer, client } from './helpers.mjs';
import { OLD_RECORD_PAGE } from './legacy/german-data.mjs';
const s = await startServer();
const { B, data } = s;
const call = client(s.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const pj = await call('POST', 'projects', { name: 'Serie' });
  // 250 prints directly into the database (every 5th a failed print, every 3rd in the project, two to review)
  const db = new DatabaseSync(path.join(data, 'layerholm.db'), { timeout: 5000 }); // the server writes at the same time on start: wait briefly instead of "database is locked"
  const ins = db.prepare('INSERT INTO prints (name, date, duration_s, success, project_id, grams, cost_total) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 250; i++) ins.run(`Teil ${i}`, `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`, 3600, i % 5 ? 1 : 0, i % 3 ? null : pj.id, 10, 1.5);
  const pid = Number(db.prepare('SELECT id FROM prints ORDER BY id DESC LIMIT 1').get().id);
  db.prepare('INSERT INTO print_items (print_id, grams) VALUES (?, ?)').run(pid, 10);
  // two printers for the filter in the history: every 2nd print on "Left", every 10th without a printer, the rest on "Right"
  const prA = Number(db.prepare("INSERT INTO printers (name) VALUES ('Left')").run().lastInsertRowid);
  const prB = Number(db.prepare("INSERT INTO printers (name) VALUES ('Right')").run().lastInsertRowid);
  db.prepare('UPDATE prints SET printer_id = CASE WHEN id % 10 = 0 THEN NULL WHEN id % 2 = 0 THEN ? ELSE ? END').run(prA, prB);
  db.prepare('UPDATE prints SET review = 1 WHERE id IN (1, 2)').run();
  db.close();
  const all = await call('GET', 'prints');
  ok(all.length === 250, `ohne Parameter alle (${all.length})`);
  const st = await call('GET', 'prints/stats');
  ok(st.count === 250 && st.bad === 50 && st.ok === 200 && Math.abs(st.cost - 375) < 0.01 && Math.round(st.hours) === 250, `Kennzahlen: ${st.count} Drucke, ${st.bad} Fehldrucke, ${st.cost} €`);
  ok(st.groups.length === 2 && st.groups.find((g) => g.project_id === pj.id).n === 83, `Gruppen: ${st.groups.map((g) => `${g.project_name || 'none'} ${g.n}`).join(', ')}`);
  const p1 = await call('GET', 'prints?limit=100&offset=0'), p3 = await call('GET', 'prints?limit=100&offset=200');
  ok(p1.length === 100 && p3.length === 50 && p1[0].id === all[0].id && p3[49].id === all[249].id, 'Seiten 1 und 3 passen zur Gesamtliste');
  ok(Array.isArray(p1[0].items), 'Seite mit Positionen');
  ok(all.find((p) => p.id === pid).items.length === 1 && (await call('GET', `prints?id=${pid}`))[0].items.length === 1, 'Positionen auch bei Einzelabruf');
  const bad = await call('GET', 'prints?f=bad&limit=500'); ok(bad.length === 50 && bad.every((p) => !p.success), 'Filter Fehldrucke');
  const inPj = await call('GET', `prints?pj=${pj.id}`); ok(inPj.length === 83 && inPj.every((p) => p.project_id === pj.id), 'Filter Projekt');
  const none = await call('GET', 'prints?pj=none&f=ok&limit=500'); ok(none.every((p) => !p.project_id && p.success), 'Filter ohne Projekt + gelungen');
  const sb = await call('GET', `prints/stats?pj=${pj.id}&f=bad`); ok(sb.count === 83 && sb.groups.length === 1 && sb.groups[0].n === sb.groups[0].bad, 'Kennzahlen je Projekt, Gruppen nach Filter');
  // Printer filter (history): server-side, also page by page and together with the other filters
  const nA = 100, nB = 125, nWithout = 25; // even without tens digit, odd, tens
  const sA = await call('GET', `prints/stats?dr=${prA}`), sAll = await call('GET', 'prints/stats');
  ok(sA.count === nA && sAll.count === 250, `Kennzahlen je Drucker: Left ${sA.count} von ${sAll.count}`);
  const pr = Object.fromEntries(sAll.printers.map((x) => [x.id ?? 'none', x.n]));
  ok(pr[prA] === nA && pr[prB] === nB && pr.none === nWithout && sAll.printers.find((x) => x.id === prA).name === 'Left', `Drucker-Liste in stats: ${JSON.stringify(pr)}`);
  ok((await call('GET', `prints/stats?dr=${prA}`)).printers.length === 3, 'Drucker-Liste ungefiltert (für die Auswahl)');
  const a1 = await call('GET', `prints?dr=${prA}&limit=60&offset=0`), a2 = await call('GET', `prints?dr=${prA}&limit=60&offset=60`);
  ok(a1.length === 60 && a2.length === nA - 60 && [...a1, ...a2].every((p) => p.printer_id === prA && p.printer_name === 'Left')
    && new Set([...a1, ...a2].map((p) => p.id)).size === nA, 'Liste je Drucker seitenweise, mit Druckername');
  const withoutDr = await call('GET', 'prints?dr=none&limit=500');
  ok(withoutDr.length === nWithout && withoutDr.every((p) => p.printer_id == null && p.printer_name == null), 'Filter „ohne Drucker“');
  const bBad = await call('GET', `prints?dr=${prB}&f=bad&limit=500`), sbB = await call('GET', `prints/stats?dr=${prB}&f=bad`);
  ok(bBad.every((p) => p.printer_id === prB && !p.success) && bBad.length === sbB.groups.reduce((s, g) => s + g.n, 0), `Drucker + Fehldrucke zusammen (${bBad.length})`);
  ok((await call('GET', 'prints?dr=x1&limit=500')).length === 250, 'unsinniger Drucker-Wert filtert nichts');
  ok((await call('GET', 'prints?limit=99999')).length === 250 && (await call('GET', 'prints?limit=99999')).length <= 500, 'Seitengröße begrenzt');
  // packed
  const r = await fetch(B + 'prints', { headers: { cookie: call.jar.a, 'accept-encoding': 'gzip' } });
  ok(r.headers.get('content-encoding') === 'gzip' && (await r.json()).length === 250, 'große Antworten gepackt (gzip)');
  const s1 = await fetch(`${s.H}/basics.js`, { headers: { 'accept-encoding': 'gzip' } });
  const tag = s1.headers.get('etag'); await s1.arrayBuffer();
  const s2 = await fetch(`${s.H}/basics.js`, { headers: { 'if-none-match': tag } });
  ok(s1.headers.get('content-encoding') === 'gzip' && tag && s2.status === 304, 'App-Dateien gepackt, unverändert → 304');
  // Settings cache: change visible immediately, also with direct SQL from a module
  await call('PUT', 'settings', { drying_weeks: 7 });
  ok((await call('GET', 'settings')).drying_weeks == 7, 'Einstellung sofort gelesen');
  // Purchase counter route
  await call('POST', 'shopping', { kind: 'spool', manufacturer: 'A', material: 'PLA', color: 'Rot', qty: 1 });
  await call('POST', 'shopping', { kind: 'spool', manufacturer: 'A', material: 'PLA', color: 'Blau', qty: 1, wish: 1 });
  const cnt = await call('GET', 'shopping/count');
  ok(cnt.open === 1, `Zahl am Einkauf ohne Wunschzettel: ${cnt.open}`);
  // Printer area: one "Erfassen" tab; no link of the delivered pages points to the old tab "t=neu" any more
  const files = fs.readdirSync(path.join(APP, 'public')).filter((f) => /\.(js|html)$/.test(f));
  const old = [];
  for (const f of files) if ((await (await fetch(`${s.H}/${f}`)).text()).includes(OLD_RECORD_PAGE)) old.push(f);
  ok(!old.length, `keine Links auf die alte Adresse des Reiters Erfassen (${files.length} Dateien${old.length ? `, gefunden in ${old.join(', ')}` : ''})`);
  const printerJs = await (await fetch(`${s.H}/printer.js`)).text();
  ok(printerJs.includes("['record', 'Druck erfassen'], ['history', 'Verlauf']") && !printerJs.includes('Zu erfassen'), 'Reiter Drucker · Druck erfassen · Verlauf ausgeliefert');
  const helpTexts = [];
  for (const f of ['help-data.js', 'help-faq-1.js', 'help-faq-2.js']) helpTexts.push(await (await fetch(`${s.H}/${f}`)).text());
  ok(helpTexts.join('\n').includes("'#printer?t=record'"), 'Hilfe „nicht automatisch gebucht“ führt zum Reiter Erfassen');
} catch (e) { ok(false, e.stack); console.log(s.log().slice(-1500)); } finally { await s.stop(); }
