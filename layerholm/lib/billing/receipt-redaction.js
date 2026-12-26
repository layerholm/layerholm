// Remove personal data from a purchase receipt before its text goes to an AI outside the home network (audit run 8, K8-01;
// decision of 01.12.: redacted by default, optionally unredacted with a notice). Same rules as for order emails
// (ai/bridge.py redact): address blocks, recipient and salutation lines, street, postcode/city, email (the domain stays – the AI uses it
// to recognise the shop), IBAN, phone numbers. All patterns use bounded lines or no nested repetition (linear).

import net from 'node:net';
import { isPrivateIp } from '../inventory/spoolman.js';

/** The street rule does not check lines longer than this (otherwise backtracking on "A-a-a-…") */
const LINE_MAX = 120;

/** @type {Array<[RegExp, string]>} rule → replacement (in this order) */
const RULES = [
  [/^[ \t]*(?:Liefer|Rechnungs|Versand|Kunden|Shipping|Billing|Delivery)[- ]?(?:adresse|anschrift|address|information(?:en)?)[^\n]*\n(?:[^\n]+\n?){0,8}/gim,
    '[Adresse entfernt]\n'],
  [/^([ \t]*(?:An|To|Cc|Empf(?:ae|ä)nger))[ \t]*:.*$/gim, '$1: [entfernt]'],
  [/^([ \t]*(?:hallo|hi|moin|guten tag|sehr geehrte[rs]?|liebe[rs]?|dear|hello))\b[^\n,!:]*/gim, '$1 [Name]'],
  [new RegExp(`^(?=[^\\n]{0,${LINE_MAX}}$)[ \\t]*[A-ZÄÖÜ][\\wäöüß.-]*(?: [\\wäöüß.-]+)*`
    + ' ?(?:stra(?:ss|ß)e|str\\.|weg|gasse|platz|allee|ring|damm|ufer|chaussee)[ \\t]*\\d+[ \\t]*[a-z]?[ \\t]*$', 'gim'), '[Straße]'],
  [/^[ \t]*(?:D-)?\d{5}[ \t]+[A-ZÄÖÜ][A-Za-zÄÖÜäöüß .()/-]{1,40}$/gm, '[PLZ Ort]'],
  [/^([ \t]*(?:Rechnung|Lieferung|Versand|Ship to|Bill to|Sold to)[ \t]+an)[ \t]*:.*$/gim, '$1: [entfernt]'],
  [/^([ \t]*(?:Ship to|Bill to|Sold to))[ \t]*:.*$/gim, '$1: [entfernt]'],
  // Email only starts at the beginning of a run (lookbehind) – otherwise quadratic in long words without @
  [/(?<![\w.+-])[\w.+-]+@([\w-]+\.[\w.-]+)/g, '[E-Mail]@$1'],
  [/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g, '[IBAN]'],
  [/(?:\+\d{2}|\b0)[\d\s/()-]{7,}\d/g, '[Telefon]'],
];

/** Receipt text without personal data. @param {string} text @returns {string} */
export function receiptRedact(text) {
  let out = String(text ?? '');
  for (const [re, replacement] of RULES) out = out.replace(re, replacement);
  return out;
}

/**
 * Does the configured AI run in the home network (Ollama or an OpenAI-compatible interface on a private address)?
 * Then receipts and mails stay in-house and do not need to be redacted. A name without a dot is a name of the own network (container, computer).
 * @param {{ provider: string, url?: string }} cfg
 * @returns {boolean}
 */
export function aiOnHomeNetwork(cfg) {
  if (cfg.provider !== 'openai' && cfg.provider !== 'ollama') return false;
  if (!cfg.url) return cfg.provider === 'ollama'; // no address: nothing is sent
  let host = '';
  try { host = new URL(cfg.url).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return false; }
  // address ranges apply to addresses only: a public name may start like one (10.example.org)
  if (net.isIP(host)) return isPrivateIp(host);
  return !host.includes('.') || /\.(?:local|lan|home|fritz\.box)$/.test(host);
}
