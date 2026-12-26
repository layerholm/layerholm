// Checks the paging logic of scale firmware 2.5 against the app with W9 (state fab76a7).
// The firmware steps are reproduced 1:1: fetch_rolls (on_response/on_error), « / », undo_page, page_title.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures } from '../../tests/helpers.mjs';

let passed = 0, failed = 0;
const ok = (b, t) => { if (b) passed++; else { failed++; console.log('FEHLER:', t); } };

// ---- Reproduction of scale_logic.h ----
const pageTitle = (page, more, total) => {
  if (page <= 1 && !more) return 'Rolle wählen';
  let y = total > 0 ? Math.floor((total + 7) / 8) : 0;
  if (y < page + (more ? 1 : 0)) y = page + (more ? 1 : 0);
  return `Seite ${page}/${y}`;
};

/** Firmware state + steps. */
function makeScale(dev) {
  const z = { offset: 0, shown: 0, next: -1, total: 0, stack: [], rolls: [], title: '', prevVisible: false, nextVisible: false, notice: '', bytes: 0 };
  const undoPage = () => {
    if (z.offset > z.shown && z.stack.length && z.stack[z.stack.length - 1] === z.shown) z.stack.pop();
    else if (z.offset < z.shown) z.stack.push(z.offset);
    z.offset = z.shown;
  };
  const showPage = () => {
    const page = z.stack.length + 1, pagesFwd = z.next > 0;
    z.prevVisible = page > 1; z.nextVisible = pagesFwd; z.title = pageTitle(page, pagesFwd, z.total);
  };
  const fetchRolls = async () => {
    z.notice = 'Lade Rollen ...';
    let r;
    try { r = await dev(z.offset); } catch { undoPage(); z.notice = 'App nicht erreichbar'; return; }
    z.bytes = r.bytes;
    if (r.bytes > 1536) { ok(false, `Antwort ${r.bytes} Byte > Puffer 1536`); }
    if (r.status !== 200) { undoPage(); z.notice = `App meldet Fehler ${r.status}`; return; }
    const fresh = [];
    for (const o of r.body.rolls || []) { if (fresh.length >= 8) break; if (!(o.id > 0)) continue; fresh.push({ id: o.id, label: o.label, isNew: o.new === true }); }
    const more = r.body.more === true, nextOff = Number.isInteger(r.body.next) ? r.body.next : -1, totalCnt = Number.isInteger(r.body.total) ? r.body.total : 0;
    if (!fresh.length) { const paging = z.offset !== z.shown; undoPage(); z.notice = paging ? 'Keine weiteren Rollen' : 'Keine passende Rolle'; return; }
    z.rolls = fresh; z.shown = z.offset;
    z.next = (more && nextOff > z.shown) ? nextOff : -1; z.total = totalCnt; z.notice = '';
    showPage();
  };
  return {
    z,
    start: async () => { z.stack = []; z.offset = 0; z.shown = 0; await fetchRolls(); },
    forward: async () => { if (z.next <= z.shown) return false; z.stack.push(z.shown); z.offset = z.next; await fetchRolls(); return true; },
    back: async () => { if (!z.stack.length) return false; z.offset = z.stack.pop(); await fetchRolls(); return true; },
  };
}

