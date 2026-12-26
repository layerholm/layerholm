// Saving a form keeps what it could not show: a hygrometer, the detectors before they are loaded, quiet hours and records of a
// printer out of use, a start page that is switched off, the sockets after a failed load. Edge at 375 and 1280 px, no real devices.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { clickOn } from './edge-click.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
const password = crypto.randomBytes(9).toString('hex');
const MODAL_SAVE = '#modal form button[type=submit]';
let page, edge, old, unit, plate, hotend, user, spot;

/** Click the dialog's save button and wait until the dialog is closed. @param {string} tag @returns {Promise<void>} */
async function saveDialog(tag) {
  await clickOn(edge, MODAL_SAVE);
  ok(await page.waitFor("!document.querySelector('#modal').open"), `${tag}: Dialog gespeichert`);
}
/** Click a save button and wait until the server has answered. @param {string} selector @param {string} what @returns {Promise<void>} */
async function saveForm(selector, what) {
  await page.inPage(`(() => { window.__saved = false; const real = window.__api || (window.__api = window.api);
    window.api = async (m, ...r) => { const out = await real(m, ...r); if (m === 'PUT') window.__saved = true; return out; }; })()`);
  await clickOn(edge, selector);
  ok(await page.waitFor('window.__saved'), `${what} gespeichert`);
}
/** Is the element on screen? @param {string} selector @returns {string} */
const shown = (selector) => `document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`;
/** Let requests of this address wait until window.__go() is called. @param {string} path @returns {Promise<any>} */
const hold = (path) => page.inPage(`(() => { const real = window.api; let go; const gate = new Promise((r) => { go = r; });
  window.__go = () => { go(); window.api = real; };
  window.api = async (m, p, ...rest) => { if (m === 'GET' && p === '${path}') await gate; return real(m, p, ...rest); }; })()`);

/** Smoke detectors and idle switch-off: nothing can be saved before the stored values are there. @param {string} tag */
async function checkLoading(tag) {
  await call('PUT', 'safety/smoke', { entities: 'binary_sensor.smoke', states: 'on' });
  ok(await page.open('#stock', '!!window.api'), `${tag}: App offen`);
  await hold('safety/status');
  await page.inPage("location.hash = '#settings?g=power&f=smoke-form'");
  ok(await page.waitFor(shown('#smoke-form button[type=submit], #smoke-form .btn.primary')), `${tag}: Melder-Formular`);
  ok(await page.inPage("[...document.querySelectorAll('#smoke-form button[type=submit], #smoke-form button:not([type])')].every((b) => b.disabled)"),
    `${tag}: Speichern wartet, bis die Melder geladen sind`);
  await page.inPage('window.__go()');
  const free = "!document.querySelector('#smoke-form button[type=submit], #smoke-form .btn.primary').disabled";
  ok(await page.waitFor(`document.querySelector('#smoke-ent').value === 'binary_sensor.smoke' && ${free}`), `${tag}: danach frei`);
}

/** A failed load of the sockets leaves nothing to save. @param {string} tag */
async function checkFailedLoad(tag) {
  await call('PUT', 'power/config', { strips: 'tasmota:127.0.0.1:9', map: { 'tasmota:127.0.0.1:9#0': 'other' } });
  ok(await page.open('#stock', '!!window.api'), `${tag}: App offen`);
  await page.inPage(`(() => { const real = window.api;
    window.api = (m, p, ...r) => (m === 'GET' && p === 'power/config' ? Promise.reject(new Error('weg')) : real(m, p, ...r)); })()`);
  await page.inPage("location.hash = '#settings?g=power&f=pw-outlets'");
  ok(await page.waitFor("document.querySelector('#pw-form button[type=submit]')?.disabled"), `${tag}: Speichern gesperrt, wenn die Dosen nicht geladen sind`);
}

