// Narrow window next to the slicer (public/companion.js, feature companion) in Edge (headless, 127.0.0.1 only, invented printers and rolls):
// off by default, the button in the stock and its fallback for a blocked window, empty cases, rolls by slot and stock, printer choice, search,
// "is it enough?", print values with copy, refresh after sleep, keyboard, "view only" without writes and prices, 320/375/480/1280 px light and dark.
// With COMPANION_SHOTS=<folder> the test writes one PNG per case there. Without Edge: the test reports itself as skipped.
// Run: node tests/companion-edge-test.mjs
import crypto from 'node:crypto';
import { waitUntil, ok, skip, startServer, client, setFeatures, printersAsBefore } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, edgeOpen, edgeShot, edgeClean, ERROR_CATCHER, settled } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PFAD setzen)'); process.exit(0); }
const SHOTS = process.env.COMPANION_SHOTS || '';
const PW = crypto.randomBytes(9).toString('hex');
const S = await startServer();
const call = client(S.H);
let edge, start;
/** Run JavaScript in the open page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** Wait until an expression in the page becomes true. @param {string} ready @returns {Promise<boolean>} */
const until = (ready) => waitUntil(() => inPage(`!!(function () { try { return ${ready}; } catch (e) { return false; } })()`), 10000, 100);
/** Visible text of the lists. @returns {Promise<string>} */
const listText = () => inPage("document.querySelector('#companion-list').innerText");
/** Open the narrow page and wait for the loaded lists. @param {string} [what] @returns {Promise<boolean>} */
const openPage = (what = "document.querySelector('#companion-list') && !document.querySelector('#companion-list').innerText.includes('Lädt')") =>
  edgeOpen(edge, `${S.H}/#companion`, what);
/** Type into a field the way the page hears it. @param {string} selector @param {string} value @returns {Promise<any>} */
const type = (selector, value) => inPage(`(() => { const f = document.querySelector('${selector}'); f.value = '${value}';`
  + ` f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** Text of the row of a color. @param {string} color @returns {Promise<string>} */
const rowText = (color) => inPage(`[...document.querySelectorAll('.companion-row')].find((r) => r.innerText.includes('${color}'))?.innerText || ''`);
/** Click the row of a color. @param {string} color @returns {Promise<any>} */
const tapRow = (color) => inPage(`[...document.querySelectorAll('.companion-row')].find((r) => r.innerText.includes('${color}')).click()`);
/** Press a key on the focused element. @param {string} key @param {number} code @param {string} [text] @returns {Promise<void>} */
async function press(key, code, text) {
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, ...(text ? { text } : {}) });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
}
/** Screen size and color scheme. @param {number} width @param {boolean} dark @returns {Promise<void>} */
async function screen(width, dark) {
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
}

/** Without the function the page says so and the stock has no button. @returns {Promise<void>} */
async function switchedOff() {
  ok(await edgeOpen(edge, `${S.H}/#stock`, "!!document.querySelector('#b-caps')"), 'Lager geladen');
  ok(await inPage("!document.querySelector('#companion-open')"), 'ab Werk aus: kein Knopf „Schmales Fenster öffnen“');
  const off = "/Funktion ist ausgeschaltet/.test(document.querySelector('#view').innerText)";
  ok(await edgeOpen(edge, `${S.H}/#companion`, off), 'ab Werk aus: die Seite meldet „ausgeschaltet“');
}

/** No printer, no unit, no roll. @returns {Promise<void>} */
async function emptyCases() {
  ok(await openPage(), 'leer: Seite da');
  ok((await listText()).includes('Noch keine Rolle im Lager.'), 'leer: keine Rolle wird gesagt');
  ok(await inPage("document.querySelector('#companion-printer').hidden"), 'leer: der Drucker ab Werk steht in keiner Auswahl');
  await edgeClean(edge, ok, 'ohne Rollen', 375);
  await call('POST', 'spools', { manufacturer: 'Solo', material: 'PLA', color: 'Weiß', weight_g: 1000, remaining_g: 400, status: 'opened', location: 'Regal' });
  ok(await openPage() && (await listText()).includes('Keine Fächer angelegt.'), 'ohne AMS: Fächer-Abschnitt sagt es, die Rolle steht im Lager');
  ok((await listText()).includes('Weiß'), 'ohne AMS: die Rolle erscheint');
}

