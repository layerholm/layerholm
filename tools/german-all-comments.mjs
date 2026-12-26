// Comment extraction of tools/german-all.mjs for the file kinds whose comments are not plain `//` or `#` line ends:
// Inno Setup scripts, XML, PowerShell block comments, Python docstrings, batch files and here documents of shell scripts.

/**
 * @typedef {{ body: string, pos: number }} Comment
 */

/**
 * All matches of a pattern as comments.
 * @param {string} text file text
 * @param {RegExp} re global pattern
 * @returns {Comment[]}
 */
const matches = (text, re) => [...text.matchAll(re)].map((m) => ({ body: m[0], pos: m.index }));

/**
 * XML comments.
 * @param {string} text file text
 * @returns {Comment[]}
 */
export const xmlComments = (text) => matches(text, /<!--[\s\S]*?-->/g);

/**
 * PowerShell block comments `<# ... #>`.
 * @param {string} text file text
 * @returns {Comment[]}
 */
export const psBlockComments = (text) => matches(text, /<#[\s\S]*?#>/g);

/**
 * Python docstrings (triple quoted text at the start of a line). The quotes are blanked: they delimit the comment, they quote nothing.
 * @param {string} text file text
 * @returns {Comment[]}
 */
export const docstrings = (text) => matches(text, /(?<=^[ \t]*)[rRuU]?("""|\'\'\')[\s\S]*?\1/gm).map((c) => ({ ...c, body: c.body.replace(/"""|'''/g, '   ') }));

/**
 * `rem` and `::` lines of batch files.
 * @param {string} text file text
 * @returns {Comment[]}
 */
export const batchComments = (text) => matches(text, /(?<=^[ \t]*@?)(?:rem\b|::).*$/gim);

/** One token of Pascal code: a string (skipped) or one of the three comment forms. */
const PASCAL = /'(?:[^'\n]|'')*'|\/\/[^\n]*|\{[^}]*\}|\(\*[\s\S]*?\*\)/g;

/**
 * Comments of an Inno Setup script: `;` lines everywhere, in [Code] also the Pascal comments (`{app}` outside [Code] is a constant).
 * @param {string} text file text
 * @returns {Comment[]}
 */
export function issComments(text) {
  const code = /^\[Code\][ \t\r]*$/m.exec(text);
  const head = code ? text.slice(0, code.index) : text;
  const out = matches(head, /(?<=^[ \t]*);.*$/gm);
  if (!code) return out;
  for (const m of text.slice(code.index).matchAll(PASCAL)) if (m[0][0] !== "'") out.push({ body: m[0], pos: code.index + m.index });
  return out;
}
