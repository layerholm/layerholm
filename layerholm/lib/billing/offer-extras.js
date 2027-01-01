// Sales channel fees and packaging on a quote or an invoice (feature sales_channels).
// A channel is a template: name, percent of the price, fixed amount per order. The total of the document stays as it is. The channel fee and the packaging
// are shown as their own lines inside this total: fee = total * percent / 100 + fixed, packaging = the entered price. The goods line is the rest.
// The calculation in the browser (public/projects.js) adds both on top of the goods price so that the seller keeps the goods price after the channel took its share.
import { round2, parseAmount } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';
import { shownSteps } from './work-steps.js';

/** At most this many channel templates */
export const MAX_CHANNELS = 20;
/** Longest channel name */
const MAX_NAME_CHARS = 40;
/** A channel takes less than this percent of the price */
const MAX_PERCENT = 50;
/** Largest fixed amount per order and largest packaging price, in euro */
const MAX_FIXED = 100, MAX_PACKAGING = 1000;
/** Divisor for percent */
const PERCENT = 100;
/** Texts of the lines for packaging and channel fee; frozenExtras finds the lines of a stored document by them */
const PACKAGING_LINE = 'Verpackung', FEE_LINE = 'Gebühren Verkaufskanal ';

/**
 * One channel template from the settings input.
 * @param {any} row { name, pct, fixed }
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ name: string, pct: number, fixed: number }}
 */
function channelRow(row, HttpError) {
  const name = cutText(String(row && row.name || '').trim(), MAX_NAME_CHARS);
  if (!name) throw new HttpError(400, 'Verkaufskanal: Name fehlt');
  const pct = round2(parseAmount((row && row.pct) ?? 0)), fixed = round2(parseAmount((row && row.fixed) ?? 0));
  if (Number.isNaN(pct) || Number.isNaN(fixed)) throw new HttpError(400, `Verkaufskanal ${name}: Prozent und fester Betrag müssen Zahlen sein`);
  if (pct < 0 || pct > MAX_PERCENT) throw new HttpError(400, `Verkaufskanal ${name}: Prozent von 0 bis ${MAX_PERCENT}`);
  if (fixed < 0 || fixed > MAX_FIXED) throw new HttpError(400, `Verkaufskanal ${name}: fester Betrag von 0 bis ${MAX_FIXED} €`);
  return { name, pct, fixed };
}

/**
 * Channel templates from the settings input: a list, names are unique (case does not matter).
 * @param {any} value list of { name, pct, fixed }
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {Array<{ name: string, pct: number, fixed: number }>}
 */
export function normalizeChannels(value, HttpError) {
  if (!Array.isArray(value)) throw new HttpError(400, 'Verkaufskanäle: Liste erwartet');
  if (value.length > MAX_CHANNELS) throw new HttpError(400, `Höchstens ${MAX_CHANNELS} Verkaufskanäle`);
  const rows = value.map((/** @type {any} */ row) => channelRow(row, HttpError));
  const names = new Set(rows.map((r) => r.name.toLowerCase()));
  if (names.size !== rows.length) throw new HttpError(400, 'Verkaufskanäle: jeder Name nur einmal');
  return rows;
}

/**
 * The channel with this name.
 * @param {Record<string, any>} settings
 * @param {unknown} name
 * @returns {{ name: string, pct: number, fixed: number }|null}
 */
export function channelByName(settings, name) {
  const list = Array.isArray(settings && settings.sales_channels) ? settings.sales_channels : [];
  return list.find((/** @type {{ name: string }} */ c) => String(c.name).toLowerCase() === String(name || '').trim().toLowerCase()) || null;
}

/**
 * Fee the channel takes from a total.
 * @param {{ pct: number, fixed: number }} channel
 * @param {number} total price paid by the customer
 * @returns {number}
 */
export const channelFee = (channel, total) => round2((total * (Number(channel.pct) || 0)) / PERCENT + (Number(channel.fixed) || 0));

/**
 * Packaging price from the request or the project.
 * @param {any} value
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {number}
 */
export function packagingAmount(value, HttpError) {
  const amount = round2(parseAmount(value ?? 0));
  if (Number.isNaN(amount) || amount < 0 || amount > MAX_PACKAGING) throw new HttpError(400, `Verpackung: von 0 bis ${MAX_PACKAGING} €`);
  return amount;
}

/** Rule of a channel as text, e.g. "6,5 % + 0,20 €". @param {{ pct: number, fixed: number }} c @returns {string} */
const ruleText = (c) => [c.pct ? `${String(c.pct).replace('.', ',')} %` : '', c.fixed ? `${c.fixed.toFixed(2).replace('.', ',')} €` : ''].filter(Boolean).join(' + ');

/**
 * Split a total into goods, packaging and channel fee (gross amounts), then net amounts for a tax rate. The sums always match the document.
 * @param {{ net: number, total: number }} amounts net and gross of the document
 * @param {number} vat tax rate in percent (0 = no tax shown)
 * @param {{ packaging: number, channel: { name: string, pct: number, fixed: number }|null }} extras
 * @returns {{ goods: { net: number, total: number }, rows: Array<{ text: string, sub: string, net: number, total: number }> }|null}
 *   null when nothing is added; the goods line is what is left
 */
