// Images of the manual for the functions of 31.12. (step-*.jpg): quick search, compartments, way of a spool, desiccant, market sales,
// leaving out a failed part, texts per piece, prices with or without VAT, offer by link and the sign-in of assistants. Run by
// tools/guide-images.mjs after all other images: the data and switches added here change no earlier image. Only invented sample data.
// `node tools/guide-images.mjs step-` makes only the step images.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { switchOn } from './guide-images-features.mjs';
import { step } from './guide-images-steps.mjs';
import { pickPng } from '../tests/skip-world.mjs';
import { zipBuild } from '../tests/zip-build.mjs';

const MS_PER_DAY = 86400000;
const DATE_CHARS = 10;
/** Date some days back, as the app stores it. @param {number} back days @returns {string} */
const day = (back) => new Date(Date.now() - back * MS_PER_DAY).toISOString().slice(0, DATE_CHARS);

/** Switches the images of this group need. */
const FEATURES = ['quick_search', 'bins', 'spool_moves', 'desiccant', 'market_sales', 'skip_objects', 'piece_texts', 'purchase_vat',
  'guest_link', 'offer_accept', 'api_keys', 'mcp', 'mcp_oauth', 'calibration'];
/** The shelf with compartments and the dry box */
const SHELF = { name: 'Regal Werkstatt (Beispiel)', bins: 8, bin_columns: 4 };
const DRY_BOX = { name: 'Trockenbox (Beispiel)', is_dry: 1, desiccant: 'Silicagel orange', desiccant_g: 500, desiccant_days: 30 };
const DRY_BOX_CHANGED_DAYS = 24;
/** Spools of the shelf: [compartment, material, color name, color, rest in g] */
const LEFT_SPOOLS = [[1, 'PLA Basic', 'Schwarz', '#101010', 620], [2, 'PLA Basic', 'Weiß', '#f4f4f4', 880], [3, 'PETG HF', 'Blau', '#1f4fa3', 540]];
const RIGHT_SPOOLS = [[5, 'PLA Matte', 'Ash Grey', '#9b9ea0', 350], [6, 'PLA Basic', 'Rot', '#c8102e', 230], [8, 'PETG HF', 'Orange', '#fa6831', 910]];
/** What the spools of the shelf have in common */
const SHELF_SPOOL = { manufacturer: 'Bambu Lab', price: 21.99, weight_g: 1000, status: 'opened', location: SHELF.name, notes: 'Beispiel' };
const SHELF_BOUGHT_DAYS = 50;
/** Values found in the slicer, per nozzle, for the sort of the spool with the history */
const CALIBRATED = [{ nozzle: '0,4', k: '0,022', flow: '0,98', temp: 215, bed: 60, speed: 18, note: 'Textured PEI, 0,2 mm Schicht' },
  { nozzle: '0,6', k: '0,014', flow: '0,97', temp: 220, bed: 60, speed: 24, note: '' }];
/** The spool with the history */
const WAY_SPOOL = { manufacturer: 'Polymaker', material: 'PolyTerra PLA', color: 'Forest Green', color_hex: '#2f5d3a', price: 19.99, weight_g: 1000, status: 'opened' };
/** The spool with the history: where it went, newest last: [days ago, place, compartment] */
const WAY = [[34, 'shelf', 4], [21, 'box', 0], [12, 'shelf', 7], [3, 'box', 0], [1, 'shelf', 4]];
/** Pause between two moves: the app takes changes of one second for one step */
const MOVE_GAP_MS = 1100;
const MARKET = 'Adventsmarkt Musterstadt';
/** Pieces packed per variant and their price */
const PACKED = [[12, 3.5], [3, 3.5], [2, 14]];
/** What came back: rest, given away, broken per packed line */
const COUNTED = [['4', '1', '0'], ['0', '0', '1'], ['1', '0', '0']];
const CASH = '34,50', CARD = '10,50';
const PIECE_NAMES = ['Anna', 'Ben', 'Carla', 'David', 'Emma', 'Finn'];
const PIECES_DONE = 2;
/** Sample names of the queue entry with texts and of the running print */
const PIECE_FILE = 'Namensschild', PLATE_PRINT = 'Namensschilder';
const OFFER_CUSTOMER = { name: 'Toni Muster', street: 'Ofengasse 3', zip: '12345', city: 'Musterstadt' };
const OFFER_PROJECT = 'Halter für das Gewürzregal';
const OFFER_PRICE = 48;
/** The sample address an installation would have instead of the one of the throw-away app */
const SAMPLE_ADDRESS = 'https://layerholm.example';
const ASSISTANT = 'Beispiel-Assistent';
const VERIFIER_BYTES = 32;
const ASSISTANT_BACK = 'https://assistant.example/callback';
/** What a proxy on this machine reports: the sign-in of assistants needs HTTPS */
const HTTPS = { 'x-forwarded-proto': 'https' };

