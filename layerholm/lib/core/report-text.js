// "Report a problem": builds the ready-made text for a GitHub issue. The app sends nothing; the user copies the text and opens the issue page.
// The text holds version, system, device, printer models and a short diagnosis (counts per area from More > Status).
// Never in it: addresses, names, keys, serial numbers, message texts (those often contain printer names and paths).

import { plural } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';

/** Kinds of report, with the matching issue template in .github/ISSUE_TEMPLATE */
export const REPORT_KINDS = { bug: { template: 'bug.yml', title: 'Fehler' }, wish: { template: 'wish.yml', title: 'Wunsch' },
  diagnosis: { template: 'printer-diagnosis.yml', title: 'Drucker-Problem' } };
/** Longest device or printer type text (characters) */
const FIELD_MAX = 80;
/** At most this many printer models in the text */
const MODELS_MAX = 20;

/** A heading GitHub renders that reads as an underlined line for people ("setext" markdown) instead of "##". @param {string} title */
const heading = (title) => [title, '-'.repeat(title.length)].join('\n');

/**
 * Reduce a free text to harmless characters (letters, digits, space and . , ( ) + - /). Everything else is dropped so that
 * neither markdown nor addresses or tokens get through.
 * @param {unknown} value
 * @returns {string}
 */
export function plainField(value) {
  return cutText(String(value ?? '').replace(/[^\p{L}\p{N} .,()+/-]/gu, '').replace(/\d+(?:\.\d+){3}/g, '').trim(), FIELD_MAX);
}

/**
 * Short diagnosis from the status overview: per area the number of warnings and errors. No names, no texts.
 * @param {{ group?: string, state?: string }[]} items rows of systemStatus().items
 * @returns {string[]} markdown lines
 */
export function statusSummary(items) {
  const groups = new Map();
  for (const item of items) {
    const group = plainField(item.group) || 'Sonstiges';
    const entry = groups.get(group) || { warn: 0, error: 0 };
    if (item.state === 'warn') entry.warn++;
    if (item.state === 'error') entry.error++;
    groups.set(group, entry);
  }
  const lines = [...groups].filter(([, n]) => n.warn || n.error).map(([name, n]) => `- ${name}: ${n.error} Fehler, ${n.warn} ${plural(n.warn, 'Warnung', 'Warnungen')}`);
  return lines.length ? lines : ['- Keine Warnungen und keine Fehler in Mehr › Status & Updates'];
}

/**
 * Pick a known kind, fall back to "bug".
 * @param {unknown} kind
 * @returns {'bug'|'wish'|'diagnosis'}
 */
export function reportKind(kind) {
  return /** @type {'bug'|'wish'|'diagnosis'} */ (Object.hasOwn(REPORT_KINDS, String(kind)) ? String(kind) : 'bug');
}

/**
 * Text for the issue (German, because users read it).
 * @param {{ kind?: string, version?: string, platform?: string, node?: string, device?: string, printerType?: string, page?: string, models?: string[],
 *   statusItems?: { group?: string, state?: string }[] }} input
 * @returns {string} markdown
 */
export function reportText(input) {
  const kind = reportKind(input.kind);
  const own = [heading(`${REPORT_KINDS[kind].title}: Beschreibung`), '', '(Was ist passiert? Was hast du erwartet? Schreibe keine Passwörter, Adressen oder Namen auf.)', ''];
  if (kind === 'wish') return [...own, heading('Warum brauchst du das?'), '', '(Was willst du damit tun?)'].join('\n');
  const models = [...new Set(input.models || [])].map(plainField).filter(Boolean).slice(0, MODELS_MAX);
  const type = plainField(input.printerType), page = plainField(input.page);
  return [...(page ? [`Seite: ${page}`, ''] : []), ...own, heading('Schritte zum Nachstellen'), '', '1. ', '2. ', '3. ', '', heading('Umgebung'), '',
    `- Version: ${plainField(input.version) || '?'}`, `- System: ${plainField(input.platform) || '?'} (Node ${plainField(input.node) || '?'})`,
    `- Gerät: ${plainField(input.device) || '?'}`, ...(type ? [`- Druckertyp: ${type}`] : []), `- Druckermodelle: ${models.join(', ') || 'keine'}`, '',
    heading('Kurzdiagnose (Mehr › Status & Updates)'), '', ...statusSummary(input.statusItems || []), ''].join('\n');
}
