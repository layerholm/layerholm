// german-all: allow legacy names (old request fields, old values and old catalog names of the guest gateway pages in the app)
// B4 legacy: the old German request fields of the guest gateway pages in the app still work for a signed-in owner (alias table block "# B4"
// in lib/http/field-aliases.tsv), are counted under 'Mehr > Status > Alte Namen', never pass a check and never open a door. Answers carry the new names only.
// The English names are tested in tests/b4-names-test.mjs. Counter-check: without the block "# B4" the old fields do nothing (red).
// Run: node tests/b4-names-legacy-test.mjs
import { ok, client } from './helpers.mjs';
import { startError, startWithApp } from './gateway-helpers.mjs';
import { checkGuestLine, pickupOk, printedWish, setupOwner, storedCatalog } from './b4-helpers.mjs';

const { gateway, app, call, guest, stopServers, waitUntil: until, appWish } = await startWithApp('lh-b4legacy-');
const OLD = ['gaeste', 'zustand', 'einladung_bis', 'laeuft_ab_am', 'dauerhaft', 'angelegt_am', 'sperre_ausstehend', 'gast', 'pfad', 'link_tage', 'verbunden', 'eingerichtet',
  'adresse', 'zuletzt', 'letzter_fehler', 'version_abweichung', 'selbsttest', 'pforte_dateien', 'gast_adresse', 'stand_abgelehnt', 'loeschung_offen', 'wahl', 'uebernommen',
  'abgelehnt', 'offen', 'seit', 'bestaetigt', 'abholbereit', 'termin', 'foto_abgelehnt', 'eintraege', 'katalog', 'eigener', 'grenzen', 'vorgabe', 'arten', 'vorschlag',
  'alternativen', 'begruendung', 'rechtesystem', 'trennung', 'geprueft_am', 'konten', 'einladungen', 'wuensche'];
/** @param {string} text JSON text of an answer @returns {string[]} old names that appear as a key anywhere in it */
const oldKeys = (text) => OLD.filter((k) => new RegExp(`"${k}":`).test(text));
/** @param {string} old old field name @returns {Promise<number>} how often it was counted */
async function counted(old) {
  const list = (await call('GET', 'status')).body.legacy_use.api_paths;
  let sum = 0;
  for (const p of list) if (String(p.old).endsWith(`: ${old}`)) sum += p.count;
  return sum;
}