/** The plate of the print with the failed part: pick picture in pixels, parts in two rows of three */
const PICTURE = { size: [240, 150], square: [62, 26] };
const PLATE_LEFT = 13, PLATE_TOP = 34, GAP_X = 76, GAP_Y = 56, PLATE_COLUMNS = 3;
const PART_NAMES = PIECE_NAMES.map((n) => `Schild ${n}`);
const PARTS = PART_NAMES.map((name, i) => ({ id: i + 1, name, at: [PLATE_LEFT + (i % PLATE_COLUMNS) * GAP_X, PLATE_TOP + Math.floor(i / PLATE_COLUMNS) * GAP_Y] }));
const CAN_SKIP = '2000000000000';
/** What the printer reports of the running print */
const LAYERS_NOW = { mc_percent: 34, mc_remaining_time: 52, layer_num: 31, total_layer_num: 90 };
const HEAT_NOW = { nozzle_temper: 215, nozzle_target_temper: 215, bed_temper: 60, bed_target_temper: 60 };

/** A sliced 3MF with labelled parts. @returns {Buffer} */
function partsFile() {
  const objects = PART_NAMES.map((name, i) => `<object identify_id="${i + 1}" name="${name}" skipped="false"/>`).join('');
  const config = `<config><plate><metadata key="index" value="1"/><metadata key="label_object_enabled" value="true"/>${objects}`
    + '<filament id="1" type="PLA" color="#101010" used_g="48"/></plate></config>';
  return zipBuild([['Metadata/slice_info.config', config], ['Metadata/plate_1.gcode', 'G28\n'], ['Metadata/pick_1.png', pickPng(PARTS, PICTURE)]]);
}

/**
 * The third printer prints a plate of name plates, with the print file the app would have fetched.
 * @param {Record<string, any>} h helpers: dataDir, reports, series, pause
 * @returns {Promise<void>}
 */
async function seedSkip({ dataDir, reports, series, pause }) {
  const idle = reports[series];
  reports[series] = () => ({ print: { ...idle().print, ...LAYERS_NOW, ...HEAT_NOW, gcode_state: 'RUNNING', subtask_name: PLATE_PRINT,
    gcode_file: '/data/Metadata/plate_1.gcode', task_id: '42', fun: CAN_SKIP, s_obj: [] } });
  await pause(); // the app notes the running print
  fs.writeFileSync(path.join(dataDir, 'printfiles', 'Drucke', `${PLATE_PRINT}.gcode.3mf`), partsFile());
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  db.prepare('UPDATE printer_jobs SET file_name = ?, file_error = NULL WHERE name = ?').run(`${PLATE_PRINT}.gcode.3mf`, PLATE_PRINT);
  db.close();
}
/** One spool of the shelf. @param {(...a: any[]) => Promise<any>} api @param {any[]} row of the two lists @returns {Promise<any>} */
async function shelfSpool(api, [bin, material, color, hex, rest]) {
  const spool = await api('POST', 'spools', { ...SHELF_SPOOL, material, color, color_hex: hex, bin, purchase_date: day(SHELF_BOUGHT_DAYS) });
  await api('PUT', `spools/${spool.id}`, { remaining_g: rest });
}
/**
 * The shelf with compartments, the dry box, and one spool that went back and forth.
 * @param {Record<string, any>} h helpers: api, dataDir, wait
 * @returns {Promise<{ box: number, shelf: number, spool: number }>}
 */
