// Job slip in the browser (page #slip): every button and box has its effect, handing over asks first, both widths in light and dark,
// no overflow, no errors, the print page too. LAYERHOLM_SHOTS=<folder> writes a picture of every screen.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeStop, edgeCookie, edgeOpen, edgeShot, edgeClean, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

if (!EDGE) { console.log('SKIPPED: Edge is missing'); process.exit(0); }
const SHOTS = process.env.LAYERHOLM_SHOTS || '';
const S = await startServer(), api = client(S.H);
const { start, edge } = await edgeBegin('edge-slip-');
/** Evaluate in the page. @param {string} code */
const run = (code) => edge.evalInPage(code);
/** Click an element of the page. @param {string} selector */
const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
/** Wait until an expression is true in the page. @param {string} code */
const until = (code) => waitUntil(() => run(`!!(function () { try { return ${code}; } catch (e) { return false; } })()`), 15000, 100);
/** The window on screen. */
const open = 'document.querySelector("#modal").open';
/** Submit the window and wait until it is closed. */
const save = async () => { await click('#modal button[type=submit]'); await until(`!${open}`); };
/** The slip as the server has it. @param {number} id */
const slip = async (id) => (await api('GET', `slips/${id}`)).body;
/** The project as the server has it. @param {number} id */
const stored = async (id) => (await api('GET', `projects/${id}`)).body;
/** Wait for a state on the server. @param {() => Promise<boolean>} is */
const server = (is) => waitUntil(is, 10000);
/** Box of the step with this name, as a selector for the page. @param {string} name */
const boxOf = (name) => `[...document.querySelectorAll('.slip-step')].find((li) => li.textContent.includes(${JSON.stringify(name)})).querySelector('input')`;
/** Tick or untick by name. @param {string} name */
const tick = (name) => run(`${boxOf(name)}.click()`);

/** Does the name field of the add window offer finishing work? */
const suggests = '[...document.querySelector("#modal [name=name]").list.options].some((o) => o.value === "Schleifen")';

/** The window of the default list on every screen. */
const seeDefaults = () => eachScreen(edge, async ({ tag, width }) => {
  await edgeClean(edge, ok, `${tag}: Vorgabe`, width);
  await edgeShot(edge, SHOTS, `defaults-${tag.replace(/ /g, '-')}`);
});

/** Settings: rename, sort, leave out and add a step of the default list. */
async function editDefaults() {
  await edgeOpen(edge, `${S.H}/#settings?g=slips`, 'document.querySelector("[data-slipdefaults]")');
  await click('[data-slipdefaults]');
  ok(await until(`${open} && document.querySelectorAll('.slipdef-row').length === 5`), 'Einstellungen: fünf Schritte zum Bearbeiten');
  await click('.slipdef-row:nth-child(2) [data-slipout]');
  await click('.slipdef-row:nth-child(2) [data-slipup]');
  await run("document.querySelector('.slipdef-row:nth-child(1) input').value = 'Kontrolliert'");
  await click('[data-slipnew="own"]');
  await run("document.querySelector('.slipdef-row:last-child input').value = 'Etikett kleben'");
  await click('.slipdef-row:nth-child(1) [data-slipdown]');
  await seeDefaults();
  await save();
  const names = (await api('GET', 'slips/defaults')).body.steps.map((s) => s.name).join('|');
  ok(names === 'Gedruckt|Kontrolliert|Verpackt|Versendet oder abgeholt|Etikett kleben', `Vorgabe: umbenannt, sortiert, weggelassen, ergänzt (${names})`);
  await click('[data-slipdefaults]');
  await until(open);
  await click('.slipdef-row:last-child [data-slipout]');
  await click('.slipdef-row:nth-child(1) [data-slipout]');
  ok(await run('!!document.querySelector(\'[data-slipnew="printed"]\')'), 'weggelassener „Gedruckt“-Schritt lässt sich zurückholen');
  await click('[data-slipnew="printed"]');
  await click('.slipdef-row:last-child [data-slipup]');
  await click('.slipdef-row:nth-child(3) [data-slipup]');
  await click('.slipdef-row:nth-child(2) [data-slipup]');
  await save();
}