if (!gateway.running || !app.isReady) ok(false, startError(gateway, app));
else {
  try {
    await setupOwner(call, until);

    // 1. Status: new names only, self-test with new names
    const st = await call('GET', 'gateway/status');
    ok(oldKeys(st.text).length === 0, `Status ohne alte Namen (${oldKeys(st.text)})`);
    // 2. Invitation: old fields work, new ones win, answer with new names
    const inv = await call('POST', 'gateway/guests', { name: 'Anna', link_tage: 3, konto_tage: 10 });
    ok(inv.status === 201 && inv.body.link_days === 3 && inv.body.path.startsWith('/e/')
      && inv.body.guest.state === 'invited', `Einladung mit alten Feldern (${inv.status} ${inv.text.slice(0, 120)})`);
    ok(oldKeys(inv.text).length === 0, `Antwort der Einladung ohne alte Namen (${oldKeys(inv.text)})`);
    ok(await counted('link_tage') >= 1 && await counted('konto_tage') >= 1, 'Status › Alte Namen zählt link_tage und konto_tage');
    const both = await call('POST', 'gateway/guests', { name: 'Bert', link_tage: 7, link_days: 2, permanent: true });
    ok(both.status === 201 && both.body.link_days === 2, 'alt und neu zugleich: neu gilt');
    const dora = await call('POST', 'gateway/guests', { name: 'Dora', dauerhaft: true });
    ok(dora.status === 201 && dora.body.guest.permanent === true && await counted('dauerhaft') >= 1, 'altes Feld dauerhaft wirkt und wird gezählt');
    const renew = await call('POST', `gateway/guests/${inv.body.guest.user_id}/link`, { link_tage: 2 });
    ok(renew.status === 201 && renew.body.link_days === 2 && oldKeys(renew.text).length === 0, 'Neuer Link mit altem Feld link_tage');

    // 3. List and actions
    const list = await call('GET', 'gateway/guests');
    ok(oldKeys(list.text).length === 0 && Array.isArray(list.body.guests) && list.body.guests.length === 3, `Liste: guests und Zeilen ohne alte Namen (${oldKeys(list.text)})`);
    const anna = await checkGuestLine(list, call, guest, until);
    const fresh = await guest('POST', '/api/wishes', { titel: 'Vase' }, anna.cookie);
    ok(await until(async () => !!(await appWish('Vase'))), `Wunsch kommt in die App (${fresh.status} ${fresh.text.slice(0, 100)})`);
    const blocked = await call('PUT', `gateway/guests/${anna.id}`, { aktion: 'sperren' });
    ok(blocked.status === 200 && blocked.body.state === 'blocked'
      && await counted('aktion') >= 1, `PUT mit altem Feld aktion wirkt (${blocked.status} ${blocked.text.slice(0, 120)})`);
    ok((await call('PUT', `gateway/guests/${anna.id}`, { action: 'freigeben' })).body.state === 'active', 'Gegenprobe: das neue Feld action allein');
    const ext = await call('PUT', `gateway/guests/${anna.id}`, { aktion: 'befristen', tage: 4 });
    ok(ext.status === 200 && ext.body.permanent === false && await counted('tage') >= 1, 'Befristen mit altem Feld tage');

    // 4. Access, emergency lock, rebuild
    const acc = await call('PUT', 'gateway/access', { wahl: 'zwei_faktor', bestaetigt: true });
    ok(acc.status === 200 && acc.body.choice === 'two_factor' && oldKeys(acc.text).length === 0, `Zugang mit alten Feldern (${acc.status} ${acc.text.slice(0, 120)})`);
    const loose = await call('PUT', 'gateway/access', { wahl: 'starkes_kennwort' });
    await call('PUT', 'gateway/access', { choice: 'aus', confirmed: true });
    ok(loose.status === 400, `Zugang lockern ohne Bestätigung: 400 auch mit dem alten Namen (${loose.status} ${loose.text.slice(0, 100)})`);
    const lock = await call('POST', 'gateway/emergency', { an: true, bestaetigt: true });
    ok(lock.status === 200 && lock.body.locked === true && oldKeys(lock.text).length === 0, `Notfall-Sperre mit alten Feldern (${lock.text.slice(0, 120)})`);
    const unlock = await call('POST', 'gateway/emergency', { an: false, bestaetigt: true });
    ok(unlock.status === 200 && unlock.body.locked === false, 'Sperre aufgehoben');
    ok((await call('POST', 'gateway/emergency', { an: true })).status === 400, 'Sperre ohne Bestätigung: 400');
    const rb = await call('POST', 'gateway/rebuild', { bestaetigt: true });
    ok(rb.status === 200 && typeof rb.body.accounts?.created === 'number' && oldKeys(rb.text).length === 0, `Neuaufbau mit altem Feld bestaetigt (${rb.text.slice(0, 160)})`);
    const gs = (await call('GET', 'gateway/rebuild')).body;
    ok(oldKeys(JSON.stringify(gs)).length === 0 && 'running' in gs && 'report' in gs, 'Neuaufbau: Stand mit running/report');

    // 5. Catalog: old request names in, new names out, stored form is English since NAMES_VERSION 13
    const own = { katalog: { fragen: [{ id: 'zweck', text: 'Wofür?', antworten: [{ id: 'deko', text: 'Deko', punkte: { PLA: 5 }, kurz: 'Deko' },
      { id: 'aussen', text: 'Draußen', punkte: { ASA: 5 }, ausschluss: ['PLA'], kurz: 'Draußen' }] }] } };
    const put = await call('PUT', 'gateway/catalog', own);
    ok(put.status === 200 && put.body.catalog.questions[0].answers[1].exclude[0] === 'PLA' && put.body.custom === true && oldKeys(put.text).length === 0,
      `Katalog mit alten Namen gespeichert, Antwort mit neuen (${put.status} ${put.text.slice(0, 120)})`);
    const stored = storedCatalog(app);
    ok(/"questions"/.test(stored) && /"answers"/.test(stored) && !/"fragen"/.test(stored),
      'gespeicherter Katalog hat englische Schlüssel (NAMES_VERSION 13, --values-back holt die deutschen zurück)');
    const prev = await call('POST', 'gateway/catalog/preview', { katalog: own.katalog, antworten: { zweck: 'deko' } });
    ok(prev.status === 200 && prev.body.suggestion === 'PLA'
      && oldKeys(prev.text).length === 0, `Vorschau mit alten Namen: suggestion (${prev.status} ${prev.text.slice(0, 160)})`);
    ok((await call('PUT', 'gateway/catalog', { katalog: { fragen: [] } })).status === 400, 'Ungültiger Katalog mit altem Feld: 400');
    // 5b. IDs spelled like an old field name (F2): a new client must get them back unchanged, in the saved catalog and in the key of the preview answers
    const idCatalog = { catalog: { questions: [{ id: 'kurz', text: 'Wie?', answers: [{ id: 'punkte', text: 'Ja', points: { PLA: 5 }, short: 'Ja' },
      { id: 'ausschluss', text: 'Nein', points: { PETG: 5 }, short: 'Nein' }] }] } };
    const putIds = await call('PUT', 'gateway/catalog', idCatalog);
    const idsBack = putIds.body.catalog?.questions?.[0];
    ok(putIds.status === 200 && idsBack?.id === 'kurz' && idsBack.answers.map((/** @type {any} */ a) => a.id).join() === 'punkte,ausschluss',
      `Katalog mit Frage-ID kurz und Antwort-ID punkte bleibt (${putIds.text.slice(0, 140)})`);
    const prevIds = await call('POST', 'gateway/catalog/preview', { catalog: idCatalog.catalog, answers: { kurz: 'punkte' } });
    ok(prevIds.status === 200 && prevIds.body.suggestion === 'PLA',
      `Vorschau: der Schlüssel kurz der Antworten bleibt eine Frage-ID (${prevIds.status} ${prevIds.text.slice(0, 140)})`);
    const prevOld = await call('POST', 'gateway/catalog/preview', {
      katalog: { fragen: [{ id: 'kurz', text: 'Wie?', antworten: [{ id: 'punkte', text: 'Ja', punkte: { PLA: 5 }, kurz: 'Ja' },
      { id: 'ausschluss', text: 'Nein', punkte: { PETG: 5 }, kurz: 'Nein' }] }] }, antworten: { kurz: 'punkte' } });
    ok(prevOld.status === 200 && prevOld.body.suggestion === 'PLA',
      `Vorschau mit alten Namen und Frage-ID kurz (${prevOld.status} ${prevOld.text.slice(0, 140)})`);
    await call('DELETE', 'gateway/catalog');

    // 6. Pickup and photo
    const { id, day } = await printedWish(call, appWish);
    const pick = await call('PUT', `gateway/wish/${id}/pickup`, { abholbereit: true, hinweis: 'Tür links', termin: { tag: day, zeit: '16:30' } });
    pickupOk(pick, day, 'Abholung mit alten Feldern');
    ok(oldKeys(pick.text).length === 0 && await counted('abholbereit') >= 1 && await counted('tag') >= 1, 'Abholung: Antwort ohne alte Namen, alte Felder gezählt');
    ok((await call('PUT', `gateway/wish/${id}/pickup`, { termin_bestaetigen: true })).status === 409, 'Bestätigen ohne Vorschlag des Gasts: 409 mit dem alten Namen');

    // 7. Rights: the alias never opens a door
    ok((await call('POST', 'gateway/guests', { name: 'X', dauerhaft: true }, 'reader')).status === 403, 'Rolle „Nur ansehen“: Einladen mit altem Feld bleibt verboten');
    ok((await call('PUT', 'gateway/access', { wahl: 'aus', bestaetigt: true }, 'reader')).status === 403, 'Rolle „Nur ansehen“: Zugang mit altem Feld bleibt verboten');
    ok((await call('POST', 'gateway/emergency', { an: true, bestaetigt: true }, 'reader')).status === 403, 'Rolle „Nur ansehen“: Notfall mit altem Feld bleibt verboten');
    const anon = client(app.H);
    ok((await anon('POST', 'gateway/guests', { name: 'X', dauerhaft: true })).status === 401, 'anonym: Einladen mit altem Feld bleibt 401');
    ok((await anon('POST', 'gateway/rebuild', { bestaetigt: true })).status === 401, 'anonym: Neuaufbau mit altem Feld bleibt 401');

  } finally { await stopServers(); }
}
