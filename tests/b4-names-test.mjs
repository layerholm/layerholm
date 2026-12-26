// B4: English request and answer names of the guest gateway in the app (guests, access, emergency lock, rebuild, catalog, pickup, status with self-test).
// Requests use the new names, answers carry the new names only, the Art. 15 information has English keys. The old request fields are tested in
// tests/b4-names-legacy-test.mjs.
// Run: node tests/b4-names-test.mjs
import { ok, client } from './helpers.mjs';
import { startError, startWithApp } from './gateway-helpers.mjs';
import { checkGuestLine, pickupOk, printedWish, setupOwner, storedCatalog } from './b4-helpers.mjs';

const { gateway, app, call, guest, stopServers, waitUntil, appWish } = await startWithApp('lh-b4-');

if (!gateway.running || !app.isReady) ok(false, startError(gateway, app));
else {
  try {
    await setupOwner(call, waitUntil);

    // 1. Status: new names only, self-test with new names
    const st = await call('GET', 'gateway/status');
    ok(['enabled', 'configured', 'connected', 'last_sync', 'last_error', 'version_mismatch', 'self_test', 'gateway_files', 'guest_address', 'state_rejected', 'deletions_open']
      .every((k) => k in st.body), 'Status trägt die neuen Namen');
    ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.self_test?.permission_system !== undefined), 'Selbsttest kommt an (permission_system)');
    const sf = (await call('GET', 'gateway/status')).body.self_test;
    ok(['permission_system', 'separation', 'checked_at'].every((k) => k in sf)
  , 'Selbsttest: permission_system, separation, checked_at');

    // 2. Invitation
    const inv = await call('POST', 'gateway/guests', { name: 'Anna', link_days: 3, account_days: 10 });
    ok(inv.status === 201 && inv.body.link_days === 3 && inv.body.path.startsWith('/e/')
      && inv.body.guest.state === 'invited', `Einladung (${inv.status} ${inv.text.slice(0, 120)})`);
    const dora = await call('POST', 'gateway/guests', { name: 'Dora', permanent: true });
    ok(dora.status === 201 && dora.body.guest.permanent === true, 'Feld permanent wirkt');
    const renew = await call('POST', `gateway/guests/${inv.body.guest.user_id}/link`, { link_days: 2 });
    ok(renew.status === 201 && renew.body.link_days === 2, 'Neuer Link mit link_days');

    // 3. List and actions
    const list = await call('GET', 'gateway/guests');
    ok(Array.isArray(list.body.guests) && list.body.guests.length === 2, 'Liste: guests und Zeilen');
    const anna = await checkGuestLine(list, call, guest, waitUntil);
    const fresh = await guest('POST', '/api/wishes', { title: 'Vase' }, anna.cookie);
    ok(await waitUntil(async () => !!(await appWish('Vase'))), `Wunsch kommt in die App (${fresh.status} ${fresh.text.slice(0, 100)})`);
    const own15 = await guest('GET', '/api/auth/data-access', undefined, anna.cookie);
    ok(own15.status === 200 && typeof own15.data.gateway?.failed_attempts_counted === 'number',
      `Auskunft des Gasts hat englische Schlüssel (${own15.status} ${own15.text.slice(0, 200)})`);
    const blocked = await call('PUT', `gateway/guests/${anna.id}`, { action: 'block' });
    ok(blocked.status === 200 && blocked.body.state === 'blocked', `PUT action lock (${blocked.status} ${blocked.text.slice(0, 120)})`);
    ok((await call('PUT', `gateway/guests/${anna.id}`, { action: 'release' })).body.state === 'active', 'Gegenprobe: das neue Feld action allein');
    const ext = await call('PUT', `gateway/guests/${anna.id}`, { action: 'limit', days: 4 });
    ok(ext.status === 200 && ext.body.permanent === false, 'Befristen mit days');

    // 4. Access, emergency lock, rebuild
    const acc = await call('PUT', 'gateway/access', { choice: 'two_factor', confirmed: true });
    ok(acc.status === 200 && acc.body.choice === 'two_factor', `Zugang (${acc.status} ${acc.text.slice(0, 120)})`);
    const loose = await call('PUT', 'gateway/access', { choice: 'strong_password' });
    await call('PUT', 'gateway/access', { choice: 'off', confirmed: true });
    ok(loose.status === 400, `Zugang lockern ohne Bestätigung: 400 (${loose.status} ${loose.text.slice(0, 100)})`);
    const lock = await call('POST', 'gateway/emergency', { locked: true, confirmed: true });
    ok(lock.status === 200 && lock.body.locked === true, `Notfall-Sperre (${lock.text.slice(0, 120)})`);
    const unlock = await call('POST', 'gateway/emergency', { locked: false, confirmed: true });
    ok(unlock.status === 200 && unlock.body.locked === false, 'Sperre aufgehoben');
    ok((await call('POST', 'gateway/emergency', { locked: true })).status === 400, 'Sperre ohne Bestätigung: 400');
    const rb = await call('POST', 'gateway/rebuild', { confirmed: true });
    ok(rb.status === 200 && typeof rb.body.accounts?.created === 'number', `Neuaufbau mit confirmed (${rb.text.slice(0, 160)})`);
    const gs = (await call('GET', 'gateway/rebuild')).body;
    ok('running' in gs && 'report' in gs, 'Neuaufbau: Stand mit running/report');

    // 5. Catalog: English names in and out, the stored form is English too
    const own = { catalog: { questions: [{ id: 'purpose', text: 'Wofür?', answers: [{ id: 'decor', text: 'Deko', points: { PLA: 5 }, short: 'Deko' },
      { id: 'outside', text: 'Draußen', points: { ASA: 5 }, exclude: ['PLA'], short: 'Draußen' }] }] } };
    const put = await call('PUT', 'gateway/catalog', own);
    ok(put.status === 200 && put.body.catalog.questions[0].answers[1].exclude[0] === 'PLA' && put.body.custom === true,
      `Katalog gespeichert (${put.status} ${put.text.slice(0, 120)})`);
    const stored = storedCatalog(app);
    ok(/"questions"/.test(stored) && /"answers"/.test(stored), 'gespeicherter Katalog hat englische Schlüssel');
    const prev = await call('POST', 'gateway/catalog/preview', { catalog: own.catalog, answers: { purpose: 'decor' } });
    ok(prev.status === 200 && prev.body.suggestion === 'PLA', `Vorschau: suggestion (${prev.status} ${prev.text.slice(0, 160)})`);
    ok((await call('PUT', 'gateway/catalog', { catalog: { questions: [] } })).status === 400, 'Ungültiger Katalog: 400');
    await call('DELETE', 'gateway/catalog');

    // 6. Pickup and photo
    const { id, day } = await printedWish(call, appWish);
    const pick = await call('PUT', `gateway/wish/${id}/pickup`, { ready_for_pickup: true, pickup_hint: 'Tür links', appointment: { day, time: '16:30' } });
    pickupOk(pick, day, 'Abholung');
        ok((await call('PUT', `gateway/wish/${id}/pickup`, { confirm_appointment: true })).status === 409, 'Bestätigen ohne Vorschlag des Gasts: 409');

    // 7. Rights
    ok((await call('POST', 'gateway/guests', { name: 'X', permanent: true }, 'reader')).status === 403, 'Rolle „Nur ansehen“: Einladen bleibt verboten');
    ok((await call('PUT', 'gateway/access', { choice: 'off', confirmed: true }, 'reader')).status === 403, 'Rolle „Nur ansehen“: Zugang bleibt verboten');
    ok((await call('POST', 'gateway/emergency', { locked: true, confirmed: true }, 'reader')).status === 403, 'Rolle „Nur ansehen“: Notfall bleibt verboten');
    const anon = client(app.H);
    ok((await anon('POST', 'gateway/guests', { name: 'X', permanent: true })).status === 401, 'anonym: Einladen bleibt 401');
    ok((await anon('POST', 'gateway/rebuild', { confirmed: true })).status === 401, 'anonym: Neuaufbau bleibt 401');

    // 8. Art. 15 information has English keys
    const info = JSON.stringify((await call('GET', `wishes/data-info/${anna.id}`)).body);
    ok(/"loose_files"|"failed_attempts_counted"/.test(info), 'Auskunft nach Art. 15 hat englische Schlüssel');
  } finally { await stopServers(); }
}