async function seedStore({ api, dataDir, wait }) {
  const shelf = await api('POST', 'locations', SHELF);
  const box = await api('POST', 'locations', { ...DRY_BOX, desiccant_at: day(DRY_BOX_CHANGED_DAYS) });
  for (const row of [...LEFT_SPOOLS, ...RIGHT_SPOOLS]) await shelfSpool(api, row);
  const spool = await api('POST', 'spools', { ...WAY_SPOOL, notes: 'Beispiel' });
  for (const [, place, bin] of WAY) {
    await wait(MOVE_GAP_MS);
    await api('PUT', `spools/${spool.id}`, place === 'box' ? { location: DRY_BOX.name } : { location: SHELF.name, bin });
  }
  await backdateWay(dataDir, spool.id);
  return { box: box.id, shelf: shelf.id, spool: spool.id };
}
/** Spread the moves of the spool over the last weeks. @param {string} dataDir @param {number} id spool @returns {Promise<void>} */
async function backdateWay(dataDir, id) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  const rows = db.prepare('SELECT id FROM spool_moves WHERE spool_id = ? ORDER BY id').all(id);
  rows.forEach((row, i) => db.prepare('UPDATE spool_moves SET at = ? WHERE id = ?').run(`${day(WAY[i]?.[0] ?? 0)} 17:2${i}:00`, row.id));
  db.close();
}
/** A packed market box from the finished parts. @param {(...a: any[]) => Promise<any>} api @returns {Promise<void>} */
async function seedMarket(api) {
  const variants = ((await api('GET', 'products')).products || []).flatMap((p) => p.variants);
  const items = variants.slice(0, PACKED.length).map((v, i) => ({ variant_id: v.id, qty: PACKED[i][0], price: PACKED[i][1] }));
  await api('POST', 'products/markets', { name: MARKET, date: day(1), items });
}
/** A queue entry with a text per piece, the first ones done. @param {(...a: any[]) => Promise<any>} api @returns {Promise<number>} entry */
async function seedPieces({ api, upload }) {
  const added = await upload(`planned/upload?name=${PIECE_FILE}.gcode.3mf&qty=${PIECE_NAMES.length}`, partsFile());
  const entry = { id: added?.ids?.[0] };
  await api('PUT', `planned/${entry.id}`, { priority: 2 });
  await api('PUT', `planned/${entry.id}/pieces`, { texts: PIECE_NAMES, before: [] });
  for (let index = 0; index < PIECES_DONE; index++) await api('PUT', `planned/${entry.id}/pieces`, { index, text: PIECE_NAMES[index], done: true });
  return entry.id;
}
/** A project with a released offer. @param {(...a: any[]) => Promise<any>} api @returns {Promise<{ project: number, token: string }>} */
async function seedOffer(api) {
  const customer = await api('POST', 'customers', OFFER_CUSTOMER);
  const project = await api('POST', 'projects', { name: OFFER_PROJECT, customer_id: customer.id });
  await api('PUT', `projects/${project.id}`, { name: OFFER_PROJECT, customer_id: customer.id, price_agreed: OFFER_PRICE, stage: 'quote' });
  const view = await api('POST', `sales/offer/${project.id}`, {});
  return { project: project.id, token: view.token };
}
/**
 * The sign-in of an assistant as it starts it: register, then ask. Returns what the exchange of the code needs, too.
 * @param {string} origin address of the app
 * @returns {Promise<{ request: string, client: string, verifier: string }>}
 */
async function assistantAsks(origin) {
  const headers = { ...HTTPS, 'content-type': 'application/json' };
  const made = await (await fetch(`${origin}/oauth/register`, { method: 'POST', headers,
    body: JSON.stringify({ client_name: ASSISTANT, redirect_uris: [ASSISTANT_BACK] }) })).json();
  const verifier = crypto.randomBytes(VERIFIER_BYTES).toString('base64url');
  const query = new URLSearchParams({ response_type: 'code', client_id: made.client_id, redirect_uri: ASSISTANT_BACK,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    resource: `${origin.replace('http:', 'https:')}/mcp`, state: 's' });
  const start = await fetch(`${origin}/oauth/authorize?${query}`, { headers: HTTPS, redirect: 'manual' });
  const request = new URLSearchParams(String(start.headers.get('location')).split('?')[1]).get('request') || '';
  return { request, client: made.client_id, verifier };
}
/** One connected assistant for the list: ask, allow as the admin, exchange the code. @param {Record<string, any>} h @returns {Promise<void>} */
async function connectAssistant({ origin, cookie, problem }) {
  const asked = await assistantAsks(origin);
  const headers = { ...HTTPS, cookie, origin, 'content-type': 'application/json' };
  const page = await (await fetch(`${origin}/api/oauth/consent?request=${asked.request}`, { headers })).json();
  const decided = await (await fetch(`${origin}/api/oauth/consent`, { method: 'POST', headers,
    body: JSON.stringify({ request: asked.request, csrf: page.csrf, allow: true, write: true }) })).json();
  const code = new URL(decided.redirect || ASSISTANT_BACK).searchParams.get('code') || '';
  const fields = new URLSearchParams({ grant_type: 'authorization_code', code, client_id: asked.client, redirect_uri: ASSISTANT_BACK,
    code_verifier: asked.verifier, resource: `${origin.replace('http:', 'https:')}/mcp` });
  const answer = await fetch(`${origin}/oauth/token`, { method: 'POST', headers: HTTPS, body: fields });
  if (!answer.ok) problem(`assistant sign-in: ${answer.status}`);
}

