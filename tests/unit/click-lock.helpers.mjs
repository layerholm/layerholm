// Finds the click handlers of the pages that send something to the server, and says for each whether it keeps its button locked.
// A handler "sends" when it posts itself or names a function that does (over any number of steps). Parts that are locked in themselves
// (lockedClick, withBusy, tresRun, guestWithLock, a window of formOpenModal) do not count. Used by click-lock.test.mjs.
import fs from 'node:fs';
import path from 'node:path';

/** Calls whose arguments run locked */
const LOCKS = /\b(?:lockedClick|withBusy|tresRun|guestWithLock|formOpenModal|formOpen|lockedSubmit)\(/g;
/** Calls whose arguments run later, when the person does something else */
const LATER = /\b(?:lockedClick|withBusy|tresRun|guestWithLock|formOpenModal|formOpen|addEventListener)\(/g;
/** A request that changes something: creates, books, sends, saves or deletes */
const POSTS = new RegExp([
  /\bapi\(\s*(?:[\w.]+ \? )?['"`](?:POST|PUT|DELETE)\b/,
  /method:\s*(?:[\w.]+ \? )?['"`](?:POST|PUT|DELETE)\b/,
  /\b(?:guestSend|invitationSend)\(\s*(?:'[^']*'|`[^`]*`|[\w.]+)\s*,\s*[^\s)u]/,
].map((r) => r.source).join('|'));
/** Start of a named function or constant, up to its body */
const DECLARATION = /^(?:async )?function\*? (\w+)\s*\(|^(?:const|let) (\w+) = /gm;

/** Source without comment lines and without comments at the end of a line. @param {string} code @returns {string} */
const withoutComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|[\s;{}),])\/\/[^\n'"`]*$/gm, '$1');

/** Position behind the parenthesis that closes the one at `open` (strings are skipped). @param {string} code @param {number} open @returns {number} */
function behindParen(code, open) {
  let depth = 0;
  const token = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|[()]/g;
  token.lastIndex = open;
  for (let m = token.exec(code); m; m = token.exec(code)) {
    if (m[0] === '(') depth++;
    if (m[0] === ')' && --depth === 0) return m.index + 1;
  }
  return code.length;
}

/** A lock around an arrow with a block that hands nothing back: the button is free again before the request ends */
const BLOCK_ARROW = /^(?:locked(?:Click|Submit)\(|withBusy\([\w.]+,\s*)(?:\([\w, ]*\)|\w+)\s*=>\s*\{/;

/** Does this locked call let go at once? @param {string} call @returns {boolean} */
const letsGo = (call) => BLOCK_ARROW.test(call) && !/\bawait\b|\breturn\b(?!\s*;)/.test(call);

/** The text without the arguments of these calls. @param {string} text @param {RegExp} [locks] @returns {string} */
function unlockedPart(text, locks = LOCKS) {
  let out = '', from = 0;
  for (const m of text.matchAll(locks)) {
    if (m.index < from) continue;
    const end = behindParen(text, m.index + m[0].length - 1);
    if (locks === LOCKS && letsGo(text.slice(m.index, end))) continue;
    out += text.slice(from, m.index);
    from = end;
  }
  return out + text.slice(from);
}

/** Top-level declarations of one file, each with its text up to the next one. @param {string} code @returns {[string, string][]} */
function declarations(code) {
  const starts = [...code.matchAll(DECLARATION)];
  return starts.map((m) => {
    const end = code.indexOf('\n}', m.index), oneLine = code.indexOf('\n', m.index);
    const first = code.slice(m.index, oneLine);
    const whole = /[{[(]\s*$/.test(first) ? code.slice(m.index, end < 0 ? code.length : end + 2) : first;
    return [m[1] || m[2], whole];
  });
}

/** Names of all functions that send something, over any number of steps. @param {[string, string][]} all @returns {Set<string>} */
function sendingNames(all) {
  const bodies = all.map(([name, text]) => /** @type {[string, string]} */ ([name, unlockedPart(text.slice(text.indexOf(name) + name.length), LATER)]));
  const found = new Set(bodies.filter(([, body]) => POSTS.test(body)).map(([name]) => name));
  for (let before = -1; before !== found.size;) {
    before = found.size;
    const named = mentions(found);
    for (const [name, body] of bodies) if (!found.has(name) && named.test(body)) found.add(name);
  }
  return found;
}

/** Pattern for "the text names one of these functions" (not as a property or a key). @param {Set<string>} names @returns {RegExp} */
const mentions = (names) => new RegExp(`(?<![.\\w'"\`#-])(?:${[...names].join('|') || '(?!)'})(?![\\w'":-])`);

/** Parameters under which a function hands its caller's request to its buttons */
const HANDED = /\b(?:send|save|remove)\b/g;

/** Local arrow functions of a text: name and what runs at once in them. @param {string} text @returns {[string, string][]} */
const localArrows = (text) => [...text.matchAll(/\n( +)(?:const|let) (\w+) = (?:async )?(?:\([^\n]*?\)|\w+) =>/g)].map((m) => {
  const line = text.indexOf('\n', m.index + 1), first = text.slice(m.index, line);
  const stop = first.trimEnd().endsWith(';') ? line : text.indexOf(`\n${m[1]}}`, line);
  return [m[2], unlockedPart(text.slice(m.index + m[0].length, stop < 0 ? text.length : stop), LATER)];
});

/**
 * What a handler can reach by a name that only its own function knows: local functions that send (over any number of steps) and handed-in requests.
 * @param {string} code file
 * @param {number} at position of the handler
 * @param {(text: string) => boolean} sends does this text send?
 * @returns {Set<string>}
 */
function localSenders(code, at, sends) {
  const start = Math.max(...[...code.slice(0, at).matchAll(DECLARATION)].map((m) => m.index), 0);
  const end = code.indexOf('\n}', start), text = code.slice(start, end < at ? code.length : end);
  const found = new Set((/^[^\n]*?\(([^\n]*)\)/.exec(text)?.[1] || '').match(HANDED) || []);
  const locals = localArrows(text);
  for (let before = -1; before !== found.size;) {
    before = found.size;
    for (const [name, body] of locals) if (sends(body) || mentions(found).test(body)) found.add(name);
  }
  return found;
}

/**
 * Every click handler of a file: where it is bound and its source.
 * @param {string} file
 * @param {string} code
 * @returns {{ key: string, handler: string, site: string, at: number }[]}
 */
function clickHandlers(file, code) {
  /** 1-based line of a position */
  const lineOf = (/** @type {number} */ at) => code.slice(0, at).split('\n').length;
  return [...code.matchAll(/([^\n]*?)\.addEventListener\(\s*'(?:click|submit)'\s*,|([^\n]*?)\.onclick\s*=/g)].map((m) => {
    const at = m.index + m[0].length;
    const open = code.lastIndexOf('(', at - 1);
    const handler = m[0].endsWith('=') ? code.slice(at, code.indexOf('\n', at)) : code.slice(at, behindParen(code, open) - 1);
    const target = (m[1] ?? m[2]).trim();
    const id = /(?:\$\$?|buttonEl|inputEl|getElementById)\(\s*'([^']+)'/.exec(target)?.[1] ?? /(\w+)\??$/.exec(target)?.[1] ?? target.slice(-30);
    const bound = m.index + m[0].search(/\.(?:addEventListener|onclick)/);
    return { key: `${path.basename(file)} ${id}`, handler: handler.trim(), site: `${path.basename(file)}:${lineOf(bound)}`, at: m.index };
  });
}

/**
 * The click handlers of a public folder that send something.
 * @param {string} folder
 * @returns {{ key: string, site: string, locked: boolean }[]} site: file and line of the binding; locked: nothing is sent outside a locked call
 */
export function sendingClicks(folder) {
  const files = fs.readdirSync(folder).filter((n) => n.endsWith('.js')).map((n) => path.join(folder, n));
  const sources = files.map((f) => /** @type {[string, string]} */ ([f, withoutComments(fs.readFileSync(f, 'utf8'))]));
  const all = sources.flatMap(([, code]) => declarations(code));
  const open = sendingNames(all), anyway = sendingNames(all.map(([n, t]) => [n, t.replace(LOCKS, 'unlocked(')]));
  const handlers = sources.flatMap(([file, code]) => clickHandlers(file, code).map((c) => ({ ...c, code })));
  return handlers.flatMap(({ key, handler, site, at, code }) => {
    /** Does this text send, given the functions that do? */
    const sends = (/** @type {string} */ text, /** @type {Set<string>} */ names) => POSTS.test(text) || mentions(names).test(text);
    /** The names of the page and those only the handler's own function knows. */
    const known = (/** @type {Set<string>} */ names) => new Set([...names, ...localSenders(code, at, (text) => sends(text, names))]);
    if (!sends(handler.replace(LOCKS, 'unlocked('), known(anyway))) return [];
    return [{ key, handler, site, locked: !sends(unlockedPart(handler), known(open)) }];
  });
}
