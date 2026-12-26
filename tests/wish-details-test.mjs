// Print wishes in the app: colour code with stock hint, several colours, costs of a wish.
// One server for all parts, run in this order: the colour hint needs a stock without the spools of the later parts.
import { ok, setFeatures, guestCreate, sharedServer } from './helpers.mjs';
import crypto from 'node:crypto';
import { rgbOut, colorDistancePerceived } from '../layerholm/lib/inventory/filament-db.js';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'wish-details-password' });

// ---------- color-wish ----------
// Color code on a print wish (Nov 30): a valid code is saved, an invalid one discarded; the workshop sees whether the color is in
// stock (color distance) – otherwise suggestions from the filament database (empty in tests). Plus color distance and suggestion function.
{
  ok(JSON.stringify(rgbOut('#ff8000')) === '[255,128,0]' && rgbOut('rot') === null, 'Farbcode → RGB, Unsinn → null');
  ok(colorDistancePerceived([0, 0, 0], [0, 0, 0]) === 0
    && colorDistancePerceived([255, 255, 255], [250, 250, 250]) < colorDistancePerceived([255, 255, 255], [255, 0, 0]), 'Farbabstand: ähnlich < verschieden');

  const call = peer();
  try {
    await setFeatures(call, { wishes: true });
    await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', color_hex: '#f5f5f5', weight_g: 1000 });
    const white = (await call('POST', 'wishes', { title: 'Halter', material: 'PETG', color: 'eigene Farbe', color_hex: '#FFFFFF' })).body;
    const pink = (await call('POST', 'wishes', { title: 'Vase', material: 'PETG', color: 'eigene Farbe', color_hex: '#ff1493' })).body;
    const broken = (await call('POST', 'wishes', { title: 'X', color_hex: 'javascript:alert(1)' })).body;
    // Decision 8 (F5-5) at the formula: perceived distance ("redmean") < 110 – green counts double (check run 7, J7-2)
    await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'ASA', color: 'Schwarz', color_hex: '#000000', weight_g: 1000 });
    const fastBlack = (await call('POST', 'wishes', { title: 'Deckel', material: 'ASA', color: 'eigene Farbe', color_hex: '#1a1a1a' })).body;
    const darkRot = (await call('POST', 'wishes', { title: 'Griff', material: 'ASA', color: 'eigene Farbe', color_hex: '#3c0000' })).body;
    const darkGreen = (await call('POST', 'wishes', { title: 'Knopf', material: 'ASA', color: 'eigene Farbe', color_hex: '#003c00' })).body;
    const list = (await call('GET', 'wishes')).body.items;
    const find = (id) => list.find((w) => w.id === id);
    ok(find(white.id).color_hex === '#ffffff', `Farbcode gespeichert (klein): ${find(white.id).color_hex}`);
    ok(find(broken.id).color_hex == null && find(broken.id).color_suggestion == null, 'ungültiger Farbcode verworfen, kein Vorschlag');
    ok(find(white.id).color_suggestion && find(white.id).color_suggestion.in_stock === true, 'Weiß (fast) im Lager → kein Vorschlag nötig');
    /** Is the wished color in stock according to the server? @type {(w: any) => boolean} */
    const imStock = (w) => find(w.id).color_suggestion && find(w.id).color_suggestion.in_stock;
    ok(imStock(fastBlack) === true, 'Entscheidung 8: #1a1a1a zu Schwarz ist „ähnlich“ (empfunden 78 < 110) → im Lager');
    ok(imStock(darkRot) === true, 'Entscheidung 8: #3c0000 zu Schwarz ist „ähnlich“ (empfunden 87)');
    ok(imStock(darkGreen) === false, 'Entscheidung 8: #003c00 zu Schwarz ist nicht „ähnlich“ (empfunden 120, RGB-Abstand nur 60)');
    const v = find(pink.id).color_suggestion;
    ok(v && v.in_stock === false && Array.isArray(v.suggestions), `Pink nicht im Lager → Vorschlagsliste (${JSON.stringify(v)})`);
  } catch (err) {
    ok(false, `Abbruch: ${err.message}`);
  }
}

