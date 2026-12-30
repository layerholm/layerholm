// Page #products in the browser: every button has its effect, both widths in light and dark, no overflow, no errors.
// LAYERHOLM_SHOTS=<folder> writes a picture of every screen.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeStop, edgeCookie, edgeOpen, edgeShot, edgeClean, eachScreen, settled, ERROR_CATCHER } from './edge-cdp.mjs';
import { pageTools, open } from './product-edge-page.mjs';

if (!EDGE) { console.log('SKIPPED: Edge is missing'); process.exit(0); }
const SHOTS = process.env.LAYERHOLM_SHOTS || '';
const S = await startServer(), api = client(S.H);
const { start, edge } = await edgeBegin('edge-products-');
const { run, click, until, save } = pageTools(edge);
/** Fill a field of the window. @param {string} name @param {string} value */
const fill = (name, value) => run(`document.querySelector('#modal [name="${name}"]').value = ${JSON.stringify(value)}`);
/** The products as the server has them. */
const products = async () => (await api('GET', 'products')).body.products;
/** A print recorded and corrected in the app counts for the stock: every button of the field "Für den Vorrat". */
async function assignByClicking() {
  const variant = (await products())[0].variants[0];
  /** Pieces the prints count. */
  const counted = async () => (await products())[0].variants[0].printed;
  await openPrints();
  await run("window.confirm = (text) => { window.__asked = text; return true; }; pfPrintForm('manual', null)");
  ok(await until('document.querySelector("#pf-stock .proda-row select")'), 'Druck erfassen: Feld „Für den Vorrat“ ist da');
  const part = (await products())[0].parts[0].id;
  await run(`(() => { const s = document.querySelector('#pf-stock select'); s.value = '${variant.id}:${part}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok(await run('document.querySelector("#pf-stock [data-proda=qty]").value === "1"'), 'Auswahl setzt die Stückzahl');
  await click('#pf-stock [data-proda=add]');
  ok(await run('document.querySelectorAll("#pf-stock .proda-row").length === 2'), '„+ weitere Zeile“ wirkt');
  await click('#pf-stock .proda-row:last-child [data-proda=remove]');
  ok(await run('document.querySelectorAll("#pf-stock .proda-row").length === 1'), '„✕“ entfernt die Zeile');
  await run("document.querySelector('#pf-stock [data-proda=qty]').value = '3'; document.querySelector('#pf-name').value = 'Dosen'");
  await click('[data-res="good"]');
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `${tag}: Druck erfassen`, width);
    await edgeShot(edge, SHOTS, `record-${tag.replace(/ /g, '-')}`);
  });
  await click('#pf-save');
  ok(await waitUntil(async () => (await counted()) === 3, 15000), 'gespeicherter Druck zählt 3');
}

/** Change it in the window of the print and see the question before deleting. */
async function correctByClicking() {
  /** Pieces the prints count. */
  const counted = async () => (await products())[0].variants[0].printed;
  await edgeOpen(edge, `${S.H}/#prints`, 'document.querySelector("[data-pid]")');
  await click('[data-pid]');
  ok(await until(`${open} && document.querySelector("#pd-stock .proda-row")`), 'Druck-Fenster zeigt die Zuordnung');
  await edgeShot(edge, SHOTS, 'detail');
  await run("document.querySelector('#pd-stock [data-proda=qty]').value = '5'");
  await save();
  ok(await waitUntil(async () => (await counted()) === 5, 10000), 'geändert: zählt 5');
  await click('[data-pid]');
  await until(`${open} && document.querySelector("#pd-stock .proda-row")`);
  await run('window.confirm = (text) => { window.__asked = text; return false; }');
  await click('#modal [data-delete]');
  ok(await until('(window.__asked || "").includes("zählt 5 Teile im Bestand")'), 'Frage beim Löschen nennt den Bestand');
  await run('document.querySelector("#modal").close()');
}
/** "Aus dem Bestand nehmen" in a project: reserve, hand over and undo by clicking; the tile of the minimum stock. */
async function takeForProject() {
  /** The first variant with its numbers. */
  const variant = async () => (await products())[0].variants[0];
  await api('POST', 'projects', { name: 'Regalauftrag', price_agreed: 20 });
  await edgeOpen(edge, `${S.H}/#projects`, 'document.querySelector("[data-pj]")');
  await click('[data-pj]');
  ok(await until(`${open} && document.querySelector('#pj-stock [data-prodp="take"]')`), 'Projektfenster: Abschnitt „Aus dem Bestand“');
  await run('window.confirm = () => true');
  await run("document.querySelector('#pj-stock [data-prodp=qty]').value = '2'");
  await click('#pj-stock [data-prodp="take"]');
  ok(await until('document.querySelector(\'#pj-stock [data-prodp="hand"]\')'), '„Aus dem Bestand nehmen“ reserviert');
  ok((await variant()).reserved === 2 && await until('/geplant[^]*ohne bekannte Kosten/.test(document.querySelector("#pj-stock").innerText)'), 'zwei reserviert, Kosten genannt');
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `${tag}: Projektfenster`, width);
    await run("document.querySelector('#pj-stock').scrollIntoView({ block: 'center' })");
    await edgeShot(edge, SHOTS, `project-${tag.replace(/ /g, '-')}`);
  });
  await click('#pj-stock [data-prodp="hand"]');
  ok(await waitUntil(async () => (await variant()).sold > 0 && (await variant()).reserved === 0, 10000), '„Übergeben“ wirkt');
  await until('!document.querySelector(\'#pj-stock [data-prodp="hand"]\')');
  const sold = (await variant()).sold;
  await click('#pj-stock [data-prodp="drop"]');
  ok(await waitUntil(async () => (await variant()).sold === sold - 2, 10000), '„Löschen“ im Projekt nimmt die Buchung zurück');
  await run('document.querySelector("#modal").close()');
}