export function splitExtras(amounts, vat, extras) {
  /** @param {number} gross @returns {number} */
  const net = (gross) => (vat > 0 ? round2(gross / (1 + vat / PERCENT)) : gross);
  const rows = [];
  if (extras.packaging > 0) rows.push({ text: PACKAGING_LINE, sub: '', total: extras.packaging, net: net(extras.packaging) });
  const fee = extras.channel ? channelFee(extras.channel, amounts.total) : 0;
  if (extras.channel && fee > 0) rows.push({ text: `${FEE_LINE}${extras.channel.name}`, sub: ruleText(extras.channel), total: fee, net: net(fee) });
  if (!rows.length) return null;
  const goods = { net: round2(amounts.net - rows.reduce((sum, r) => sum + r.net, 0)), total: round2(amounts.total - rows.reduce((sum, r) => sum + r.total, 0)) };
  return { goods, rows };
}

/**
 * Net amount of the packaging and channel fee lines as a document froze them (the first line is the goods, whatever its name).
 * @param {Record<string, any>|null|undefined} data stored document (invoices.data)
 * @returns {number|null} null for a document without lines
 */
export function frozenExtras(data) {
  if (!Array.isArray(data?.lines)) return null;
  const extras = data.lines.slice(1).filter((l) => l.text === PACKAGING_LINE || String(l.text).startsWith(FEE_LINE));
  return round2(extras.reduce((sum, l) => sum + (Number(l.net ?? l.total) || 0), 0));
}

/**
 * The goods line with the working steps under it, if the workshop chose to show them (no amounts: the price is the agreed one).
 * @param {Record<string, any>} ctx db and featOn
 * @param {number} projectId
 * @param {Array<Record<string, any>>} goods
 * @returns {Array<Record<string, any>>}
 */
function withSteps(ctx, projectId, goods) {
  const steps = ctx.featOn('work_steps') ? shownSteps(ctx.db, projectId) : [];
  return steps.length ? goods.map((line, i) => (i ? line : { ...line, sub: `${line.sub} · Arbeit: ${steps.join(', ')}` })) : goods;
}

/** An article line of a note written by the shop import, and the name of the own part it carries */
const ARTICLE_LINE = /^\d+ × /, OWN_PART = / \[Fertige Teile: [^\]]*\]$/;
/**
 * The project note as a document may show it. The shop import writes the note itself (what the buyer typed, day, country, own part): only the articles count.
 * @param {Record<string, any>} ctx db
 * @param {Record<string, any>} project
 * @returns {string|null}
 */
function documentNote({ db }, project) {
  if (!project.notes || !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'shop_orders'").get()) return project.notes;
  if (!db.prepare('SELECT 1 FROM shop_orders WHERE project_id = ? AND project_at = ?').get(project.id, project.created_at)) return project.notes;
  return String(project.notes).split('\n').filter((l) => ARTICLE_LINE.test(l)).map((l) => l.replace(OWN_PART, '')).join(', ') || null;
}

/**
 * Lines of a document: the goods line, then packaging and channel fee as their own lines (inside the total).
 * @param {Record<string, any>} ctx HttpError, getSettings, featOn and linesFor
 * @param {Record<string, any>} project
 * @param {any} qty piece count of the goods line
 * @param {{ net: number, total: number }} amounts
 * @param {number} vat tax rate in percent
 * @param {Record<string, any>} body request (channel, packaging); missing = values of the project
 * @returns {Array<Record<string, any>>}
 */
export function documentLines(ctx, project, qty, amounts, vat, body) {
  const { HttpError, linesFor } = ctx, extras = extrasFrom(ctx, project, body), parts = extras && splitExtras(amounts, vat, extras);
  const note = documentNote(ctx, project);
  if (!parts) return withSteps(ctx, project.id, linesFor(project.name, note, qty, amounts.net, amounts.total));
  if (!(parts.goods.total > 0 && parts.goods.net > 0)) throw new HttpError(400, 'Verpackung und Gebühren sind zusammen so hoch wie der ganze Preis');
  const goods = withSteps(ctx, project.id, linesFor(project.name, note, qty, parts.goods.net, parts.goods.total));
  return [...goods, ...parts.rows.map((r, i) => ({ pos: goods.length + i + 1, text: r.text, sub: r.sub, qty: 1, unit: 'H87', piece: r.net, piece_gross: r.total,
    net: r.net, total: r.total }))];
}

/**
 * Channel and packaging for a document: from the request, else from the project. Feature off: nothing (a request with them is an error).
 * @param {Record<string, any>} ctx HttpError, getSettings, featOn
 * @param {Record<string, any>} project
 * @param {Record<string, any>} body request (channel, packaging)
 * @returns {{ packaging: number, channel: { name: string, pct: number, fixed: number }|null }|null}
 */
function extrasFrom(ctx, project, body) {
  const { HttpError, getSettings, featOn } = ctx;
  if (!featOn('sales_channels')) {
    if (body.channel || Number(body.packaging) > 0) throw new HttpError(400, 'Verkaufskanal und Verpackung sind unter Einstellungen › Funktionen ausgeschaltet');
    return null;
  }
  const name = body.channel !== undefined ? body.channel : project.quote_channel;
  const channel = name ? channelByName(getSettings(), name) : null;
  if (body.channel && !channel) throw new HttpError(400, `Verkaufskanal „${cutText(String(body.channel), MAX_NAME_CHARS)}“ gibt es nicht. Lege ihn unter Einstellungen an`);
  const packaging = packagingAmount(body.packaging !== undefined ? body.packaging : project.quote_packaging, HttpError);
  return channel || packaging ? { packaging, channel } : null;
}
