// Layout promises that only a browser can check, measured in headless Edge with the shipped style sheets and the markup of the page scripts
// (without Edge: skipped): the figures of a tile stay inside it, a short title stands as close to its icon as a long one, no line runs between a repair case and its ticket,
// the picture of a booklet cover leaves the text above it free, the connection field of the mail server takes the whole row, the photo of a finished print fits its card, and the
// line breaks of the legal texts stay visible. Replaces checks that only read the style sheets. Run: node tests/layout-rules-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { APP, ok, tempDir } from './helpers.mjs';
import { requireEdge } from './edge-page.mjs';
import { edgeBegin, edgeOpen, edgeStop } from './edge-cdp.mjs';
import { cut, source, iconHtml } from './unit/browser-source.mjs';
import { bookBody } from '../tools/build-booklets.mjs';

requireEdge();

/** A wide photo, as the browser would get it from the camera. */
const PHOTO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200"/></svg>')}`;

/** Mail server form and pickup photo as the scripts build them. @returns {{ mail: string, photo: string }} */
function markup() {
  const ctx = vm.createContext({ iconHtml, esc: String });
  const options = /^const INTERFACE_SMTP_SECURITY_OPTIONS = [\s\S]*?\];$/m.exec(source('interface.js'))?.[0];
  vm.runInContext(`${options}\n${cut(source('interface.js'), 'function interfaceSmtpFormHtml')}\n${cut(source('gateway-pickup.js'), 'function pickupPhotoHtml')}`, ctx);
  return {
    mail: ctx.interfaceSmtpFormHtml({ secure: 'starttls', host: '', user: '', from: '', from_name: '' }),
    photo: ctx.pickupPhotoHtml({ id: 1, finished_photo: true }).replace(/src="[^"]*"/, `src="${PHOTO}"`),
  };
}

/** Tile with the stock figures and two repair cases, one with a ticket, as the scripts build them. @returns {{ stock: string, cases: string }} */
function tileMarkup() {
  const glance = source('glance.js'), repair = source('repair.js');
  const ctx = vm.createContext({ iconHtml, esc: String, plural: () => 'Rollen', fmtWeight: () => '20,4 kg', fmtEur: () => '1.604,14 €', fmtDate: String,
    REP_ICON: {}, REP_DRAWING: {}, glanceNoRest: () => '' });
  const body = /^const GLANCE_BODY = \{[\s\S]*?^\};$/m.exec(glance)?.[0];
  const small = ['repTicketLinkHtml', 'repSuchText'].map((name) => new RegExp(`^const ${name} = [\\s\\S]*?;$`, 'm').exec(repair)?.[0]);
  vm.runInContext([body, 'const repWarrantyText = () => "";', ...small, cut(repair, 'function repTicketHtml'), cut(repair, 'function repCostsText'),
    cut(repair, 'function repCardHtml')].join('\n'), ctx);
  const one = { id: 1, device_name: 'P1S', title: 'Lüfter laut', status: 'reported', parts: [], ticket_no: 'T-1', ticket_url: 'https://support.example/1' };
  ctx.cases = [one, { ...one, id: 2, ticket_no: '', ticket_url: '' }];
  return { stock: vm.runInContext('GLANCE_BODY.stock_total({ count: 28, rest_g: 20400, value: 1604.14 })', ctx),
    cases: vm.runInContext('cases.map((r) => repCardHtml(r, {})).join("")', ctx) };
}

/** Two tiles, one with a title shorter than a touch target. @returns {string} */
function titleMarkup() {
  const glance = source('glance.js');
  const lists = ['TITLES', 'ICONS', 'LINKS'].map((n) => new RegExp(`^const GLANCE_${n} = \\{[\\s\\S]*?^\\};$`, 'm').exec(glance)?.[0]);
  const ctx = vm.createContext({ iconHtml, esc: String, routeOff: () => false });
  vm.runInContext([...lists, cut(glance, 'function glanceTile')].join('\n'), ctx);
  return ctx.glanceTile('stock_total', '') + ctx.glanceTile('low_spools', '');
}

/** A page of 343 px content width (a 375 px phone) with these style sheets. @param {string[]} sheets @param {string} body @returns {string} file URL */
function page(sheets, body) {
  const file = path.join(tempDir('lh-layout-'), 'page.html');
  const css = sheets.map((s) => fs.readFileSync(path.join(APP, s), 'utf8')).join('\n');
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${css}</style><body style="margin:0"><div style="width:343px">${body}</div>`);
  return pathToFileURL(file).href;
}

/** The booklet as the build tool sets it, with its real pictures. @param {string} name file name in docs/ @returns {string} file URL */
function booklet(name) {
  const root = path.join(APP, '..'), file = path.join(tempDir('lh-booklet-'), 'page.html');
  const md = fs.readFileSync(path.join(root, 'docs', name), 'utf8').replace(/\r\n/g, '\n');
  const html = fs.readFileSync(path.join(root, 'booklets', 'template-booklet.html'), 'utf8').replace('{{BODY}}', () => bookBody(md));
  fs.writeFileSync(file, html.replace(/src="images\//g, `src="${pathToFileURL(path.join(root, 'booklets', 'images')).href}/`));
  return pathToFileURL(file).href;
}

