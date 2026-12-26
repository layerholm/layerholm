// W10: roll chosen at the scale, plus a chip (uid) or cap (url) lies on it that does not belong to any roll yet → the app assigns it to this roll
// (like "assign cap", with the same checks). If it already belongs to another roll: do not move it, hint on the display.
// Counter-check: without lib/scale/scale-lid.js (assignment) the chip stays unknown and the cap free.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const owner = { name: 'chef', password: crypto.randomBytes(9).toString('hex') };
try {
  for (const step of [() => call('POST', 'auth/setup', owner), () => setFeatures(call, { scale: true, nfc: true })]) await step();
  const key = String((await call('GET', 'scale/config')).body.key);
  /** The scale reports a measurement (device key only, no login). @param {any} body @returns {Promise<{ status: number, body: any }>} */
  const dev = async (body) => {
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.set('x-scale-key', key);
    const answer = await fetch(new URL('scale', s.B), { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() };
  };
  /** Read a spool. @param {number} id @returns {Promise<any>} */
  const spool = async (id) => (await call('GET', `spools/${id}`)).body;
  /** Create a spool. @param {object} f differing fields @returns {Promise<any>} */
  const fresh = async (f) => (await call('POST', 'spools', { manufacturer: 'Lidtest', material: 'PETG', color: 'Weiß', weight_g: 1000, status: 'opened',
    remaining_g: 750, tare_g: 190, ...f })).body;
  /** Chip mappings. @returns {Promise<any[]>} */
  const tags = async () => (await call('GET', 'nfc/tags')).body;

  const A = await fresh({}), B = await fresh({ color: 'Rot' }), C = await fresh({ color: 'Blau' }), HOT = await fresh({ material: 'ASA', color: 'Grau' });
  const D = await fresh({ color: 'Gelb' }), CAPPED = await fresh({ color: 'Grün' });
  await call('POST', 'caps/6/assign', { spool_id: D.id }); // cap 6 sits on D: the highest assigned number is thus 6, so there are 1 to 6
  await call('POST', 'caps/5/assign', { spool_id: CAPPED.id });
  ok((await spool(D.id)).cap_no === 6 && (await spool(CAPPED.id)).cap_no === 5, 'Vorbereitung: zwei Rollen mit Deckel');

  // ---- level 2 off: spool_id does not apply, nothing is assigned ----
  const off = await dev({ grams: 1000, spool_id: A.id, uid: '04A1B2C3D4E5F6' });
  ok(off.body.known === false && !off.body.assigned && (await tags()).length === 0, 'Stufe 2 aus: der Chip bleibt unbekannt, nichts zugeordnet');
  await call('PUT', 'scale/config', { level2: true });

  // ---- unknown chip ----
  const first = await dev({ grams: 1000, spool_id: A.id, uid: '04:A1:B2:C3:D4:E5:F6' });
  ok(first.status === 200 && first.body.known === true && first.body.assigned === true && /Chip zugeordnet/.test(first.body.line2),
    `unbekannter Chip: zugeordnet (${first.body.line2})`);
  const list = await tags();
  ok(list.length === 1 && list[0].uid === '04A1B2C3D4E5F6' && list[0].kind === 'spool' && String(list[0].ref) === String(A.id), 'der Chip gehört jetzt zu Rolle A');
  const later = await dev({ grams: 1000, uid: '04A1B2C3D4E5F6' });
  ok(later.body.known === true && later.body.spool_id === A.id, 'beim nächsten Auflegen ist der Chip bekannt');
  const again = await dev({ grams: 1000, spool_id: A.id, uid: '04A1B2C3D4E5F6' });
  ok(again.body.known === true && again.body.assigned === undefined, 'derselben Rolle erneut: nichts zu tun, kein „zugeordnet“');

  // ---- chip of another spool ----
  const other = await dev({ grams: 1000, spool_id: B.id, uid: '04A1B2C3D4E5F6' });
  ok(other.body.known === true && other.body.spool_id === B.id && other.body.assigned === undefined && /^Chip gehört zu /.test(other.body.line2),
    `Chip gehört schon A: Hinweis (${other.body.line2})`);
  const kept = await tags();
  ok(kept.length === 1 && String(kept[0].ref) === String(A.id), 'der Chip wurde nicht umgehängt');

  // ---- lid (link) ----
  const lid = await dev({ grams: 1000, spool_id: B.id, uid: '04AABBCCDDEEFF', url: 'https://layerholm.example/R/3' });
  ok(lid.body.assigned === true && /Deckel 3 zugeordnet/.test(lid.body.line2) && (await spool(B.id)).cap_no === 3, `freier Deckel 3 → Rolle B (${lid.body.line2})`);
  ok((await tags()).length === 1, 'bei einem Deckel wird nur der Deckel zugeordnet, nicht zusätzlich der Chip');
  const lidTaken = await dev({ grams: 1000, spool_id: C.id, url: 'https://layerholm.example/R/3' });
  ok(!lidTaken.body.assigned && /^Deckel gehört zu /.test(lidTaken.body.line2) && (await spool(B.id)).cap_no === 3 && !(await spool(C.id)).cap_no,
    `Deckel steckt auf B: nicht umgehängt (${lidTaken.body.line2})`);
  const lidNew = await dev({ grams: 1000, spool_id: C.id, url: '/R/99' });
  ok(!lidNew.body.assigned && /nicht erzeugt/.test(lidNew.body.line2) && !(await spool(C.id)).cap_no, `Nummer, die es nicht gibt: nicht zugeordnet (${lidNew.body.line2})`);
  const lidHot = await dev({ grams: 1000, spool_id: HOT.id, url: '/R/4' });
  ok(!lidHot.body.assigned && /hitzefest/.test(lidHot.body.line2) && !(await spool(HOT.id)).cap_no, `ASA braucht hitzefesten Deckel: nicht zugeordnet (${lidHot.body.line2})`);
  const lidHas = await dev({ grams: 1000, spool_id: CAPPED.id, url: '/R/4' });
  ok(!lidHas.body.assigned && /schon Deckel 5/.test(lidHas.body.line2) && (await spool(CAPPED.id)).cap_no === 5,
    `Rolle hat schon einen Deckel: nichts geändert (${lidHas.body.line2})`);
  const lidC = await dev({ grams: 1000, spool_id: C.id, url: '/R/4' });
  ok(lidC.body.assigned === true && (await spool(C.id)).cap_no === 4, 'freier Deckel 4 → Rolle C');
  ok((await dev({ grams: 1000, spool_id: C.id, url: '/R/4' })).body.assigned === undefined, 'derselbe Deckel auf derselben Rolle: nichts zu tun');

  // ---- without roll choice and without chip nothing changes ----
  const before = (await tags()).length;
  await dev({ grams: 1000, uid: '04FFEEDDCCBBAA' });
  await dev({ grams: 1000, url: '/R/2' });
  ok((await tags()).length === before && !(await spool(A.id)).cap_no, 'ohne gewählte Rolle wird nie zugeordnet');
  ok(Buffer.byteLength(JSON.stringify(lid.body)) < 1000, 'Antwort unter 1 KB');
} finally { await s.stop(); }