/** From the project window to the slip, tick, add and remove steps. @param {number} id */
async function workOnSlip(id) {
  await edgeOpen(edge, `${S.H}/#projects`, 'document.querySelector("[data-pj]")');
  await click(`[data-pj="${id}"]`);
  ok(await until(`${open} && document.querySelector('[data-slipopen="${id}"]')`), 'Projektfenster: Knopf „Auftragszettel“');
  await click(`[data-slipopen="${id}"]`);
  ok(await until(`location.hash === '#slip?id=${id}' && !${open} && document.querySelector('.slip-step')`), 'Knopf öffnet den Zettel, das Fenster ist zu');
  ok(await run('document.body.innerText.includes("Gartenschild") && document.body.innerText.includes("1 von 2 gedruckt")'), 'Teile mit „x von y gedruckt“');
  await tick('Kontrolliert');
  ok(await server(async () => (await slip(id)).steps.find((s) => s.name === 'Kontrolliert').done), 'Haken wird gespeichert');
  const redrawn = `(() => { const b = ${boxOf('Kontrolliert')}; return b.checked && !b.disabled && b.closest('li').textContent.includes('chef'); })()`;
  ok(await until(redrawn), 'mit Datum und Name');
  await tick('Kontrolliert');
  ok(await server(async () => !(await slip(id)).steps.find((s) => s.name === 'Kontrolliert').done), 'Haken zurück');
  await tick('Verpackt');
  await server(async () => (await slip(id)).done === 1);
  await click('#slip-add');
  ok(await until(open) && await run(suggests), '„＋ Schritt“ öffnet das Fenster mit Vorschlägen');
  await run("document.querySelector('#modal [name=name]').value = 'Karte beilegen'");
  await save();
  ok(await until('document.body.innerText.includes("Karte beilegen")'), 'eigener Schritt steht auf dem Zettel');
  await run('window.confirm = (text) => { window.__asked = text; return true; }');
  await run(`[...document.querySelectorAll('.slip-step')].find((li) => li.textContent.includes('Karte beilegen')).querySelector('[data-slipdrop]').click()`);
  ok(await server(async () => (await slip(id)).steps.every((s) => s.name !== 'Karte beilegen')), '„✕“ entfernt den Schritt');
  ok(await run('(window.__asked || "").includes("entfernen")'), 'und fragt vorher');
}

/** Shipping form: saved, only the changed field. @param {number} id */
async function ship(id) {
  await until('document.querySelector("#slip-shipping")');
  await run(`(() => { const f = document.querySelector('#slip-shipping'); f.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    f.carrier.value = 'DPD'; f.tracking_no.value = 'PARCEL-7'; f.shipped_on.value = '2026-12-28'; f.querySelector('button').click(); })()`);
  ok(await server(async () => (await slip(id)).shipping.tracking_no === 'PARCEL-7'), '„Versand speichern“ speichert');
  await edgeOpen(edge, `${S.H}/#slip?id=${id}`, 'document.querySelector("#slip-shipping")');
  await api('PUT', `slips/${id}`, { tracking_no: 'OTHER-DEVICE' });
  await run(`(() => { window.__asked = ''; window.confirm = (text) => { window.__asked = text; return false; };
    const f = document.querySelector('#slip-shipping'); f.tracking_no.value = 'OLD-PAGE'; f.querySelector('button').click(); })()`);
  ok(await until('(window.__asked || "").length > 0'), 'anderes Gerät hat die Nummer geändert: die Seite fragt');
  ok((await slip(id)).shipping.tracking_no === 'OTHER-DEVICE', 'bei „Nein“ bleibt der Stand vom anderen Gerät');
  await api('PUT', `slips/${id}`, { tracking_no: 'PARCEL-7' });
}