// ---------- wish-costs ----------
// Costs per print wish (owner's request 03.12.): prints assigned to a wish end up in the wish's project.
// The workshop sees in the wish list what the wish has cost so far (all prints in the project, including failed ones),
// even if the guest pays nothing. "View only" does not get the costs (guests have had no account in the app since M9).
// Counter-check: before, 'costs' was not returned at all.
{
  const call = peer();
  const PW = crypto.randomBytes(9).toString('hex');
  /** Cost information on the wish from an account's point of view (undefined = field missing) @param {number} id @param {string} [account] @returns {Promise<any>} */
  const costsVisibility = async (id, account) => (await call('GET', 'wishes', undefined, account)).body.items.find((x) => x.id === id).costs;
  /** Create a print in the project @param {string} name @param {string} result @param {number|null} project @returns {Promise<number>} cost */
  const printOf = async (name, result, project) => (await call('POST', 'prints', { name, date: '2026-12-03', result, duration_s: 600, grams: 25,
    project_id: project })).body.cost?.total || 0;

  try {
    await setFeatures(call, { wishes: true });
    await call('POST', 'users', { name: 'reader', password: PW, role: 'view' });
    await call('POST', 'auth/login', { name: 'reader', password: PW }, 'reader');
    const id = guestCreate(s.data, 'anna', [{ title: 'Schlüsselhalter', color: 'Rot' }]).wishIds[0];
    ok(await costsVisibility(id) === null, 'not accepted yet → no costs');
    const pid = (await call('POST', `wishes/${id}/project`)).body.project_id;
    ok((await call('POST', `wishes/${id}/project`)).body.project_id === pid, 'The wish keeps the same project (a second call does not create a new one)');
    const sum = Math.round(((await printOf('Fehlversuch', 'failed', pid)) + (await printOf('Teil 1', 'good', pid))) * 100) / 100;
    await printOf('Fremd', 'good', null);
    const k = await costsVisibility(id);
    ok(k && k.prints === 2, `Workshop sees two prints in the wish, including the failed print (${JSON.stringify(k)})`);
    ok(k && Math.abs(k.amount - sum) < 0.011, `Amount = sum of the two prints (${k && k.amount} / ${sum})`);
    ok(await costsVisibility(id, 'reader') === undefined, 'View-only role gets no costs');
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- wish-multicolor ----------
// Several colors per print wish (owner's request 02.12., feature "wish_multicolor", lib/guests/wish-guest.js furtherColors):
// - the workshop enters (like a guest via the gateway) up to four colors (first + three more): stock color or own color with color code; empty ones drop out, more are cut off;
// - the workshop sees them in the list;
// - nonsense (no color code, no list) is discarded instead of stored;
// - the options report whether "+ weitere Farbe" is offered - not any more when switched off.
// Counter-check: before the change "more_colors" did not come back at all.
{
  const call = peer();
  const PW = crypto.randomBytes(9).toString('hex');
  /**
   * Wish from the list of an account.
   * @param {number} id
   * @param {string} who
   * @returns {Promise<Record<string, any>>}
   */
  const wish = async (id, who) => (await call('GET', 'wishes', undefined, who)).body.items.find((w) => w.id === id);

  try {
    const st = (await call('GET', 'settings')).body;
    /** Set features. @param {Record<string, boolean>} f @returns {Promise<any>} */
    const features = (f) => call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), wishes: true, ...f } } });
    await features({});
    await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });

    ok((await call('GET', 'wishes/options', undefined, 'a')).body.multicolor === true, 'Auswahl bietet weitere Farben an (Standard: an)');
    const fresh = await call('POST', 'wishes', { title: 'Wappen', material: 'PLA', color: 'Rot', color_hex: '#ff0000',
      more_colors: [{ color: 'eigene Farbe', hex: '#3366FF' }, { color: '', hex: '' }, { color: 'Weiß' }, { color: 'Gold', hex: 'gold' }, { color: 'Silber' }] }, 'a');
    ok(fresh.status === 201 || fresh.status === 200, `Wunsch mit mehreren Farben angelegt (${fresh.status})`);
    const w = await wish(fresh.body.id, 'a');
    ok(JSON.stringify(w.more_colors) === JSON.stringify([{ color: 'eigene Farbe', hex: '#3366ff' }, { color: 'Weiß', hex: null }, { color: 'Gold', hex: null }]),
      `weitere Farben: leere weg, Farbcode klein, kein Farbcode bei „gold“, höchstens drei (${JSON.stringify(w.more_colors)})`);
    ok(w.color === 'Rot' && w.color_hex === '#ff0000', 'erste Farbe bleibt wie bisher');
    const chef = await wish(fresh.body.id, 'a');
    ok(chef && chef.more_colors.length === 3, 'Werkstatt sieht alle Farben');


    const simple = await call('POST', 'wishes', { title: 'Haken', color: 'Rot' }, 'a');
    ok(JSON.stringify((await wish(simple.body.id, 'a')).more_colors) === '[]', 'Wunsch mit einer Farbe: keine weiteren');

    // F9d-01: accepting takes all colors along - as a project (note) and as a placeholder in the queue (one filament per color)
    const three = await call('POST', 'wishes', { title: 'Fahne', material: 'PLA', color: 'Rot', more_colors: [{ color: 'Blau' }, { hex: '#ffcc00' }] }, 'a');
    const pr = await call('POST', `wishes/${three.body.id}/project`);
    const project = (await call('GET', 'projects')).body.find((p) => p.id === pr.body.project_id);
    ok(project && /Farben: PLA Rot, Blau, #ffcc00/.test(project.notes || ''), `Projekt-Notiz nennt alle Farben (${project && project.notes})`);
    const four = await call('POST', 'wishes', { title: 'Schild', material: 'PETG', color: 'Weiß', more_colors: [{ color: 'Schwarz' }] }, 'a');
    await call('POST', `wishes/${four.body.id}/plan`);
    const remember = ((await call('GET', 'planned')).body.items || (await call('GET', 'planned')).body).find((p) => p.wish_id === four.body.id);
    const names = remember ? (typeof remember.filaments === 'string' ? JSON.parse(remember.filaments) : remember.filaments).map((f) => f.name) : [];
    ok(JSON.stringify(names) === JSON.stringify(['Weiß', 'Schwarz']), `Merkposten mit beiden Farben (${JSON.stringify(names)})`);

    await features({ wish_multicolor: false });
    ok((await call('GET', 'wishes/options', undefined, 'a')).body.multicolor === false, 'abgeschaltet: „+ weitere Farbe“ wird nicht angeboten');
    // F9d-01: when switched off the server accepts no further colors; stored ones stay when editing
    const out = await call('POST', 'wishes', { title: 'Becher', color: 'Rot', more_colors: [{ color: 'Blau' }] }, 'a');
    ok(JSON.stringify((await wish(out.body.id, 'a')).more_colors) === '[]', 'abgeschaltet: neuer Wunsch ohne weitere Farben');
  } catch (err) {
    ok(false, `Abbruch: ${err.stack}`);
  }
}

await s.stop();
