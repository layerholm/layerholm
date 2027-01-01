// Shop orders in the window: from the project page to the preview, ticks, finished part, create, undo, foreign currency, own columns.
import './offline.mjs';
import { ok, setFeatures, client } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, userActions } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { SHOPIFY, ETSY_ITEMS, OTHER } from './shop-orders-files.mjs';

requireEdge();
const { S, call } = await ownerServer();
const admin = client(S.H);
admin.jar.a = call.jar.a;
await setFeatures(admin, { shop_orders: true, projects: true, customers: true, product_stock: true });
await call('POST', 'products', { name: 'Vase mit einem recht langen Produktnamen', variants: [{ name: 'Rot' }] });

/** Pick a file in the field of the page, as the file window would. @param {any} page @param {string} text @returns {Promise<void>} */
async function pick(page, text) {
  await page.inPage(`(() => { const t = new DataTransfer(); t.items.add(new File([${JSON.stringify(text)}], 'export.csv'));
    const f = document.querySelector('#shimp-file'); f.files = t.files; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
}
/** Light and dark, narrow and wide: clean, and a picture. @param {any} page @param {any} edge @param {string} name @returns {Promise<void>} */
async function screens(page, edge, name) {
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `${tag}: ${name}`, width);
    await page.shot(`shop-${name}-${tag.replaceAll(' ', '-')}`);
  });
}

/** From the project page to created projects and back. @param {any} page @returns {Promise<void>} */
async function importShopify(page, edge) {
  const { click } = userActions(() => page);
  await page.open('#projects', `document.querySelector('a[href="#shop-orders"]')`);
  await click('a[href="#shop-orders"]');
  await page.waitFor(`document.querySelector('#shimp-file')`);
  await pick(page, SHOPIFY);
  await page.waitFor(`document.querySelectorAll('[data-shimp-order]').length === 3`);
  /** Text of the button that creates. */
  const button = () => page.inPage(`document.querySelector('#shimp-run').textContent`);
  ok(await button() === '1 Projekt anlegen', `only the paid order is ticked: ${await button()}`);
  ok((await call('GET', 'projects')).length === 0, 'the preview creates nothing');
  ok(!(await page.inPage(`document.querySelector('#view').innerText`)).includes('Testweg'), 'no address on the page');
  await screens(page, edge, 'preview');
  await createAndUndo(page);
}

/** Tick, choose a part and the buyers, create, undo. @param {any} page @returns {Promise<void>} */
async function createAndUndo(page) {
  const { click, run } = userActions(() => page);
  /** Text of the button that creates. */
  const button = () => page.inPage(`document.querySelector('#shimp-run').textContent`);
  await run(`(() => { const s = document.querySelector('[data-shimp-item]'); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click('[data-shimp-pick="#1002"]');
  ok(await button() === '2 Projekte anlegen', 'a tick counts');
  await click('#shimp-none');
  ok(await page.inPage(`document.querySelector('#shimp-run').disabled`), 'nothing ticked: no button');
  await click('#shimp-all');
  await click('#shimp-buyers');
  await click('#shimp-run');
  await page.waitFor(`document.querySelector('#shimp-undo')`);
  const projects = await call('GET', 'projects');
  ok(projects.length === 1 && /Fertige Teile: Vase/.test(projects[0].notes) && projects[0].customer_id, `project with part and customer: ${projects[0]?.notes}`);
  await page.inPage('(window.confirm = () => true, true)');
  await click('#shimp-undo');
  await page.waitFor(`!document.querySelector('#shimp-undo')`);
  ok((await call('GET', 'projects')).length === 0 && (await call('GET', 'customers')).length === 0, 'undo by click');
}

/** Foreign currency and an unknown file. @param {any} page @param {any} edge @returns {Promise<void>} */
async function questions(page, edge) {
  const { click, type } = userActions(() => page);
  await page.open('#shop-orders', `document.querySelector('#shimp-file')`);
  await pick(page, ETSY_ITEMS);
  await page.waitFor(`document.querySelector('[data-shimp-eur]')`);
  await type('[data-shimp-eur]', '28,50');
  ok(/Preis 28,50 €/.test(await page.inPage(`document.querySelector('[data-shimp-plan]').textContent`)), 'the plan follows the typed euro amount');
  await screens(page, edge, 'dollar');
  await pick(page, OTHER);
  await page.waitFor(`document.querySelector('#shimp-cols')`);
  await screens(page, edge, 'columns');
  await page.inPage(`(() => { const set = (n, v) => { document.querySelector('[name="col_' + n + '"]').value = v; };
    set('no', '0'); set('item', '2'); set('total', '5'); })()`);
  await click('#shimp-cols button[type="submit"]');
  await page.waitFor(`document.querySelector('[data-shimp-decimal]')`);
  ok(await page.inPage(`document.querySelector('#shimp-run').disabled`), 'open questions: no import');
  await click('[data-shimp-decimal=","]');
  await page.waitFor(`document.querySelector('#shimp-currency')`);
  await page.inPage(`(() => { const s = document.querySelector('#shimp-currency'); s.value = 'EUR'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await page.waitFor(`document.querySelector('#shimp-run') && !document.querySelector('#shimp-run').disabled`);
  const shown = await page.inPage(`document.querySelector('[data-shimp-order]').innerText`);
  ok(/1\.234,00\s€/.test(shown), `read with the answers: ${shown.replaceAll('\n', ' / ')}`);
}

/** Shop name, a wish of the buyer, a project in the trash, the same number with another amount. @param {any} page @param {any} edge */
async function known(page, edge) {
  const wishes = SHOPIFY.replace('Refunded Amount', 'Refunded Amount,Notes').replace(',,0.00\n', ',,0.00,Bitte an Oma Erna\n');
  await page.open('#shop-orders', `document.querySelector('#shimp-file')`);
  await pick(page, wishes);
  await page.waitFor(`document.querySelector('#shimp-shop')`);
  /** What the page shows. */
  const view = () => page.inPage(`document.querySelector('#view').innerText`);
  ok(/Wunschtext des Käufers vorhanden/.test(await view()) && !/Erna/.test(await view()), 'the wish is named, not shown');
  await page.inPage(`(() => { const s = document.querySelector('#shimp-shop'); s.value = 'Corner A'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await page.waitFor(`document.querySelector('#view').innerText.includes('Shopify (Corner A) #1001')`);
  await userActions(() => page).click('#shimp-run');
  await page.waitFor(`document.querySelector('#shimp-undo')`);
  await pick(page, SHOPIFY.replace(/29\.90/g, '31.90'));
  await page.waitFor(`document.querySelector('#view').innerText.includes('Gleiche Nummer, andere Bestellung?')`);
  await screens(page, edge, 'same-number');
  const [made] = await call('GET', 'projects');
  await call('DELETE', `projects/${made.id}`);
  await pick(page, SHOPIFY);
  await page.waitFor(`document.querySelector('#view').innerText.includes('Liegt im Papierkorb')`);
  ok(!(await page.inPage(`document.querySelector('[data-shimp-pick="#1001"]').checked`)), 'in the trash: not ticked');
  await screens(page, edge, 'trash');
}

/** The switch is only offered to sellers; off means no button. @param {any} page @returns {Promise<void>} */
async function offered(page) {
  await setFeatures(admin, { shop_orders: false });
  await page.open('#projects', `document.querySelector('#pj-add')`);
  ok(await page.inPage(`!document.querySelector('a[href="#shop-orders"]')`), 'switched off: no button');
  ok(await page.inPage(`featSettingsHtml().includes('data-feat="shop_orders"')`), 'selling: the switch is offered');
  ok(await page.inPage(`(state.settings.usage_type = 'personal', !featSettingsHtml().includes('data-feat="shop_orders"'))`), 'not selling: the switch is not offered');
}

await edgeSession('edge-shop-', S, call, async (page, edge) => {
  await importShopify(page, edge);
  await questions(page, edge);
  await known(page, edge);
  await offered(page);
});