/** The tile of the minimum stock on the start page. */
async function seeTile() {
  await setFeatures(api, { overview: true });
  await edgeOpen(edge, `${S.H}/#glance`, 'document.querySelector("[data-tile=finished_low]")');
  ok(await run('!!document.querySelector("[data-tile=finished_low]")'), 'Kachel „Fertige Teile“ ist da');
  await edgeClean(edge, ok, 'Auf einen Blick', 1280);
}

/** "davon gut" for a partly good print with two rows, and the old and new stock before "Stück je Produkt" changes. */
async function askGoodAndRecount() {
  await openPrints();
  await run("pfPrintForm('manual', null)");
  await until('document.querySelector("#pf-stock .proda-row")');
  const hidden = 'document.querySelector("#pf-stock [data-proda=good]").hidden';
  await click('[data-res="partial"]');
  ok(await run(hidden), 'eine Zeile: kein Feld „davon gut“');
  await click('#pf-stock [data-proda=add]');
  ok(await run(`!${hidden}`), 'teilweise mit zwei Zeilen: „davon gut“ wird gefragt');
  await click('[data-res="good"]');
  ok(await run(hidden), 'gut: das Feld verschwindet wieder');
  await edgeOpen(edge, `${S.H}/#products`, 'document.querySelector("[data-prodedit]")');
  await click('[data-prodedit]');
  await until(`${open} && document.querySelector('#prod-parts [data-k="per_product"]')`);
  await run("window.confirm = (text) => { window.__asked = text; return false; }; document.querySelector('#prod-parts [data-k=per_product]').value = '2'");
  await click('#modal button[type=submit]');
  ok(await until('(window.__asked || "").includes("→")'), '„Stück je Produkt“ geändert: die App zeigt alt und neu, bevor sie speichert');
  ok((await products())[0].parts[0].per_product === 1, 'abgelehnt: nichts geändert');
}

/** The switch "Diese Datei immer mitzählen" is there once a print with a file belongs to the product. */
async function countFile() {
  const { id } = (await api('POST', 'products', { name: 'Wandhaken', variants: [{ name: '' }] })).body;
  /** Open the window of this product. Is the switch shown? */
  const shown = async () => {
    await edgeOpen(edge, `${S.H}/#products`, `document.querySelector('[data-prodedit="${id}"]')`);
    await click(`[data-prodedit="${id}"]`);
    await until(`${open} && document.querySelector("#prod-auto")`);
    return run('(() => { const on = !document.querySelector("#prod-auto").hidden; document.querySelector("#modal").close(); return on; })()');
  };
  ok(!await shown(), 'Produkt ohne Druck: kein „Diese Datei immer mitzählen“');
  const print = (await api('POST', 'prints', { name: 'Haken', date: '2026-12-01', items: [], file_name: 'hook.3mf' })).body.id;
  const variant = (await products()).find((p) => p.id === id).variants[0].id;
  await api('PUT', `products/print/${print}`, { rows: [{ variant_id: variant, product_part_id: 0, qty: 1 }] });
  ok(await shown(), 'Druck mit Datei zugeordnet: „Diese Datei immer mitzählen“ ist da');
}

