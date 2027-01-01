// Label layouts: labels/layouts, labels/item.svg and labels/sheet.html with ?layout=; unknown layout falls back to standard; every role may read.
// The opening date stands complete on the label in every format and layout, also on the one for the label printer.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
/** The texts of a label. @param {string} svg @returns {string[]} */
const lines = (svg) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
/** Every format and layout: opening date and number complete. @param {number} id spool @returns {Promise<void>} */
async function dateEverywhere(id) {
  const formats = Object.keys((await call('GET', 'labels/formats')).body);
  const layouts = Object.keys((await call('GET', 'labels/layouts')).body);
  const day = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const cut = [];
  for (const [format, layout] of formats.flatMap((f) => layouts.map((l) => [f, l]))) {
    const shown = lines((await text(`labels/item.svg?kind=spool&id=${id}&format=${format}&layout=${layout}`)).text);
    if (!shown.some((t) => t.includes(day))) cut.push(`${format} ${layout}: ${shown.join(' | ')}`);
  }
  ok(cut.length === 0, `the date is complete in every format and layout (${cut.join('; ')})`);
  const printer = lines((await text(`labels/label.svg?id=${id}`)).text);
  ok(printer.includes(`offen seit ${day}`) && printer.includes('Polymaker') && printer.includes('PA6-CF'), `label printer: full date, name on two lines (${printer.join(' | ')})`);
}
/** Raw text of a GET answer. @param {string} path @param {string} [who] @returns {Promise<{ status: number, text: string }>} */
async function text(path, who) {
  const r = await call.plain('GET', path, undefined, who);
  return { status: r.status, text: String(r.text || '') };
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const made = await call('POST', 'spools', { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_total: 1000, weight_remaining: 1000, cap_no: 5 });
  const id = made.body.id;
  const layouts = (await call('GET', 'labels/layouts')).body;
  ok(['standard', 'qr-large', 'text-only'].every((k) => k in layouts), 'layouts: standard, qr-large and text-only are offered');
  /** SVG of the spool label in a layout. @param {string} layout @returns {Promise<string>} */
  async function one(layout) {
    return (await text(`labels/item.svg?kind=spool&id=${id}&format=62x29${layout ? `&layout=${layout}` : ''}`)).text;
  }
  const [standard, large, only, unknown] = [await one(''), await one('qr-large'), await one('text-only'), await one('no-such')];
  ok(standard.includes('<path') && standard.includes('Prusa') && standard.includes('>Rot<'), 'standard: QR code and all text');
  ok(unknown === standard, 'unknown layout falls back to standard');
  ok(!only.includes('<path') && only.includes('Prusa') && /(Deckel|Rolle) \d/.test(only), 'text-only: no QR code, all text');
  ok(large.includes('<path') && large.includes('Prusa') && !large.includes('>Rot<'), 'qr-large: QR code, shorter text');
  ok(large !== standard && only !== standard, 'the three layouts differ');
  const sheet = (await text(`labels/sheet.html?kind=spool&format=62x29&layout=text-only&ids=${id}`)).text;
  ok(sheet.includes('Prusa') && !sheet.includes('<path'), 'sheet.html follows the layout');
  ok((await text('labels/item.svg?kind=spool&id=99999&format=62x29')).status === 404, 'unknown spool: 404');
  ok((await text('labels/item.svg?id=1&format=62x29')).status === 400, 'missing kind: 400');
  const long = await call('POST', 'spools', { manufacturer: 'Polymaker', material: 'PA6-CF', color: 'Dunkelgrau metallic matt', color_hex: '#555555',
    cap_no: 912, status: 'opened' });
  await dateEverywhere(long.body.id);
  const bought = await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA Basic', color: 'Black', purchase_date: '2026-07-04' });
  const small = (await text(`labels/item.svg?kind=spool&id=${bought.body.id}&format=54x17`)).text;
  const lowest = Math.max(...[...small.matchAll(/ y="([\d.]+)" font/g)].map((m) => Number(m[1])));
  ok(small.includes('viewBox="0 0 54 17"') && lowest < 17, `54 × 17 mm: the text stays on the label (lowest line ${lowest})`);
  ok(lines(small).join(' ').includes('04.07.2026'), `not opened yet: the day it was bought (${lines(small).join(' | ')})`);
  const print = await call('POST', 'prints', { name: 'Clip', date: '2026-12-30', items: [{ spool_id: id, grams: 5 }] });
  const page = (await text(`labels/sheet.html?kind=print&format=50x30&ids=${print.body.id}`)).text;
  ok(page.includes('size:50mm 30mm') && page.includes('>Clip<') && page.includes('30.12.2026'), 'finished part: print page on the chosen paper');
  ok(/value="50x30" selected/.test(page) && page.includes(':last-of-type{page-break-after:auto}'), 'the page offers the paper and ends without an empty label');
  const viewPw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'viewer', password: viewPw, role: 'view' });
  await call('POST', 'auth/login', { name: 'viewer', password: viewPw }, 'v');
  ok((await text(`labels/item.svg?kind=spool&id=${id}&format=62x29&layout=qr-large`, 'v')).status === 200, 'view-only role reads a label');
  ok((await call('GET', 'labels/layouts', undefined, 'v')).status === 200, 'view-only role reads the layouts');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