const s = await startServer();
let db;
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { scale: true });
  const key = (await call('GET', 'scale/config')).body.key;
  await call('PUT', 'scale/config', { level2: true });
  const dev = async (offset) => {
    const r = await fetch(`${s.B}scale/recent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key }, body: JSON.stringify({ offset }) });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch { /* */ }
    return { status: r.status, body: j, bytes: Buffer.byteLength(text) };
  };
  db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  const createSpools = async (n, f = {}) => { const ids = []; for (let i = 0; i < n; i++) ids.push((await call('POST', 'spools', { manufacturer: `Hersteller ${String(i).padStart(2, '0')}`, material: 'PLA', color: 'Rot', color_hex: '#aa0000', weight_g: 1000, status: 'opened', remaining_g: 500, ...f(i) })).body.id); return ids; };

  // 0 rolls
  let w = makeScale(dev); await w.start();
  ok(w.z.notice === 'Keine passende Rolle' && w.z.rolls.length === 0, `0 Rollen: Hinweis (${w.z.notice})`);

  // 7 rolls: one page, title without page number, no arrows
  await createSpools(7, () => ({}));
  w = makeScale(dev); await w.start();
  ok(w.z.rolls.length === 7 && w.z.title === 'Rolle wählen' && !w.z.nextVisible && !w.z.prevVisible, `7 Rollen: ${w.z.rolls.length}, ${w.z.title}`);
  // 9 rolls (one new, full): 2 pages
  await createSpools(1, () => ({ manufacturer: 'Aaa Neu', status: 'new', remaining_g: 1000 }));
  await createSpools(1, () => ({ manufacturer: 'Zzz', remaining_g: 300 }));
  w = makeScale(dev); await w.start();
  ok(w.z.rolls.length === 8 && w.z.title === 'Seite 1/2' && w.z.nextVisible && !w.z.prevVisible, `9 Rollen S1: ${w.z.rolls.length}, ${w.z.title}`);
  await w.forward();
  ok(w.z.rolls.length === 1 && w.z.title === 'Seite 2/2' && !w.z.nextVisible && w.z.prevVisible, `9 Rollen S2: ${w.z.rolls.length}, ${w.z.title}`);
  ok(w.z.rolls[0].isNew === true && w.z.rolls[0].label.includes('Aaa Neu'), `neue Rolle zuletzt und mit „neu“ (${JSON.stringify(w.z.rolls[0])})`);
  await w.back();
  ok(w.z.rolls.length === 8 && w.z.title === 'Seite 1/2' && !w.z.rolls.some((r) => r.isNew), 'zurück auf Seite 1, dort keine neue');

  // 40 rolls with long names and long links → shorter pages; all without gaps, forward and back the same
  await call('PUT', 'settings', { qr_base: 'https://eine-sehr-lange-adresse-fuer-die-qr-codes.beispiel-domain.example' });
  await createSpools(31, (i) => ({ manufacturer: `Herstellername-sehr-lang-${i}-abcdefghijklmnopqrstuvwxyz`, material: 'PETG-CF', color: 'Dunkelblau-metallic-glitzer', status: i % 3 ? 'opened' : 'new' }));
  w = makeScale(dev); await w.start();
  const total = w.z.total;
  const pagesFwd = [w.z.rolls.map((r) => r.id)], title = [w.z.title];
  let biggest = w.z.bytes;
  while (w.z.nextVisible) { await w.forward(); pagesFwd.push(w.z.rolls.map((r) => r.id)); title.push(w.z.title); biggest = Math.max(biggest, w.z.bytes); }
  const allIds = pagesFwd.flat();
  ok(allIds.length === total && new Set(allIds).size === total, `allIds ${total} Rollen genau einmal (${allIds.length}, eindeutig ${new Set(allIds).size})`);
  ok(pagesFwd.some((p) => p.length < 8), `mindestens eine kürzere Seite (Längen ${pagesFwd.map((p) => p.length).join(',')})`);
  ok(biggest <= 1000, `größte Antwort ${biggest} Byte`);
  const lastMatch = title[title.length - 1].match(/Seite (\d+)\/(\d+)/);
  ok(lastMatch && lastMatch[1] === lastMatch[2] && Number(lastMatch[1]) === pagesFwd.length, `letzter Titel ${title[title.length - 1]} bei ${pagesFwd.length} Seiten (alle: ${title.join(' · ')})`);
  ok(title.every((t, i) => { const m = t.match(/Seite (\d+)\/(\d+)/); return m && Number(m[1]) === i + 1 && Number(m[2]) >= i + 1; }), 'Seitenzahl zählt richtig, Gesamtzahl nie kleiner');
  const newIdx = allIds.findIndex((id) => db.prepare('SELECT status FROM spools WHERE id = ?').get(id).status === 'new');
  ok(allIds.slice(newIdx).every((id) => db.prepare('SELECT status FROM spools WHERE id = ?').get(id).status === 'new'), 'erst allIds angebrochenen, dann allIds neuen');
  for (let i = pagesFwd.length - 2; i >= 0; i--) {
    await w.back();
    ok(JSON.stringify(w.z.rolls.map((r) => r.id)) === JSON.stringify(pagesFwd[i]), `zurück: Seite ${i + 1} gleich wie vorwärts`);
  }
  ok(!w.z.prevVisible && w.z.stack.length === 0, 'wieder auf Seite 1, « versteckt');

  // List gets shorter while paging (rolls booked empty): » to an empty page → displayed page stays, stack is right
  // (w is on page 1 again) – book all rolls except those of this page empty, then »
  const before = { shown: w.z.shown, stack: [...w.z.stack], rolls: w.z.rolls.map((r) => r.id) };
  ok(w.z.nextVisible, 'Testaufbau: » sichtbar auf Seite 1');
  db.prepare(`UPDATE spools SET status = 'empty' WHERE id NOT IN (${before.rolls.join(',')})`).run();
  await w.forward();
  ok(w.z.notice === 'Keine weiteren Rollen' && w.z.shown === before.shown && JSON.stringify(w.z.stack) === JSON.stringify(before.stack)
    && JSON.stringify(w.z.rolls.map((r) => r.id)) === JSON.stringify(before.rolls), `leere Folgeseite: angezeigte Seite bleibt (${w.z.notice}, angezeigt ${w.z.shown}, Stapel ${w.z.stack})`);

  // App error while paging (level 2 off → 401): state stays, afterwards forward works
  db.prepare("UPDATE spools SET status = 'opened'").run();
  w = makeScale(dev); await w.start(); await w.forward();
  const s2 = { shown: w.z.shown, stack: [...w.z.stack] };
  await call('PUT', 'scale/config', { level2: false });
  await w.forward();
  ok(w.z.notice.startsWith('App meldet Fehler 401') && w.z.shown === s2.shown && JSON.stringify(w.z.stack) === JSON.stringify(s2.stack), `Fehler bei »: Zustand bleibt (${w.z.notice})`);
  await w.back();
  ok(w.z.shown === s2.shown && JSON.stringify(w.z.stack) === JSON.stringify(s2.stack), 'Fehler bei «: Zustand bleibt');
  await call('PUT', 'scale/config', { level2: true });
  await w.back();
  ok(w.z.shown === 0 && w.z.stack.length === 0 && w.z.notice === '', 'nach dem Fehler wieder auf Seite 1');

  // A roll chosen from a later page is accepted (spool_id)
  await w.forward(); await w.forward();
  const picked = w.z.rolls[0].id;
  const m = await fetch(`${s.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key }, body: JSON.stringify({ grams: 900, spool_id: picked }) });
  const mj = await m.json();
  ok(m.status === 200 && mj.known === true, `Rolle von Seite 3 gesendet: ${m.status}, known ${mj.known}`);
} finally {
  try { db.close(); } catch { /* */ }
  try { await s.stop?.(); } catch { /* Windows holds the folder briefly */ }
  s.srv.kill();
}
console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen`);
process.exit(failed ? 1 : 0);