/** Hygrometer form and quiet hours. @param {string} tag */
async function checkForms(tag) {
  await call('PUT', 'humidity/sensors', { location: spot, entity: 'sensor.box_humidity', max_rh: 30 });
  ok(await page.open('#humidity', shown('#hum-form select')), `${tag}: Luftfeuchte`);
  await page.inPage(`(() => { const s = document.querySelector('#hum-form select'); s.value = ${JSON.stringify(spot)}; s.dispatchEvent(new Event('change')); })()`);
  /** Is the hygrometer stored with this limit? @param {number} limit */
  const kept = async (limit) => (await call('GET', 'humidity')).sensors.some((s) => s.entity === 'sensor.box_humidity' && Number(s.max_rh) === limit);
  await clickOn(edge, '#hum-form button[type=submit]');
  ok(await page.waitFor("document.body.innerText.includes('Nichts geändert')"), `${tag}: Hygrometer: ohne Änderung sagt die App es`);
  ok(await kept(30), `${tag}: Speichern ohne Änderung behält das Hygrometer`);
  await page.inPage("document.querySelector('#hum-form [name=max_rh]').value = '35'");
  await saveForm('#hum-form button[type=submit]', `${tag}: Hygrometer`);
  ok(await kept(35), `${tag}: nur die Grenze geändert: der Sensor bleibt`);

  await call('PUT', 'settings', { quiet_hours: { all: '22:00-07:00', [old]: '12:00-13:00' } });
  ok(await page.open('#settings?g=printer&f=quiet-form', shown('#quiet-form button')), `${tag}: Ruhezeiten`);
  await page.inPage("(() => { const f = document.querySelector('#quiet-form [name=q_all]'); f.dispatchEvent(new Event('pointerdown', { bubbles: true }));"
    + " f.value = '21:00-07:00'; })()");
  await saveForm('#quiet-form button[type=submit]', `${tag}: Ruhezeit`);
  const quiet = (await call('GET', 'settings')).quiet_hours;
  ok(quiet?.all === '21:00-07:00' && quiet[old] === '12:00-13:00', `${tag}: Ruhezeit des Druckers außer Betrieb bleibt`);
}

/** The QR labels of a location, when the label list could not be loaded. @param {string} tag */
async function checkLabels(tag) {
  await call('PUT', 'labels/assign', { location: spot, codes: ['K-1'] });
  ok(await page.open('#settings?g=stock', `typeof locationsEdit === 'function' && state.locations.some((l) => l.name === ${JSON.stringify(spot)})`), `${tag}: Lager`);
  await page.inPage(`(() => { const real = window.api; window.api = (m, p, ...r) => (p === 'labels/codes' ? Promise.reject(new Error('weg')) : real(m, p, ...r));
    return locationsEdit(state.locations.find((l) => l.name === ${JSON.stringify(spot)})); })()`);
  ok(await page.waitFor("document.querySelector('#modal').open && !!document.querySelector('#modal [name=qr_codes]')"), `${tag}: Dialog Lagerort`);
  await page.inPage("(() => { const i = document.querySelector('#modal [name=qr_codes]'); if (!i.disabled) i.value = 'K-2'; })()");
  await saveDialog(tag);
  ok((await call('GET', 'labels/codes')).find((c) => c.code === 'K-1')?.location === spot, `${tag}: Etikett bleibt, wenn die Liste nicht geladen war`);
}

/** Dialogs of records that belong to a printer out of use, and the start page of a user. @param {string} tag */
async function checkDialogs(tag) {
  ok(await page.open('#settings?g=printer', `!!document.querySelector('[data-uedit="${unit}"]')`), `${tag}: Einstellungen Drucker`);
  await page.inPage(`document.querySelector('[data-uedit="${unit}"]').click()`);
  ok(await page.waitFor("document.querySelector('#modal').open"), `${tag}: Dialog Einheit`);
  await page.check(tag, 'Mehrfarb-Einheit eines Druckers außer Betrieb', Number(tag.split(' ')[0]));
  await saveDialog(tag);
  ok((await call('GET', 'ams')).find((u) => u.id === unit).printer_id === old, `${tag}: Einheit bleibt beim Drucker`);

  ok(await page.open('#plates', `!!document.querySelector('[data-pl="${plate}"]')`), `${tag}: Druckplatten`);
  await page.inPage(`document.querySelector('[data-pl="${plate}"]').click()`);
  ok(await page.waitFor("document.querySelector('#modal').open"), `${tag}: Dialog Platte`);
  await saveDialog(tag);
  ok((await call('GET', 'plates')).find((p) => p.id === plate).printer_id === old, `${tag}: Platte bleibt beim Drucker`);

  await call('PUT', 'comfort/startpage', { user_id: user, page: 'board' });
  await setFeatures(call, { board: false });
  ok(await page.open('#settings?g=account', `!!document.querySelector('[data-uedit2="${user}"]')`), `${tag}: Konto`);
  await page.inPage(`document.querySelector('[data-uedit2="${user}"]').click()`);
  ok(await page.waitFor("document.querySelector('#modal [name=start_page]')"), `${tag}: Benutzerdialog`);
  ok(await page.inPage("document.querySelector('#modal [name=start_page]').value === 'board'"), `${tag}: abgeschaltete Startseite bleibt gewählt`);
  await setFeatures(call, { board: true });
}