/** The page of the prints, loaded and at rest: a list still on its way would draw over the form opened next. */
async function openPrints() {
  await edgeOpen(edge, `${S.H}/#prints`, 'document.readyState === "complete" && typeof pfPrintForm === "function"');
  await settled(edge, 500);
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { product_stock: true });
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);
  await edgeOpen(edge, `${S.H}/#products`, 'document.querySelector("#prod-add")');
  ok(await until('document.body.innerText.includes("Noch keine Produkte")'), 'leere Seite erklärt, was zu tun ist');

  // create a product with two colours by clicking
  await click('#prod-add');
  ok(await until(open), '„＋ Produkt“ öffnet das Fenster');
  await fill('name', 'Aufbewahrungsdose mit sehr langem Namen für das Regal');
  ok(await run('document.querySelector("#prod-auto").hidden'), 'neues Produkt ohne Datei: „Diese Datei immer mitzählen“ fehlt');
  await click('#prod-add-variant');
  await eachScreen(edge, async ({ tag }) => {
    const apart = await run(`[...document.querySelectorAll('#modal .section-title')].filter((t) => { const a = t.getBoundingClientRect(),
      b = t.parentElement.querySelector('[id^=prod-add]').getBoundingClientRect(); return b.top < a.top || Math.abs(a.left - b.left) > 40; }).length`);
    ok(apart === 0, `${tag}: Überschrift, Felder und Knopf stehen untereinander (${apart} getrennt)`);
    await edgeShot(edge, SHOTS, `new-${tag.replace(/ /g, '-')}`);
  });
  await run(`document.querySelectorAll('#prod-variants [data-k="name"]').forEach((e, i) => { e.value = ['Rot', 'Blau'][i]; })`);
  await run(`document.querySelectorAll('#prod-variants [data-k="min_stock"]')[0].value = '5'`);
  await save();
  ok((await products())[0]?.variants.length === 2, 'Speichern legt Produkt mit zwei Ausführungen an');
  ok(await until('document.body.innerText.includes("Nachdrucken")'), 'unter Minimum: Hinweis oben');

  // book by clicking
  await click('[data-prodbook]');
  ok(await until(open), '„Buchen“ öffnet das Fenster');
  await fill('qty', '12');
  await save();
  ok((await products())[0].variants[0].stored === 12, 'Buchung zählt');
  await click('[data-prodbook]');
  await until(open);
  await run(`document.querySelector('#modal [name="kind"]').value = 'reserved'`);
  await fill('qty', '2');
  await save();
  await click('[data-prodlog]');
  ok(await until(`${open} && document.querySelector("#modal [data-prodhand]")`), '„Verlauf“ zeigt die Reservierung');
  await click('#modal [data-prodhand]');
  ok(await until('!document.querySelector("#modal [data-prodhand]")'), '„Übergeben“ wirkt');
  ok((await products())[0].variants[0].sold === 2, 'übergeben zählt als abgegeben');
  await click('#modal [data-prodchange]');
  ok(await until(`${open} && document.querySelector('#modal [name="qty"]')`), '„Ändern“ öffnet die Buchung');
  await fill('qty', '3');
  await save();
  ok((await products())[0].variants[0].stored === 9, 'geänderte Menge zählt');
  await click('[data-prodlog]');
  await until(`${open} && document.querySelector("#modal [data-proddel]")`);
  await run('window.confirm = () => true');
  await run('window.__oldLog = document.querySelector("#modal form")');
  await click('#modal [data-proddel]');
  ok(await waitUntil(async () => (await products())[0].variants[0].stored !== 9, 10000), '„Löschen“ im Verlauf wirkt');
  ok(await until(`${open} && document.querySelector('#modal form') !== window.__oldLog`), 'danach steht der Verlauf neu da');
  await run('document.querySelector("#modal").close()');

  // change, delete a variant
  await click('[data-prodedit]');
  ok(await until(`${open} && document.querySelector('#modal [data-prodrm="variants"]')`), '„Bearbeiten“ öffnet das Fenster');
  await click('#prod-add-part');
  await run(`document.querySelector('#prod-parts [data-k="name"]').value = 'Deckel'`);
  await save();
  ok((await products())[0].parts.length === 1, 'Teil angelegt');

  await assignByClicking();
  await correctByClicking();
  await takeForProject();
  await seeTile();
  await askGoodAndRecount();
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeOpen(edge, `${S.H}/#products`, 'document.querySelector("[data-prodbook]")');
    await edgeClean(edge, ok, `${tag}: Seite`, width);
    ok(/Wert im Lager: noch unbekannt/.test(await edge.evalInPage('document.querySelector("#prod-value").innerText')), `${tag}: no known cost is not 0 euros`);
    await edgeShot(edge, SHOTS, `products-${tag.replace(/ /g, '-')}`);
    const shown = await run('getComputedStyle(document.querySelector(".prod-phone")).display !== "none"');
    ok(shown === (width < 720), `${tag}: ${width < 720 ? 'Karten' : 'Tabelle'}`);
    await click('[data-prodedit]');
    await until(open);
    await edgeClean(edge, ok, `${tag}: Bearbeiten-Fenster`, width);
    await edgeShot(edge, SHOTS, `products-edit-${tag.replace(/ /g, '-')}`);
    await run('document.querySelector("#modal").close()');
    await click('[data-prodlog]');
    await until(open);
    await edgeShot(edge, SHOTS, `products-log-${tag.replace(/ /g, '-')}`);
    await run('document.querySelector("#modal").close()');
  });
  await countFile();
} finally {
  await edgeStop(start);
  S.stop();
}
