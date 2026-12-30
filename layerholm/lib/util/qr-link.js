// Links in QR codes: short form for printed codes (…/R7, …/F1-01), plus reading both forms (the old form …/R/7 stays valid).
// Letters: R = lid, S = spool, T = variety, D = print, F = shelf slot, G = printer (by its number, so a new name changes nothing).
// Small-part labels carry the page address (…/#small-parts?id=5), parseQrLink gives them the letter P, the page address of a printed job slip
// (…/#slip?id=7) the letter J. parseQrLink is the only place that takes a code apart:
// the server imports it, the browser scripts get the same source text in /gen/rules.js (qrLinkScript below). The reader itself needs no
// import: the old page names are read here and are part of the pattern.
import fs from 'node:fs';

/** Page names that printed small-part labels carry: today's and the older ones (data: lib/util/legacy/qr-pages.json) */
const PART_PAGES = ['small-parts', ...JSON.parse(fs.readFileSync(new URL('./legacy/qr-pages.json', import.meta.url), 'utf8')).smallParts];

/** Length from which a value is no longer written in short form (so path segments stay unambiguous) */
const QR_VALUE_MAX = 40;
/** Link, also with the old form …/R/7; the value is read from the back first so a host name like D1.local does not interfere */
const QR_LINK_RE = /\/(?<kind>[RFSTDG])(?:\/(?<long>[^/?#\s]+)|(?<short>\d[\w-]*))\/?(?:[?#].*)?$/i;

/** Page address on a small-part label (printed in capital letters) */
const QR_PART_RE = new RegExp(`#(?:${PART_PAGES.join('|')})\\?id=(\\d+)$`, 'i');

/** Page address on a printed job slip (lib/billing/job-slip-print.js) */
const QR_SLIP_RE = /#slip\?id=(\d+)$/i;

/** Percent sign without two hex digits: decodeURIComponent would fail */
const QR_BAD_ESCAPE_RE = /%(?![0-9a-f]{2})/i;

/** Control characters that handheld scanners and chips add around a code */
const QR_JUNK_RE = /[\u0000-\u001f\u007f\ufeff]/g;

/**
 * Content of a QR code: short form …/R7 if the value starts with a digit; otherwise …/R/E-12.
 * @param {string} base address of Layerholm (without a trailing slash)
 * @param {'R'|'S'|'T'|'D'|'F'|'G'} kind kind of target
 * @param {string|number} value number or code
 * @returns {string} link
 */
export function qrLink(base, kind, value) {
  const text = String(value);
  return /^\d[\w-]*$/.test(text) && text.length <= QR_VALUE_MAX ? `${base}/${kind}${text}` : `${base}/${kind}/${text}`;
}

/**
 * Kind and value from a scanned link (old and short form, with or without address, any case, with ? or #).
 * @param {unknown} text scanned text or path
 * @returns {{ kind: string, value: string }|null} kind (upper case) and value, or null
 */
export function parseQrLink(text) {
  const clean = String(text || '').replace(QR_JUNK_RE, '').trim();
  const part = QR_PART_RE.exec(clean);
  if (part) return { kind: 'P', value: part[1] };
  const slip = QR_SLIP_RE.exec(clean);
  if (slip) return { kind: 'J', value: slip[1] };
  const match = QR_LINK_RE.exec(clean);
  if (!match) return null;
  const { kind, long, short } = /** @type {Record<string, string>} */ (match.groups);
  const raw = long || short;
  if (QR_BAD_ESCAPE_RE.test(raw)) return null;
  try { return { kind: kind.toUpperCase(), value: decodeURIComponent(raw) }; } catch { return null; /* bytes that are no UTF-8 */ }
}

/** Source text for the browser (part of /gen/rules.js): the same reader as above. @returns {string} */
export function qrLinkScript() {
  const patterns = { QR_LINK_RE, QR_BAD_ESCAPE_RE, QR_PART_RE, QR_JUNK_RE, QR_SLIP_RE };
  return `${Object.entries(patterns).map(([name, re]) => `const ${name} = ${re};\n`).join('')}${parseQrLink}\n`;
}
