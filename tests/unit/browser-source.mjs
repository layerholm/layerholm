// Helper for unit tests of the browser scripts: public/*.js are not modules, so the wanted functions are cut out of the source text.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Stand-in for iconHtml (public/icons.js): the name of the drawing stays readable in the output. @param {string} name @returns {string} */
export const iconHtml = (name) => `<svg class="line-ic" data-icon="${name}"></svg>`;

/**
 * Source text of a file from public/.
 * @param {string} file file name, e.g. 'printer.js'
 * @returns {string}
 */
export function source(file) {
  return fs.readFileSync(path.join(PUBLIC, file), 'utf8');
}
/**
 * Cut a function including its body out of the source text (from the start to the matching closing brace).
 * @param {string} text source text
 * @param {string} start z. B. 'function inflowSplit'
 * @returns {string}
 */
export function cut(text, start) {
  const i = text.indexOf(start);
  assert.ok(i >= 0, `${start} nicht gefunden`);
  let depth = 0;
  for (let j = text.indexOf('{', i); j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}' && --depth === 0) return `${text.slice(i, j + 1)};`;
  }
  throw new Error(`${start}: Ende nicht gefunden`);
}

/**
 * Run browser scripts of public/ one after the other in one fresh vm context (classic scripts: top-level names are global there).
 * @param {string[]} files file names in public/, e.g. ['legacy/old-names.js', 'settings-jump.js']
 * @param {Record<string, any>} [globals] names the scripts expect from the page
 * @returns {any} the context (functions are properties, const and let are read with vm.runInContext)
 */
export function loadScripts(files, globals = {}) {
  const ctx = vm.createContext({ URLSearchParams, iconHtml, ...globals });
  for (const file of files) vm.runInContext(source(file), ctx, { filename: file });
  return ctx;
}

/** The line of a script that starts with this text. @param {string} text @param {string} start @returns {string} */
const lineFrom = (text, start) => text.split('\n').find((l) => l.startsWith(start)) ?? '';
/** countText() of public/basics.js. @returns {string} */
const countTextSource = () => /^const countText = [\s\S]*?^};\r?\n/m.exec(source('basics.js'))?.[0] ?? '';
/** plural(), counted() and countText() of public/basics.js (countText needs fmtNum in the context), for a vm context that runs other page scripts. @returns {string} */
export const pluralSource = () => `${lineFrom(source('basics.js'), 'const plural =')}\n${lineFrom(source('basics.js'), 'const counted =')}\n${countTextSource()}`;
/** focusReturn() to lockedSubmit() of public/basics.js (the locked click), for a vm context that runs other page scripts (an error goes to its fail()). @returns {string} */
export const lockSource = () => /^function focusReturn[\s\S]*?^const lockedSubmit[\s\S]*?^};\r?\n/m.exec(source('basics.js'))?.[0] ?? '';
/** textCut() of public/basics.js, for a vm context that runs other page scripts. @returns {string} */
export const textCutSource = () => /^let textCutCharacters[\s\S]*?^function textCut[\s\S]*?^}\r?\n/m.exec(source('basics.js'))?.[0] ?? '';
/** guestPlural(), guestEl() and guestFactorKey() of the guest pages (guest-head.js is loaded before every other script there). @returns {string} */
export const guestHeadSource = () => {
  const head = source('../gateway/public/guest-head.js');
  /** A whole function of guest-head.js. @param {string} name @returns {string} */
  const whole = (name) => new RegExp(`^function ${name}\\([\\s\\S]*?^}\\r?\\n`, 'm').exec(head)?.[0] ?? '';
  return `${lineFrom(head, 'const guestPlural =')}\n${lineFrom(head, 'const GUEST_SAVE_NOTE =')}\n${whole('guestEl')}${whole('guestFactorKey')}`;
};