/**
 * Switches and data of this group.
 * @param {Record<string, any>} h helpers of guide-images.mjs: api, upload, dataDir, reports, series, pause, origin, cookie, problem
 * @returns {Promise<Record<string, any>>} IDs for the images
 */
export async function seedNewerData(h) {
  await switchOn(h.api, FEATURES);
  const store = await seedStore(h);
  for (const values of CALIBRATED) await h.api('PUT', 'calib', { kind: 'variety', spool_id: store.spool, ...values });
  await seedMarket(h.api);
  const pieces = await seedPieces(h);
  const offer = await seedOffer(h.api);
  await connectAssistant(h);
  await seedSkip(h);
  const consent = await assistantAsks(h.origin);
  return { ...store, pieces, offer, request: consent.request };
}

/** Pauses in ms: after a click that only redraws, one that loads. */
const REDRAW = 600;
const LOAD = 2000;
/** The plate picture loads after the window */
const PLATE_WAIT = 4000;
/** Phone height of the customer page in CSS pixels */
const CUSTOMER_HEIGHT = 785;
/** Script: report what is not there. @param {string} find expression @param {string} what */
const need = (find, what) => `if (!(${find})) (window.__missing ||= []).push(${JSON.stringify(what)});`;
/** Script: instead of the address of the throw-away app, the one of an installation. */
const SAMPLE_ADDRESS_JS = `{ const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = walk.nextNode())) n.nodeValue = n.nodeValue.replace(/https?:\\/\\/127\\.0\\.0\\.1:\\d+/, '${SAMPLE_ADDRESS}'); }`;
/** Script: type into the field and tell the page. @param {string} selector @param {string} value */
const type = (selector, value) => `{ const i = document.querySelector(${JSON.stringify(selector)}); if (i) { i.value = ${JSON.stringify(value)};
  i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }
  else (window.__missing ||= []).push(${JSON.stringify(selector)}); }`;

/** Small parts, one per line: name | category | stock | minimum | price each */
const SMALL_PARTS = `Schraube M3×8 Zylinderkopf|Schrauben|240|50|0.03
Schraube M3×16 Senkkopf|Schrauben|86|50|0.04
Einschmelzmutter M4|Muttern|65|30|0.08
Kugellager 608ZZ|Lager|6|8|0.65
Gummifüße 10 mm, selbstklebend|Füße|32|16|0.06`;
/** Hotends on the shelf, one per line: name | size | price */
const SPARE_HOTENDS = `Hotend 0,2 mm|0.2|29.99
Hotend 0,4 mm Standard|0.4|29.99
Hotend 0,4 mm gehärtet High Flow|0.4|32.99`;

/** A stock as a workshop has it: screws, nuts and bearings, and spare hotends on the shelf. @param {(method: string, path: string, body?: any) => Promise<any>} api */
export async function seedSmallStock(api) {
  for (const [name, category, stock, min, price] of SMALL_PARTS.split('\n').map((line) => line.split('|'))) {
    await api('POST', 'parts', { name, category, stock: Number(stock), min: Number(min), price: Number(price), unit: 'Stk' });
  }
  for (const [name, size, price] of SPARE_HOTENDS.split('\n').map((line) => line.split('|'))) {
    await api('POST', 'hotends', { name, size: Number(size), price: Number(price), manufacturer: 'Bambu Lab', status: 'stock' });
  }
}