/** Hand over and take it back, both with a question. @param {number} id */
async function handOver(id) {
  await edgeOpen(edge, `${S.H}/#slip?id=${id}`, 'document.querySelector(".slip-step")');
  await tick('Versendet oder abgeholt');
  ok(await until(`${open} && document.querySelector('#modal [name=way]')`), 'Übergabe fragt: abgeholt oder verschickt');
  ok(await run('document.querySelector("#modal").innerText.includes("abgeschlossen")'), 'und nennt die Folgen');
  await click('#modal [data-close]');
  ok((await stored(id)).stage !== 'delivered' && !await run(`${boxOf('Versendet oder abgeholt')}.checked`), 'Abbrechen ändert nichts');
  await tick('Versendet oder abgeholt');
  await until(open);
  await api('PUT', `projects/${id}`, { stage: 'delivered', handover: 'collected', closed: true }); // another device
  await run("document.querySelector('#modal [value=shipped]').checked = true");
  await save();
  ok((await stored(id)).handover === 'collected', 'Übergabe inzwischen anderswo: die alte Seite überschreibt sie nicht');
  await api('PUT', `projects/${id}`, { stage: 'finished', handover: null });
  await edgeOpen(edge, `${S.H}/#slip?id=${id}`, 'document.querySelector(".slip-step")');
  await tick('Versendet oder abgeholt');
  await until(open);
  await run("document.querySelector('#modal [value=shipped]').checked = true");
  await save();
  ok(await server(async () => { const p = await stored(id); return p.stage === 'delivered' && p.handover === 'shipped' && !!p.closed; }), 'verschickt: Projekt abgeschlossen');
  ok(await until('document.querySelector(".slip-title .pill") !== null'), 'Zettel zeigt „übergeben“');
  await takeBack(id);
}

/** Take the handover back: refused it stays, agreed the project is open again. @param {number} id */
async function takeBack(id) {
  await run('window.confirm = () => false');
  await tick('Versendet oder abgeholt');
  await until(`${boxOf('Versendet oder abgeholt')}.checked`);
  ok((await stored(id)).stage === 'delivered', 'Zurücknehmen abgelehnt: bleibt übergeben');
  await run('window.confirm = () => true');
  await tick('Versendet oder abgeholt');
  ok(await server(async () => { const p = await stored(id); return p.stage === 'finished' && !p.handover && !p.closed; }), 'zurückgenommen: offen und „Fertig“');
}

/** Project list and board show the count, filter and collective print work. @param {number} id */
async function overview(id) {
  await edgeOpen(edge, `${S.H}/#projects`, 'document.querySelector("[data-pj]")');
  ok(await run('document.body.innerText.includes("von 4 Schritten")'), 'Projektliste: x von y Schritten');
  await run("const s = document.querySelector('#pj-closed'); s.value = 'ship'; s.dispatchEvent(new Event('change'))");
  ok(await until(`document.querySelectorAll('[data-pj]').length === 1 && document.querySelector('[data-pj="${id}"]')`), 'Filter „noch zu versenden“');
  await run("const s2 = document.querySelector('#pj-closed'); s2.value = ''; s2.dispatchEvent(new Event('change'))");
  await run('window.open = (url) => { window.__opened = url; }');
  await click('[data-slipmany]');
  ok(await until(`${open} && document.querySelectorAll('#modal input[type=checkbox]').length === 2`), 'Sammeldruck: offene Projekte zur Auswahl');
  await run("document.querySelectorAll('#modal input[type=checkbox]').forEach((c) => { c.checked = false; })");
  await click('#modal button[type=submit]');
  ok(await until(open), 'ohne Haken bleibt das Fenster');
  await run("document.querySelectorAll('#modal input[type=checkbox]').forEach((c) => { c.checked = true; })");
  await save();
  ok(await run('/print\\.html\\?ids=\\d+,\\d+$/.test(window.__opened || "")'), '„Drucken“ öffnet die Druckseite mit beiden');
  await edgeOpen(edge, `${S.H}/#board`, 'document.querySelector(".board-card")');
  ok(await until('[...document.querySelectorAll(".board-card")].some((c) => c.textContent.includes("von 4 Schritten"))'), 'Tafel: Schritte an der Karte');
}

