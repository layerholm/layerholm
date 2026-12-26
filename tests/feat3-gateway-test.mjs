// Three small features (owner's decisions 15.12.2026), app against a real gateway:
// 1. l12d3-5: new invitation link for a guest who has not logged in yet (the old link stops working immediately; only for "eingeladen";
//    the obligation to ask for confirmation lives in the UI; limit per guest and hour; admin only);
// 2. l12d3-6: "Gedruckt" on the wish (by hand or because all rows are printed) sets the project to "Fertig"; a reprint does not set it back, the card
//    shows a note; if set back by hand it stays; projects without a wish stay untouched;
//    F1 (16.12.): wish from "gedruckt" back to "angenommen" -> the project goes back to the stage before "Fertig", only if the app moved it
//    and nobody changed the stage, not with an invoice;
// 3. l12d3-4: a question from the workshop after acceptance leaves the state (angenommen/gedruckt), the guest sees "Antwort erwartet" until they answer; an info does not.
// Counter-check: with the state before this branch (git stash of the sources under layerholm/) this test is red.
// Usage: node tests/feat3-gateway-test.mjs
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';

const h = await startWithApp('lh-gateway-feat3-');
const { call, app } = h;
/** A wish as the workshop sees it in the list. @param {number} id @returns {Promise<any>} */
const wish = async (id) => (await call('GET', 'wishes')).body.items.find((item) => item.id === id);
/** Stage of a project (board stage). @param {number} id @returns {Promise<string>} */
const stage = async (id) => lineRead(app.data, 'SELECT stage FROM projects WHERE id = ?', id)?.stage;
/** Guest list: the wish with this number. @param {string} cookie @param {string} ref @returns {Promise<any>} */
const guestListed = async (cookie, ref) => (await h.guest('GET', '/api/wishes', undefined, cookie)).data.wishes.find((x) => x.ref === ref);