/** Quick search, shelf, way of a spool, desiccant. @param {Record<string, any>} h @returns {any[]} */
function storeShots({ pause, whatCosts }) {
  return [
    step('cost-breakdown', '/#glance', { clipD: '#what-costs-result', keepModal: true, size: '1300',
      js: `${whatCosts} ${pause(LOAD)} { const fold = document.querySelector('#what-costs-result details'); if (fold) fold.open = true; }
        ${need("document.querySelector('#what-costs-result details .item')", 'breakdown')}` }),
    step('quick-search', '/#glance', { clipD: '#quick-dlg', keepModal: true, size: '1300',
      js: `${pause(LOAD)} quickOpen(); ${pause(LOAD)} ${type('#quick-q', 'Regal')} ${pause(LOAD)} ${need("document.querySelector('#quick-list [role=option]')", 'hits')}` }),
    step('bins', '/#settings?g=stock', { clipD: '#bins-shelf', size: '1100',
      jsFrom: (I) => `${pause(LOAD)} binsShow(locById(${I.newer.shelf})); ${pause(LOAD)}` }),
    step('spool-way', (I) => `/#spool?id=${I.newer.spool}`, { clipD: '#shot', keepModal: true, size: '1200',
      js: `${pause(LOAD)} const fold = document.querySelector('#card-moves')?.closest('details');
        if (fold) { fold.open = true; fold.id = 'shot'; } ${need("document.querySelector('#card-moves .item')", 'way of the spool')}` }),
    step('desiccant', '/#settings?g=stock', { clipD: '#shot', keepModal: true, size: '1500',
      jsFrom: (I) => `${pause(LOAD)} await locationsEdit(locById(${I.newer.box})); ${pause(LOAD)}
        const d = document.querySelector('#modal [data-desiccant]'); if (d) { d.open = true; d.id = 'shot'; } else (window.__missing ||= []).push('desiccant');` }),
  ];
}
/** Script: the update window of an installation with the Windows setup (invented version). @param {string} mode helper or manual */
const windowsUpdate = (mode) => `const data = { available: true, show: true, tag: 'v2027.01.10', current: 'v2027.01.01', date: '2027-01-10', printing: false,
  url: 'https://github.com/layerholm/layerholm/releases', notes: [], install: { kind: 'windows', mode: '${mode}', helper: 'no_helper',
    setup_url: 'https://github.com/layerholm/layerholm/releases' } };`;