/** Screens of slip, list and print page. @param {number} id */
async function screens(id) {
  await eachScreen(edge, async ({ tag, width }) => {
    const name = tag.replace(/ /g, '-');
    await edgeOpen(edge, `${S.H}/#slip?id=${id}`, 'document.querySelector(".slip-step")');
    await edgeClean(edge, ok, `${tag}: Zettel`, width);
    await edgeShot(edge, SHOTS, `slip-${name}`);
    await run("window.scrollTo(0, document.body.scrollHeight)");
    await edgeShot(edge, SHOTS, `slip-unten-${name}`);
    await run("document.querySelector('#slip-print').click()");
    await edgeOpen(edge, `${S.H}/#projects`, 'document.querySelector("[data-pj]")');
    await edgeClean(edge, ok, `${tag}: Projektliste`, width);
    await edgeShot(edge, SHOTS, `list-${name}`);
    await edgeOpen(edge, `${S.H}/api/slips/print.html?ids=${id}`, 'document.querySelector("thead")');
    await edgeClean(edge, ok, `${tag}: Druckseite`, width);
    await edgeShot(edge, SHOTS, `print-${name}`);
  });
}

/** „Nur ansehen“: opens the slip and prints several, but ticks nothing. @param {number} id */
async function viewerPrints(id) {
  const password = crypto.randomBytes(9).toString('hex');
  await api('POST', 'users', { name: 'viewer', password, role: 'view' });
  await api('POST', 'auth/login', { name: 'viewer', password }, 'v');
  await edgeCookie(edge, api.jar.v.split('; ')[0], S.H);
  await edgeOpen(edge, `${S.H}/#slip?id=${id}`, 'document.querySelector(".slip-step")');
  /** Is a control on screen and usable? @param {string} selector */
  const usable = (selector) => run(`(() => { const el = document.querySelector('${selector}'); return !!el && !!el.offsetParent && !el.disabled; })()`);
  ok(await usable('#slip-print') && await usable('#slip-project') && !await usable('[data-slipstep]'), 'Nur ansehen: drucken ja, abhaken nein');
  await edgeOpen(edge, `${S.H}/#projects`, 'document.querySelector("[data-slipmany]")');
  await click('[data-slipmany]');
  await until('document.querySelector("#slip-print-go")');
  ok(await usable('#slip-print-go') && await usable('#modal [data-slippick]'), 'Nur ansehen: Auswahl und „Drucken“ gehen');
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { job_slip: true, parts_list: true, delivery_date: true, board: true, board_selection: false });
  const long = 'Gartenschild für den sehr langen Familiennamen mit Hausnummer';
  const id = (await api('POST', 'projects', { name: long, due_date: '2026-12-31', notes: 'Bitte matt\nSchrauben beilegen' })).body.id;
  const plan = await api('POST', 'projects', { name: 'Zweiter Auftrag' });
  ok(plan.status === 201 || plan.status === 200, 'zweites Projekt');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(`${S.data}/layerholm.db`);
  db.prepare("INSERT INTO planned_prints (project_id, name, qty, filaments, created_at) VALUES (?, 'Sign', 2, ?, '2026-12-01')")
    .run(id, JSON.stringify([{ type: 'PETG', color: '#1a7f37', used_g: 30 }]));
  db.close();
  await api('POST', 'prints', { name: 'Sign', project_id: id, date: '2026-12-02', success: true, duration_s: 3600, items: [] });
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);
  await editDefaults();
  await workOnSlip(id);
  await ship(id);
  await handOver(id);
  await overview(id);
  await screens(id);
  await viewerPrints(id);
} finally {
  await edgeStop(start);
  S.stop();
}