try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, { projects: true });

  // ======== 3. Question after acceptance (l12d3-4) ========
  const anna = await guestInvite(call, h.guest, 'Anna');
  const made = await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 2 }, anna.cookie);
  const ref = made.data.ref;
  ok(await h.waitUntil(async () => !!(await h.appWish('Vase'))), 'Der Wunsch kommt in die App');
  const w = await h.appWish('Vase');
  /** Question or info from the workshop. @param {string} text @param {string} [kind] @returns {Promise<any>} */
  const say = (text, kind) => call('POST', `wishes/${w.id}/question`, { text, ...(kind ? { kind } : {}) });

  ok((await say('Welche Farbe?', 'question')).status === 200 && (await wish(w.id)).status === 'query', 'vor dem Annehmen setzt die Frage „Rückfrage“ (wie bisher)');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).state === 'query'), 'Gast: Stand „Rückfrage der Werkstatt“');
  ok((await call('POST', `wishes/${w.id}/plan`)).status === 200 && (await wish(w.id)).status === 'accepted', 'Angenommen');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).state === 'accepted'), 'Gast: angenommen');
  ok((await h.gatewayWish(anna.cookie, ref)).answer_expected === false, 'Gast: noch keine Antwort erwartet (die alte Rückfrage ist durch die Annahme erledigt)');

  const info = await say('Nur zur Info: der Druck startet morgen.', 'info');
  ok(info.status === 200 && (await wish(w.id)).status === 'accepted', 'Info nach dem Annehmen: Stand bleibt');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).messages.some((m) => m.text.startsWith('Nur zur Info'))), 'Gast sieht die Info');
  ok((await h.gatewayWish(anna.cookie, ref)).answer_expected === false, 'Gast: nach einer Info keine Antwort erwartet');

  const asked = await say('Passt dir Rot oder lieber Blau?', 'question');
  ok(asked.status === 200 && (await wish(w.id)).status === 'accepted', 'Frage nach dem Annehmen: der Wunsch bleibt „angenommen“ (kein Rückwurf auf „Rückfrage“)');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).answer_expected === true), 'Gast: „Antwort erwartet“');
  const asking = await h.gatewayWish(anna.cookie, ref);
  ok(asking.state === 'accepted' && asking.can_write === true, 'Gast: Stand bleibt „angenommen“, schreiben ist erlaubt');
  ok(asking.messages.at(-1).kind === 'question' && asking.messages.find((m) => m.text.startsWith('Nur zur Info')).kind === undefined,
    'Gast: nur die Frage trägt art „frage“');
  ok((await guestListed(anna.cookie, ref)).answer_expected === true, 'Gast-Liste trägt die Marke ebenfalls');
  ok((await wish(w.id)).messages.at(-1).kind === 'question', 'App: die Frage ist im Verlauf als Frage vermerkt');

  const answer = await h.guest('POST', `/api/wishes/${ref}/message`, { text: 'Rot bitte' }, anna.cookie);
  ok(answer.status === 200, 'Gast antwortet');
  ok((await h.gatewayWish(anna.cookie, ref)).answer_expected === false && (await guestListed(anna.cookie, ref)).answer_expected === false,
    'Nach der Antwort ist die Marke weg');
  ok(await h.waitUntil(async () => (await wish(w.id)).messages.some((m) => m.text === 'Rot bitte')), 'Die Antwort kommt in der App an');
  ok((await wish(w.id)).status === 'accepted', 'Die Antwort des Gasts wirft den angenommenen Wunsch nicht zurück');

  // ======== 2. Project jumps to "Fertig" (l12d3-6) ========
  const proj = await call('POST', `wishes/${w.id}/project`);
  ok(proj.status === 201 && (await stage(proj.body.project_id)) === 'request', 'Als Projekt angenommen: Stufe „Anfrage“');
  const other = (await call('POST', 'projects', { name: 'Ohne Wunsch' })).body;
  const otherBefore = await stage(other.id);
  const rows = (await wish(w.id)).parts;
  ok((await call('POST', `wishes/${w.id}/parts`, { mark: rows[0].id })).status === 200, 'Alle Zeilen der Teile-Liste gedruckt');
  ok((await wish(w.id)).status === 'printed', 'Wunsch „Gedruckt“');
  ok((await stage(proj.body.project_id)) === 'finished', 'Das Projekt steht auf „Fertig“');
  ok((await stage(other.id)) === otherBefore, 'Gegenprobe: ein Projekt ohne Wunsch bleibt unberührt');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).state === 'finished'), 'Gast: „Fertig gedruckt“');
  ok(proj.status === 201, 'Projekt angelegt');

  // Question after "Gedruckt": the state stays
  ok((await say('Du kannst abholen, wenn du magst. Wann passt es?', 'question')).status === 200 && (await wish(w.id)).status === 'printed',
    'Frage nach „Gedruckt“: Stand bleibt „gedruckt“');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).answer_expected === true), 'Gast: auch hier „Antwort erwartet“, Stand „fertig“');
  ok((await h.gatewayWish(anna.cookie, ref)).state === 'finished', 'Gast: Stand bleibt „fertig“');

  // Reprint: new open row, the wish is "angenommen" again, the project stays at "Fertig", the card shows the note
  const reprint = await call('POST', `wishes/${w.id}/parts`, { parts: [...(await wish(w.id)).parts.map((x) => ({ ...x })), { qty: 1, material: 'PLA', color: 'Blau' }] });
  ok(reprint.status === 200 && reprint.body.status === 'accepted', 'Nachdruck: Wunsch wieder „angenommen“');
  ok((await stage(proj.body.project_id)) === 'finished', 'Nachdruck: das Projekt springt NICHT zurück');
  ok((await wish(w.id)).state?.reprint_open === true, 'Nachdruck: die Wunschkarte bekommt den Hinweis (state.reprint_open)');
  ok((await h.appWish('Vase')).state.reprint_open === true && !('reprint_open' in ((await call('GET', 'wishes')).body.items.find((x) => x.title !== 'Vase')?.state
    || {})),
    'Hinweis nur an diesem Wunsch');

  // if set back by hand it stays, even after reading the list again (no constant reconciliation)
  ok((await call('PUT', `projects/${proj.body.project_id}`, { name: 'Vase', stage: 'printing' })).status === 200, 'Projekt von Hand auf „In Druck“ gestellt');
  await call('GET', 'wishes');
  ok((await stage(proj.body.project_id)) === 'printing', 'Von Hand zurückgestellt bleibt es stehen');
  ok((await wish(w.id)).state?.reprint_open !== true, 'Der Hinweis fällt weg, sobald das Projekt nicht mehr auf „Fertig“ steht');

  // the reprint is printed: "Gedruckt" again -> the project jumps to "Fertig" again
  const rows2 = (await wish(w.id)).parts;
  ok((await call('POST', `wishes/${w.id}/parts`, { mark: rows2.at(-1).id })).status === 200 && (await wish(w.id)).status === 'printed', 'Nachdruck gedruckt');
  ok((await stage(proj.body.project_id)) === 'finished', 'Nach dem Nachdruck springt das Projekt wieder auf „Fertig“');

  // "Gedruckt" by hand on the wish, a project further along (Abgeholt/verschickt) stays there
  const bob = await guestInvite(call, h.guest, 'Bob');
  await h.guest('POST', '/api/wishes', { title: 'Dose', material: 'PETG', quantity: 1 }, bob.cookie);
  ok(await h.waitUntil(async () => !!(await h.appWish('Dose'))), 'Zweiter Wunsch in der App');
  const dose = await h.appWish('Dose');
  const doseProject = await call('POST', `wishes/${dose.id}/project`);
  ok((await call('PUT', `wishes/${dose.id}`, { status: 'printed' })).status === 200, 'Von Hand auf „Gedruckt“');
  ok((await stage(doseProject.body.project_id)) === 'finished', 'Von Hand „Gedruckt“: das Projekt springt auf „Fertig“');
  await call('PUT', `projects/${doseProject.body.project_id}`, { name: 'Dose', stage: 'delivered' });
  ok((await call('PUT', `wishes/${dose.id}`, { status: 'accepted' })).status === 200 && (await call('PUT', `wishes/${dose.id}`, { status: 'printed' })).status === 200
    && (await stage(doseProject.body.project_id)) === 'delivered', 'Gegenprobe: ein weiter fortgeschrittenes Projekt („geliefert“) wird nicht zurückgezogen');

  // ======== F1: wish from "gedruckt" back to "angenommen" -> the project goes back to the stage before "Fertig" ========
  /**
   * New wish as a project in stage `from`, then set to "gedruckt" by hand.
   * @param {string} title
   * @param {string} from
   * @returns {Promise<{ id: number, project: number }>}
   */
  const printedWish = async (title, from) => {
    await h.guest('POST', '/api/wishes', { title: title, material: 'PETG', quantity: 1 }, bob.cookie);
    ok(await h.waitUntil(async () => !!(await h.appWish(title))), `Wunsch ${title} in der App`);
    const x = await h.appWish(title);
    const made = await call('POST', `wishes/${x.id}/project`);
    await call('PUT', `projects/${made.body.project_id}`, { name: title, stage: from });
    ok((await call('PUT', `wishes/${x.id}`, { status: 'printed' })).status === 200 && (await stage(made.body.project_id)) === 'finished',
      `${title}: gedruckt, Projekt „Fertig“`);
    return { id: x.id, project: made.body.project_id };
  };
  /** Wish set to "angenommen" by hand (read right after saving: the list reconciles). @param {number} id @returns {Promise<boolean>} */
  const reset = async (id) => (await call('PUT', `wishes/${id}`, { status: 'accepted' })).status === 200;
  const tasse = await printedWish('Tasse', 'printing');
  ok(await reset(tasse.id) && (await wish(tasse.id)).status === 'accepted', 'Tasse: Wunsch zurück auf „angenommen“ (App/API), er bleibt es');
  ok((await stage(tasse.project)) === 'printing', 'Tasse: das Projekt ist wieder „In Druck“ (die Stufe vor „Fertig“)');
  ok((await call('PUT', `wishes/${tasse.id}`, { status: 'printed' })).status === 200 && (await stage(tasse.project)) === 'finished', 'Tasse: erneut gedruckt: wieder „Fertig“');
  ok(await reset(tasse.id) && (await stage(tasse.project)) === 'printing', 'Tasse: und wieder zurück (die Stufe wird bei jedem Wechsel neu gemerkt)');

  const jug = await printedWish('Kanne', 'quote');
  await call('PUT', `projects/${jug.project}`, { name: 'Kanne', stage: 'printing' });
  await call('PUT', `projects/${jug.project}`, { name: 'Kanne', stage: 'finished' });
  ok(await reset(jug.id) && (await stage(jug.project)) === 'finished', 'Kanne: von Hand geändert (auch wenn wieder auf „Fertig“ gestellt): bleibt unangetastet');
  ok((await wish(jug.id)).status === 'printed', 'Kanne: der Wunsch folgt dem Projekt auf „Fertig“ und steht wieder auf „gedruckt“ (bisheriges Verhalten)');
  const hand = await printedWish('Schale', 'request');
  await call('PUT', `projects/${hand.project}`, { name: 'Schale', stage: 'quote' });
  ok(await reset(hand.id) && (await stage(hand.project)) === 'quote', 'Schale: von Hand auf „Angebot“ gestellt: bleibt dort');
  await call('PUT', `projects/${hand.project}`, { name: 'Schale', stage: 'finished' });
  ok((await call('PUT', `wishes/${hand.id}`, { status: 'printed' })).status === 200 && (await call('PUT', `wishes/${hand.id}`, { status: 'accepted' })).status === 200
    && (await stage(hand.project)) === 'finished', 'Schale: von Hand auf „Fertig“ gestellt (nicht von der App): bleibt, auch wenn der Wunsch gedruckt und zurückgesetzt wird');

  // Invoice on the project: stays at "Fertig" (the app locks a project with an invoice anyway)
  await setFeatures(call, { customers: true, board: true, invoicing: true });
  await call('PUT', 'settings', { biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt',
    biz_taxno: '12/345/67890', biz_email: 'rechnung@example.org', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14, quote_vat_pct: 19 });
  const buyer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
  const jugR = await printedWish('Lampe', 'printing');
  await call('PUT', `projects/${jugR.project}`, { name: 'Lampe', customer_id: buyer.body.id, price_agreed: 40 });
  const invoice = await call('POST', `invoices/project/${jugR.project}`, {});
  ok(invoice.status === 201 || invoice.status === 200, `Rechnung zum Projekt Lampe (${invoice.status})`);
  ok(await reset(jugR.id) && (await stage(jugR.project)) === 'finished', 'Lampe: mit Rechnung am Projekt bleibt es auf „Fertig“');
  ok((await wish(jugR.id)).status === 'printed', 'Lampe: der Wunsch folgt dem Projekt wieder auf „gedruckt“');

  // Reprint (new row) still does not set the project back; a reset without a new row (existing row open again) does
  const dose2 = await printedWish('Kerze', 'quote');
  const reRows = (await wish(dose2.id)).parts;
  const reopen = await call('POST', `wishes/${dose2.id}/parts`, { parts: reRows.map((x) => ({ ...x, qty: x.qty + 1 })) });
  ok(reopen.status === 200 && reopen.body.status === 'accepted' && (await stage(dose2.project)) === 'quote',
    'Kerze: Teile-Liste ändert eine bestehende Zeile (mehr Stück): Wunsch „angenommen“, Projekt zurück auf „Angebot“');
  const dose3 = await printedWish('Kiste', 'quote');
  const rows3 = (await wish(dose3.id)).parts;
  const again = await call('POST', `wishes/${dose3.id}/parts`, { parts: [...rows3.map((x) => ({ ...x })), { qty: 1, material: 'PLA', color: 'Blau' }] });
  ok(again.status === 200 && again.body.status === 'accepted' && (await stage(dose3.project)) === 'finished',
    'Kiste: neue Zeile (Nachdruck): das Projekt bleibt auf „Fertig“, wie beschlossen');

  // ======== 1. New invitation link (l12d3-5) ========
  const open = await call('POST', 'gateway/guests', { name: 'Clara', link_days: 7, account_days: 30 });
  const claraId = open.body.guest.user_id;
  ok(open.status === 201 && open.body.path.startsWith('/e/'), 'Clara eingeladen, Link nicht angenommen');
  const renewed = await call('POST', `gateway/guests/${claraId}/link`, { link_days: 3 });
  ok(renewed.status === 201 && renewed.body.path.startsWith('/e/') && renewed.body.path !== open.body.path && renewed.body.link_days === 3,
    'Neuer Link erzeugt (anderer Link, 3 Tage)');
  ok(renewed.body.guest.state === 'invited' && renewed.body.guest.name === 'Clara', 'Antwort wie bei einer neuen Einladung: Gast, Zustand, Link');
  ok((await h.guest('GET', `/api/public/invitation/${open.body.path.slice(3)}`)).status === 404, 'Der alte Link gilt sofort nicht mehr');
  ok((await h.guest('GET', `/api/public/invitation/${renewed.body.path.slice(3)}`)).status === 200, 'Der neue Link gilt');
  const listed = (await call('GET', 'gateway/guests')).body.guests.find((g) => g.user_id === claraId);
  ok(listed.invitation_until < open.body.guest.invitation_until, 'Die Liste kennt die neue, kürzere Frist (3 statt 7 Tage)');
  ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM gateway_guests WHERE user_id = ? AND token_hash IS NOT NULL', claraId).n === 1,
    'Die App merkt sich den Hash des neuen Links');
  const events = (await call('GET', 'log?limit=200')).body;
  ok(JSON.stringify(events).includes(`Neuer Einladungslink für Gast ${claraId}`), 'Eintrag im Ereignisprotokoll');
  ok(!JSON.stringify(events).includes(renewed.body.token), 'Der Link selbst steht nicht im Protokoll');

  const claimed = await h.guest('POST', `/api/public/invitation/${renewed.body.path.slice(3)}`, { password: 'Lila-Pinguin-Tanzt-77!' });
  ok(claimed.status === 200, 'Clara löst den neuen Link ein');
  ok(await h.waitUntil(async () => (await call('GET', 'gateway/guests')).body.guests.find((g) => g.user_id === claraId).state !== 'invited'), 'Die App kennt das Konto');
  const late = await call('POST', `gateway/guests/${claraId}/link`, {});
  ok(late.status === 409 && /schon angemeldet/.test(late.body.error || ''), 'Nach der Anmeldung gibt es keinen neuen Link (409)');
  ok((await call('POST', 'gateway/guests/99999/link', {})).status === 404, 'Unbekannter Gast: 404');

  // Limit: at most 3 per guest and hour
  const dora = (await call('POST', 'gateway/guests', { name: 'Dora', link_days: 7, account_days: 30 })).body;
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await call('POST', `gateway/guests/${dora.guest.user_id}/link`, {})).status);
  ok(codes.join(',') === '201,201,201,429,429', `Begrenzung je Gast und Stunde (${codes.join(',')})`);

  // admin only
  await call('POST', 'users', { name: 'shop', password: 'shop-password-1234', role: 'workshop' });
  await call('POST', 'auth/login', { name: 'shop', password: 'shop-password-1234' }, 'shop');
  ok([401, 403].includes((await call('POST', `gateway/guests/${dora.guest.user_id}/link`, {}, 'shop')).status), 'Werkstatt darf keinen neuen Link erzeugen');
  const erika = (await call('POST', 'gateway/guests', { name: 'Erika', link_days: 7, account_days: 30 })).body;
  ok((await call('POST', `gateway/guests/${erika.guest.user_id}/link`, { link_days: 31 })).status === 400, 'Ungültige Tage: 400');

  // The gateway rebuild would only get the new link: the hash in the app matches the new link
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'), { readOnly: true });
  try {
    const row = db.prepare('SELECT token_hash FROM gateway_guests WHERE user_id = ?').get(dora.guest.user_id);
    ok(typeof row.token_hash === 'string' && row.token_hash.length === 64, 'Hash des letzten Links gespeichert');
  } finally { db.close(); }
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await h.stopServers();
}