/** Hotend of a printer out of use: the window shows its place and saving keeps it. @param {string} tag */
async function checkHotend(tag) {
  const note = `Notiz ${tag}`;
  ok(await page.open('#nozzles', `state.hotends.some((h) => h.id === ${hotend})`), `${tag}: Hotends`);
  await page.inPage(`(formEditRecord('hotends', state.hotends.find((h) => h.id === ${hotend}), () => {}), true)`);
  ok(await page.waitFor("!!document.querySelector('#modal[open] [name=tool_slot]')"), `${tag}: Dialog Hotend`);
  /** What the window says about the place of the hotend. */
  const place = await page.inPage(`(() => { const [box, slot, tool] = ['changer', 'slot_compartment', 'tool_slot'].map((n) => document.querySelector('#modal [name=' + n + ']'));
    return [box.checked, slot.value, !box.closest('label').hidden, tool.selectedOptions[0].textContent].join(', '); })()`);
  ok(place === 'true, 5, true, Werkzeug 2', `${tag}: Hotend zeigt Platz, Düsenwechsler und Fach (${place})`);
  await clickOn(edge, '#modal [name=notes]');
  await page.inPage(`document.querySelector('#modal [name=notes]').value = ${JSON.stringify(note)}`);
  await saveDialog(tag);
  const h = (await call('GET', 'hotends')).find((x) => x.id === hotend);
  ok(h.notes === note && h.printer_id === old && h.tool_slot === 1 && Number(h.changer) === 1 && h.slot_compartment === 5,
    `${tag}: Hotend behält Platz, Düsenwechsler und Fach (${[h.notes, h.printer_id, h.tool_slot, h.changer, h.slot_compartment].join(', ')})`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password });
  await setFeatures(call, { power_meter: true, smoke_alarm: true, humidity: true, quiet_hours: true, board: true, home_page: true, hotends: true });
  await call('POST', 'printers', { name: 'Zwei' });
  await call('POST', 'printers', { name: 'Drei' }); // two printers in use: the unit dialog offers the choice
  old = (await call('POST', 'printers', { name: 'Alt' })).id;
  await call('POST', 'locations', { name: 'Trockenbox' });
  spot = 'Trockenbox';
  unit = (await call('POST', 'ams_units', { name: 'AMS alt', type: 'AMS', slots: 4, printer_id: old })).id;
  plate = (await call('POST', 'plates', { name: 'Platte alt', printer_id: old })).id;
  hotend = (await call('POST', 'hotends', { name: 'Vortek', size: 0.4, status: 'installed', printer_id: old, tool_slot: 1, changer: 1, slot_compartment: 5 })).id;
  await call('PUT', `printers/${old}`, { active: false });
  await call('POST', 'users', { name: 'bench', password, role: 'workshop' });
  user = (await call('GET', 'users')).users.find((u) => u.name === 'bench').id;
  await edgeSession('edge-keeps-', S, call, async (p, e) => {
    page = p;
    edge = e;
    for (const width of [375, 1280]) {
      const tag = `${width} px`;
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      for (const check of [checkLoading, checkFailedLoad, checkForms, checkDialogs, checkHotend, checkLabels]) await check(tag);
    }
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