const { mail, photo } = markup();
const { start, edge } = await edgeBegin('edge-layout-');
try {
  await edgeOpen(edge, page(['public/style.css'], `${mail}<div class="card" id="photo">${photo}</div>`), "document.querySelector('.pickup-photo').complete");
  const widths = await edge.evalInPage(`(() => { const w = (s) => document.querySelector(s).getBoundingClientRect();
    return { grid: w('#mail-form .form-grid').width, secure: document.querySelector('[name=secure]').closest('label').getBoundingClientRect().width,
      host: document.querySelector('[name=host]').closest('label').getBoundingClientRect().width,
      card: w('#photo').width, photo: w('.pickup-photo').width, high: w('.pickup-photo').height }; })()`);
  ok(Math.abs(widths.secure - widths.grid) < 1 && widths.host < widths.grid / 1.5, `the connection field takes the whole row (${JSON.stringify(widths)})`);
  ok(widths.photo <= widths.card && Math.abs(widths.high - widths.photo * 0.75) < 1, `the finished photo fits the card and keeps its shape (${widths.photo} of ${widths.card})`);
  const { stock, cases } = tileMarkup();
  const narrow = `<div class="card glance-tile" id="tile" style="width:180px">${stock}</div><div class="card" id="cases">${cases}</div>`;
  await edgeOpen(edge, page(['public/style.css'], narrow),
    "!!document.querySelector('.rep-ticket')");
  const tile = await edge.evalInPage(`(() => { const right = document.querySelector('#tile').getBoundingClientRect().right;
    const stats = [...document.querySelectorAll('#tile .stat')], [first, second] = document.querySelector('#cases').children;
    return { figures: stats.length, outside: stats.filter((s) => s.getBoundingClientRect().right > right).length,
      inside: parseFloat(getComputedStyle(first.querySelector('.item')).borderBottomWidth), between: parseFloat(getComputedStyle(second).borderTopWidth) }; })()`);
  ok(tile.figures === 3 && tile.outside === 0, `the three stock figures stay inside a narrow tile (${JSON.stringify(tile)})`);
  ok(tile.inside === 0 && tile.between > 0, 'the line is between two repair cases, not above the ticket');
  await edgeOpen(edge, page(['public/style.css'], titleMarkup()), "document.querySelectorAll('.glance-tile a').length === 2");
  const gaps = await edge.evalInPage(`[...document.querySelectorAll('.glance-tile .section-title > span')].map((s) => {
    const text = document.createRange(); text.selectNodeContents(s.querySelector('a'));
    return text.getBoundingClientRect().left - s.querySelector('svg').getBoundingClientRect().right; })`);
  ok(Math.abs(gaps[0] - gaps[1]) < 0.5, `a short tile title stands as close to its icon as a long one (${gaps.join(' and ')} px)`);
  await edge.dispatch('Emulation.setEmulatedMedia', { media: 'print' }); // the PDF: on a narrow screen the picture stands in the text flow
  for (const name of ['setup.md', 'handbook.md']) {
    await edgeOpen(edge, booklet(name), "[...document.querySelectorAll('.cover img')].every((i) => i.complete && i.naturalWidth)");
    const cover = await edge.evalInPage(`({ text: document.querySelector('.cover .feat').getBoundingClientRect().bottom,
      picture: Math.min(...[...document.querySelectorAll('.cover .artwork img')].map((i) => i.getBoundingClientRect().top)) })`);
    ok(cover.text > 0 && cover.picture >= cover.text, `${name}: the cover picture starts below the text (${JSON.stringify(cover)})`);
  }
  await edge.dispatch('Emulation.setEmulatedMedia', { media: '' });
  const texts = '<div class="legal-text" id="two">Zeile 1\nZeile 2</div><div class="legal-text" id="one">Zeile 1</div>';
  await edgeOpen(edge, page(['gateway/public/gateway.css'], texts), "!!document.querySelector('#one')");
  const heights = await edge.evalInPage("['#two', '#one'].map((s) => document.querySelector(s).getBoundingClientRect().height)");
  ok(heights[0] > heights[1] * 1.5, `the line breaks of the legal texts stay visible (${heights.join(' against ')})`);
} finally { edge.closeEdge(); await edgeStop(start); }