/** Two printers with one unit each, rolls in and outside, a variety with print values and a slicer profile. @returns {Promise<{ pid: number[] }>} */
async function seed() {
  const pid = [];
  for (const name of ['Links', 'Rechts']) pid.push((await call('POST', 'printers', { name, active: true })).body.id);
  const units = [];
  for (const [i, name] of ['AMS Links', 'AMS Rechts'].entries()) units.push((await call('POST', 'ams_units', { name, type: 'AMS', slots: 4, printer_id: pid[i] })).body.id);
  /** Create one opened SUNLU PETG spool. @type {(color: string, extra: object) => Promise<any>} */
  const addSpool = async (color, extra) => (await call('POST', 'spools', { manufacturer: 'SUNLU', material: 'PETG', color, weight_g: 1000, status: 'opened', price: 19.99,
    ...extra })).body;
  const green = await addSpool('Grün', { remaining_g: 100, dried_at: '2026-12-01' }), blue = await addSpool('Blau', { remaining_g: 800 });
  await call('POST', 'ams/load', { unit_id: units[0], slot: 2, spool_id: green.id });
  await call('POST', 'ams/load', { unit_id: units[1], slot: 1, spool_id: blue.id });
  await addSpool('Rot', { remaining_g: 500, location: 'Regal' });
  await addSpool('Grau', { location: 'Kiste' });
  await addSpool('Schwarz', { status: 'empty' });
  await call('POST', 'profiles/import', { type: 'filament', name: 'SUNLU PETG Grün', filament_settings_id: ['SUNLU PETG Grün'], nozzle_temperature: ['245'],
    filament_dev_ams_drying_temperature: ['65'] });
  await call('PUT', 'sorts', { manufacturer: 'SUNLU', material: 'PETG', color: 'Grün', nozzle_temp: '240', bed_temp: '80', studio_profile: 'SUNLU PETG Grün' });
  return { pid };
}

/** The button opens a window of about 380 px; a blocking browser gets the page in the tab. @returns {Promise<void>} */
async function opening() {
  ok(await edgeOpen(edge, `${S.H}/#stock`, "!!document.querySelector('#companion-open')"), 'Knopf im Lager');
  await edgeShot(edge, SHOTS, 'stock-button');
  await inPage('(window.opened = null, window.open = (...a) => { window.opened = a; return { focus() {} }; }, true)');
  await inPage("document.querySelector('#companion-open').click()");
  const opened = JSON.parse(await inPage('JSON.stringify(window.opened)'));
  ok(opened && opened[0].endsWith('#companion') && /width=380/.test(opened[2]) && /popup/.test(opened[2]), `Knopf öffnet ein schmales Fenster (${opened})`);
  ok(await inPage("location.hash === '#stock'"), 'geöffnetes Fenster: der Tab bleibt im Lager');
  await inPage('(window.open = () => null, true)');
  await inPage("document.querySelector('#companion-open').click()");
  ok(await until("location.hash === '#companion' && document.querySelector('.companion-row')"), 'blockiertes Fenster: die Seite kommt im Tab');
  ok(await inPage("!!document.querySelector('.companion a[href=\"#stock\"]') && getComputedStyle(document.querySelector('.tabbar')).display === 'none'"),
    'im Tab: Weg zurück zum Lager, keine Leiste unten');
  await inPage("document.querySelector('.companion a[href=\"#stock\"]').click()");
  ok(await until("document.querySelector('#b-caps') && !document.documentElement.dataset.companion"), 'zurück im Lager sind die Leisten wieder da');
}

/** Order of the lists, printer choice (remembered) and search. @param {number[]} pid printers @returns {Promise<void>} */
async function listsAndChoice(pid) {
  ok(await openPage("!!document.querySelector('.companion-row')"), 'Listen geladen');
  ok((await listText()).toLowerCase().includes('in den fächern: links'), 'zuerst gewählt: der erste eingetragene Drucker, der Werks-Eintrag zählt nicht');
  await type('#companion-printer', String(pid[0]));
  let text = await listText();
  ok(/In den Fächern: Links[\s\S]*Grün[\s\S]*Im Lager[\s\S]*Blau/i.test(text), 'zuerst die Fächer des Druckers, dann das Lager');
  ok(/100 g/.test(await rowText('Grün')) && /AMS Links · Fach 2/.test(await rowText('Grün')), 'Fach und Rest an der Rolle');
  ok(!text.includes('Schwarz'), 'verbrauchte Rollen fehlen');
  await type('#companion-printer', String(pid[1]));
  text = await listText();
  ok(/In den Fächern: Rechts[\s\S]*Blau[\s\S]*Im Lager[\s\S]*Grün/i.test(text), 'Drucker wechseln: dessen Fächer stehen oben');
  ok(await openPage("!!document.querySelector('.companion-row')") && await inPage(`document.querySelector('#companion-printer').value === '${pid[1]}'`),
    'die Wahl des Druckers bleibt');
  await type('#companion-printer', String(pid[0]));
  await type('#companion-q', 'rot regal');
  text = await listText();
  ok(text.includes('Rot') && !text.includes('Grün') && !text.includes('Blau'), 'Suche findet Farbe und Ort');
  await type('#companion-q', 'zzzz');
  ok((await listText()).includes('Keine Rolle passt zur Suche.'), 'Suche ohne Treffer wird gesagt');
  await type('#companion-q', '');
}

