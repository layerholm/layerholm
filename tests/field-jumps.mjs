// Every jump into the settings lands with the beginning of the form (or the single field) in view, also when content loads later (L13-4).
// Entry point: jumpRun(width, part, parts, step). Each jump is watched for seconds, so the jumps are spread over several scripts
// (field-jumps-*-edge-test.mjs) that run side by side. Without Edge they report SKIPPED.
import { ok, skip, startServer, client, setFeatures } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, edgeOpen, wait } from './edge-cdp.mjs';

const HEADER_MAX_PX = 140; // the target starts at most this far below the top of the window
const LAND_STEP_MS = 500, LAND_HELD_MS = 2000, LAND_LIMIT_MS = 20000;
/** The app with the features of the field test, and Edge signed in to it. @returns {Promise<{ s: any, call: any, edge: any, start: any }>} */
export async function fieldBegin() {
  const s = await startServer(), call = client(s.H);
  await call('POST', 'auth/setup', { name: 'chef', password: 'field-findings-1' });
  await setFeatures(call, { wishes: true, calendar: true, board: true, power_meter: true, invoicing: true, dunning: true, repairs: true, customers: true,
    maintenance: true, library: true, projects: true, humidity: true,
    // sections the jumps lead to exist only with their function (otherwise the jump goes to the switch, see settings-jump-off.test.mjs)
    api_keys: true, label_printer: true, prometheus: true, custom_fields: true, timelapse: true, smoke_alarm: true, receipt_archive: true, tg_group: true });
  const { edge, start } = await edgeBegin('edge-field-');
  for (const pair of String(call.jar.a).split('; ')) await edgeCookie(edge, pair, s.H);
  return { s, call, edge, start };
}
/** Section, field and printer of every jump of the app. @param {number} printer @returns {any[][]} */
const targets = (printer) => [['account'], ['account', 'acc-2fa'], ['account', 'acc-ext'], ['account', 'acc-start'], ['backup', 'backup-crypto'], ['backup', 'api-settings'],
  ['backup', 'backup-check'], ['backup', 'demo-settings'], ['backup', 'import-settings'], ['backup', 'mb-show'], ['backup', 'metrics-settings'],
  ['backup', 'move-in'], ['backup', 'offsite-settings'], ['backup', 'receipt-archive-settings'], ['costs', 'set-form'], ['costs', 'power_price'],
  ['display', 'set-display'], ['display', 'tab-bar'], ['features'], ['features', 'set-features'], ['features', 'f_calendar'], ['features', 'f_repairs'],
  ['homeassistant'], ['ki'], ['libset'], ['notify'], ['notify', 'nf-form'], ['notify', 'tg-group-box'], ['notify', 'tg-book-box'], ['others'], ['others', 'usage-contact'],
  ['power'],
  ['power', 'smoke-form'], ['power', 'f_power_button'], ['power', 'power_price'],
  ['power', 'pw-outlets'], ['power', 'pw-access'], ['printer'], ['printer', 'prn-add'], ['printer', 'quiet-form'], ['printer', 'tl-form'],
  ['printer', 'track_switch'], ['printer', 'snapshot'], ['printer', 'fetch', printer], ['printer', 'code', printer], ['printer', 'auto_book', printer],
  ['invoice', 'biz-form'], ['pv'], ['spoolman'], ['storage'], ['stock', 'loc-list'], ['stock', 'lp-settings'], ['stock', 'xf-set']];
/** Is the target where it belongs? @param {any} at @returns {boolean} */
const landed = (at) => at.single ? at.top >= 0 && at.bottom <= at.h : at.top >= 0 && (at.top <= HEADER_MAX_PX || (at.atEnd && at.top < at.h / 2));
/**
 * Where the target of a jump stands, once it is there and stays there (late content must not push it away).
 * @param {any} edge
 * @param {string} base address of the app
 * @param {string} hash
 * @returns {Promise<any>}
 */
async function landing(edge, base, hash) {
  await edgeOpen(edge, `${base}/${hash}`, "document.querySelector('.set-grp')");
  const query = `(() => { const t = jumpRead(new URLSearchParams('${hash.split('?')[1]}')); const area = jumpArea(t);
    const el = area && (jumpFind(area, t.f) || area); if (!el) return null; const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, single: el.matches('input, select, textarea, button, a, label'), h: innerHeight,
      atEnd: scrollY + innerHeight >= document.documentElement.scrollHeight - 4 }; })()`;
  let at = null;
  for (let waited = 0, held = 0; waited < LAND_LIMIT_MS && held < LAND_HELD_MS; waited += LAND_STEP_MS) {
    await wait(LAND_STEP_MS);
    at = await edge.evalInPage(query);
    held = at && landed(at) ? held + LAND_STEP_MS : 0;
  }
  return at;
}
/**
 * Check a share of the jumps at one width.
 * @param {number} width
 * @param {number} part 0-based share
 * @param {number} parts number of shares
 * @param {number} [step] only every n-th jump
 * @returns {Promise<void>}
 */
export async function jumpRun(width, part, parts, step = 1) {
  if (!EDGE) return skip('Edge nicht gefunden (EDGE_PATH setzen)');
  const { s, call, edge, start } = await fieldBegin();
  const printer = (await call('GET', 'printers')).body[0].id;
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
  let found = 0;
  for (const [g, f = '', p] of targets(printer).filter((_t, i) => i % step === 0).filter((_t, i) => i % parts === part)) {
    const hash = `#settings?g=${g}${f ? `&f=${f}` : ''}${p ? `&printer=${p}` : ''}`, at = await landing(edge, s.H, hash);
    if (!at) { console.log(`–   ${width}: ${hash} nicht auf der Seite`); continue; }
    found += 1;
    ok(landed(at), `L13-4 ${width} px ${hash}: ${at.single ? 'Feld sichtbar' : 'Anfang oben'} (oben ${Math.round(at.top)} px)`);
  }
  ok(found > 8, `${found} Sprünge geprüft`);
  edge['closeEdge']();
  await edgeStop(start);
  await s.stop();
}