/** Calibration values of a sort and the two ways of an update under Windows. @param {Record<string, any>} h @returns {any[]} */
function setupShots({ pause }) {
  return [
    step('calibration', (I) => `/#spool?id=${I.newer.spool}`, { clipD: '#modal', keepModal: true, size: '1500',
      jsFrom: (I) => `${pause(LOAD)} await calibDialog(state.spools.find((s) => s.id === ${I.newer.spool}), null, { kind: 'variety' }); ${pause(LOAD)}
        ${need("document.querySelector('#modal [data-caldel]')", 'calibration values')}` }),
    step('update-windows', '/#stock', { clipD: '#modal', keepModal: true, size: '1300',
      js: `${windowsUpdate('manual')} updInstall(data); ${pause(LOAD)} ${need("document.querySelector('#upd-setup')", 'setup download')}` }),
    step('update-click', '/#stock', { clipD: '#modal', keepModal: true, size: '1300',
      js: `${windowsUpdate('helper')} updInstall(data); ${pause(LOAD)} ${need("document.querySelector('#upd-manual')", 'update on a click')}` }),
  ];
}
/** Market box and count. @param {Record<string, any>} h @returns {any[]} */
function marketShots({ pause }) {
  const counted = COUNTED.map((row, i) => ['rest', 'gifted', 'broken'].map((key, k) =>
    `{ const f = document.querySelectorAll('#modal [name^=${key}_]')[${i}]; if (f) f.value = '${row[k]}'; }`).join('')).join('');
  return [
    step('market-pack', '/#products', { clipD: '#modal', keepModal: true, size: '1300',
      js: `${pause(LOAD)} document.querySelector('[data-mkt^="pack:"]')?.click(); ${pause(LOAD)}
        ${need("document.querySelector('#mkt-rows .mkt-row')", 'market box')}` }),
    step('market-count', '/#products', { clipD: '#modal', keepModal: true, size: '1300',
      js: `${pause(LOAD)} document.querySelector('[data-mkt^="close:"]')?.click(); ${pause(LOAD)} ${counted}
        ${type('#modal [name=cash]', CASH)} ${type('#modal [name=card]', CARD)}
        document.querySelector('#modal button[type=submit]')?.click(); ${pause(LOAD)}` }),
  ];
}
/** Leaving out a part, texts per piece. @param {Record<string, any>} h @returns {any[]} */
function printShots({ pause }) {
  return [
    step('skip-part', '/#printer', { clipD: '#modal', keepModal: true, size: '1300', wait: PLATE_WAIT,
      js: `${pause(LOAD)} const p = state.printers?.find((x) => x.name === 'A1 Büro'); if (p) location.hash = '#printer?p=' + p.id; ${pause(LOAD)}
        document.querySelector('[data-skipopen]')?.click(); ${pause(LOAD)} document.querySelectorAll('#modal .skip-list input')[4]?.click(); ${pause(REDRAW)}
        ${need("document.querySelector('#modal .skip-plate')", 'plate of the running print')}` }),
    step('piece-texts', '/#printer?t=queue', { clipD: '#modal', keepModal: true, size: '1300',
      jsFrom: (I) => `${pause(LOAD)} document.querySelector('[data-pieces="${I.newer.pieces}"]')?.click(); ${pause(LOAD)}
        const lines = document.querySelector('#modal textarea[name=texts]'); if (lines) lines.rows = ${PIECE_NAMES.length + 1};
        ${need("document.querySelector('#modal [data-piecetick]')", 'texts per piece')}` }),
  ];
}
/** Price field with VAT and the block of the settings with its preview. @param {Record<string, any>} h @returns {any[]} */
function vatShots({ pause }) {
  return [
    step('vat-price', (I) => `/#spool?id=${I.newer.spool}`, { clipD: '#modal', keepModal: true, size: '1300',
      js: `${pause(LOAD)} [...document.querySelectorAll('#modal button')].find((b) => b.textContent.trim() === 'Bearbeiten')?.click(); ${pause(LOAD)}
        for (const e of document.querySelector('#modal .vat-box')?.parentElement.children || []) {
          if (!e.matches('.vat-box') && !e.querySelector('[name=price]')) e.style.display = 'none'; }
        ${type('#modal .vat-box select', 'gross')} ${need("document.querySelector('#modal .vat-box')", 'VAT choice of the price')}` }),
    step('vat-settings', '/#settings?g=purchase', { clipD: '#shot', size: '2600',
      js: `${pause(LOAD)} document.querySelector('#vat-bulk-preview')?.click(); ${pause(LOAD)}
        const head = [...document.querySelectorAll('#buy-form h4')].find((e) => e.textContent.includes('MwSt'));
        // outside the page area: a redraw while the picture is taken leaves it alone
        if (head) { const box = document.createElement('div'); box.id = 'shot'; box.style.cssText = 'max-width:720px;margin:8px;padding:4px 12px';
          let next = head; document.body.prepend(box);
          while (next && next.tagName !== 'BUTTON') { const after = next.nextElementSibling; box.append(next); next = after; } }
        ${need("document.querySelector('#vat-bulk-apply')", 'preview of the old prices')}` }),
  ];
}
/** Offer by link: the project window and the page of the customer. @param {Record<string, any>} h @returns {any[]} */
function offerShots({ pause }) {
  return [
    step('offer-release', '/#customers', { clipD: '#pj-offer', keepModal: true, size: '1600',
      jsFrom: (I) => `await projectOpen(${I.newer.offer.project}, () => {}); ${pause(LOAD)}
        const box = document.querySelector('#pj-offer'); if (box) box.style.marginTop = '14px'; ${need("document.querySelector('#pj-offer .btn-row')", 'offer box')}` }),
    { n: 'step-offer-page', url: (I) => `/a/${I.newer.offer.token}`, server: true, who: null, dev: ['mob'], mh: CUSTOMER_HEIGHT,
      js: need("document.querySelector('[data-answer=\"yes\"]')", 'button to accept') },
  ];
}
/** Consent page of the assistant and the list of the connected ones. @param {Record<string, any>} h @returns {any[]} */
function assistantShots({ pause }) {
  return [
    step('assistant-consent', (I) => `/#connect-assistant?request=${I.newer.request}`, { headers: HTTPS, clipD: '#view .card', size: '900',
      js: `${pause(LOAD)} ${need("document.querySelector('[data-assistant=\"allow\"]')", 'consent page')}` }),
    step('assistant-list', '/#settings?g=backup&f=api-settings', { headers: HTTPS, clipD: '#assistant-list', size: '2400',
      js: `${pause(LOAD)} ${pause(LOAD)} ${SAMPLE_ADDRESS_JS} ${need("document.querySelector('#assistant-list [data-disconnect]')", 'connected assistant')}` }),
  ];
}
/**
 * All images of this group.
 * @param {Record<string, any>} h helpers of guide-images.mjs: pause (script)
 * @returns {any[]}
 */
export function newerShots(h) {
  return [...storeShots(h), ...setupShots(h), ...marketShots(h), ...printShots(h), ...vatShots(h), ...offerShots(h), ...assistantShots(h)];
}