/** "Is it enough?" with the reserve of the print start check (3 % + 5 g). @returns {Promise<void>} */
async function enough() {
  await type('#companion-grams', '90');
  ok((await rowText('Grün')).includes('✓ reicht'), '90 g: 100 g Rest reichen (90 × 1,03 + 5 = 97,7)');
  await type('#companion-grams', '95');
  ok((await rowText('Grün')).includes('✗ reicht nicht'), '95 g: 100 g Rest reichen nicht (102,85)');
  ok((await rowText('Rot')).includes('✓ reicht'), '95 g: 500 g reichen');
  ok((await rowText('Grau')).includes('? Rest unbekannt'), 'ohne Messwert: unbekannt statt Ja oder Nein');
  await type('#companion-grams', '');
  ok(!(await listText()).includes('reicht'), 'ohne Eingabe keine Bewertung');
  await setFeatures(call, { spool_enough: false });
  ok(await openPage("!!document.querySelector('.companion-row')") && await inPage("!document.querySelector('#companion-grams')"), '„Reicht die Rolle?“ aus: kein Feld');
  await setFeatures(call, { spool_enough: true });
}

/** Print values open by tap and keyboard and are copied with one click. @returns {Promise<void>} */
async function values() {
  ok(await openPage("!!document.querySelector('.companion-row')"), 'Werte: Seite da');
  await tapRow('Grün');
  ok(await until("document.querySelector('#companion-list').innerText.includes('AMS-Trocknung')"), 'Profilwerte aus dem Slicer mit Trocknen');
  const text = await listText();
  ok(/Düse \(°C\)\s*240/.test(text) && /Bett \(°C\)\s*80/.test(text) && text.includes('01.12.2026') && text.includes('SUNLU PETG Grün'), 'Werte der Sorte');
  await inPage('(window.copied = [], navigator.clipboard.writeText = async (t) => { window.copied.push(t); }, true)');
  await inPage("[...document.querySelectorAll('.companion-value')].find((b) => b.innerText.includes('Düse (°C)')).click()");
  ok(await until("window.copied[0] === '240'"), 'ein Klick kopiert den Wert');
  await inPage("(navigator.clipboard.writeText = async () => { throw new Error('http'); },"
    + ' document.execCommand = () => { window.old = document.activeElement.value; return true; }, true)');
  await inPage("[...document.querySelectorAll('.companion-value')].find((b) => b.innerText.includes('Bett')).click()");
  ok(await until("window.old === '80'"), 'ohne sichere Adresse kopiert der alte Weg');
  await inPage("[...document.querySelectorAll('.companion-row')].find((r) => r.innerText.includes('Rot')).focus()");
  await press('Enter', 13, '\r');
  ok(await until("document.activeElement.getAttribute('aria-expanded') === 'true'"), 'Tastatur: Enter klappt auf, der Fokus bleibt');
  ok((await listText()).includes('Keine Druckwerte eingetragen.'), 'Sorte ohne Werte sagt es');
}

/** Refreshes itself after sleep and keeps open rolls; offline it says from when the list is. @returns {Promise<void>} */
async function refreshing() {
  const green = (await call('GET', 'spools')).body.find((s) => s.color === 'Grün');
  await call('PUT', `spools/${green.id}`, { remaining_g: 77 });
  ok(await inPage('companionTimer !== null && COMPANION_REFRESH_MS >= 30000'), 'lädt sparsam von selbst (Zeitschaltung läuft)');
  await inPage("(companionAt = 0, document.dispatchEvent(new Event('visibilitychange')), true)");
  ok(await until("document.querySelector('#companion-list').innerText.includes('77 g')"), 'nach Schlaf oder Rückkehr steht der neue Rest da');
  ok(await inPage("document.querySelectorAll('.companion-row[aria-expanded=true]').length === 2"), 'aufgeklappte Rollen bleiben offen');
  await inPage("(window.keptFetch = window.fetch, window.fetch = () => Promise.reject(new TypeError('offline')),"
    + " companionAt = Date.now() - 60000, window.dispatchEvent(new Event('online')), true)");
  ok(await until("/Keine Verbindung\\. Stand von \\d\\d:\\d\\d/.test(document.querySelector('#companion-state').innerText)"), 'ohne Server: Stand mit Uhrzeit');
  await inPage('(window.fetch = window.keptFetch, companionAt = 0, window.dispatchEvent(new Event("focus")), true)');
  ok(await until("document.querySelector('#companion-state').innerText === ''"), 'mit Server verschwindet der Hinweis');
}

/** Widths of the narrow window and of a PC screen, light and dark, with open values. @returns {Promise<void>} */
async function screens() {
  await inPage("(localStorage.setItem('deviceView', 'pc'), true)");
  for (const dark of [false, true]) {
    for (const width of [320, 375, 480, 1280]) {
      await screen(width, dark);
      const tag = `${width} px im ${dark ? 'dunklen' : 'hellen'} Design`;
      ok(await openPage("!!document.querySelector('.companion-row')"), `${tag}: Seite da`);
      await tapRow('Grün');
      await type('#companion-grams', '95');
      await until("document.querySelector('#companion-list').innerText.includes('AMS-Trocknung')");
      await settled(edge);
      await edgeShot(edge, SHOTS, `companion-${width}-${dark ? 'dark' : 'light'}`);
      await edgeClean(edge, ok, tag, width);
      ok(await inPage("document.querySelector('#view').getBoundingClientRect().width <= 480"), `${tag}: die Seite bleibt schmal, auch mit Menü für den PC`);
      ok(await inPage("[...document.querySelectorAll('.companion-value b')].every((b) => b.getBoundingClientRect().height <= 48)"),
        `${tag}: die Werte werden nicht zu schmalen Säulen`);
    }
  }
  await screen(375, false);
}

/** Inside the popup: no link back, no start windows. @returns {Promise<void>} */
async function popup() {
  /** Did the app ask for the numbers on the tabs? Only the start extras do that. */
  const asked = "performance.getEntriesByType('resource').some((r) => r.name.includes('/api/printer/jobs'))";
  ok(await openPage("!!document.querySelector('.companion-row')") && await until(asked), 'im Tab: die App lädt die Zahlen an den Reitern');
  await inPage("(window.name = 'layerholm-companion', true)");
  ok(await openPage("!!document.querySelector('.companion-row')"), 'Popup: Seite da');
  await settled(edge);
  ok(await inPage("!document.querySelector('.companion a') && !document.querySelector('#modal').open"), 'Popup: kein Link zurück, kein Startfenster');
  ok(await inPage(`!(${asked})`), 'Popup: keine Start-Extras (Assistent, Neues, Zahlen an den Reitern)');
  await inPage("(window.name = '', true)");
}

/** "View only" sees and copies; the page writes nothing and shows no price. @returns {Promise<void>} */
async function viewer() {
  await call('POST', 'users', { name: 'seher', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'seher', password: PW }, 'v');
  await edgeCookie(edge, call.jar.v, S.H);
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `window.__writes = []; const __f = window.fetch;
    window.fetch = (u, o) => { if (o && o.method && o.method !== 'GET') window.__writes.push(o.method + ' ' + u); return __f(u, o); };` });
  ok(await openPage("!!document.querySelector('.companion-row')"), 'Nur ansehen: Seite da');
  await tapRow('Grün');
  ok(await until("document.querySelector('.companion-value')"), 'Nur ansehen: Werte lassen sich aufklappen');
  await settled(edge);
  ok(await inPage("[...document.querySelectorAll('.companion-row, .companion-value')].every((b) => !b.classList.contains('gate-off') && !b.disabled)"),
    'Nur ansehen: Knöpfe bleiben sichtbar');
  ok(!/€|19,99/.test(await inPage('document.body.innerText')), 'keine Preise');
  await inPage("(companionAt = 0, window.dispatchEvent(new Event('focus')), true)");
  await settled(edge);
  ok((await inPage('window.__writes.join()')) === '', `die Seite schreibt nichts (${await inPage('window.__writes.join()')})`);
  await edgeClean(edge, ok, 'Nur ansehen', 375);
  ok(await edgeOpen(edge, `${S.H}/#stock`, "!!document.querySelector('#companion-open')"), 'Nur ansehen: Lager mit Knopf');
  await settled(edge);
  ok(await inPage("!document.querySelector('#companion-open').classList.contains('gate-off')"), 'Nur ansehen: Knopf „Schmales Fenster öffnen“ bleibt');
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await printersAsBefore(S.data); // the helper's printer stands for the old record
  ({ start, edge } = await edgeBegin('edge-companion-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, call.jar.a, S.H);
  await screen(375, false);
  await switchedOff();
  await setFeatures(call, { companion: true });
  await emptyCases();
  const { pid } = await seed();
  await opening();
  await listsAndChoice(pid);
  await enough();
  await values();
  await refreshing();
  await screens();
  await popup();
  await viewer();
} catch (e) { ok(false, `Abbruch: ${e.stack}`); } finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await S.stop();
}
