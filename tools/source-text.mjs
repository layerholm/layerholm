// What both name checks read from a source file (tools/comment-names.mjs, tools/doc-names.mjs): the code without its comments, the comments, and what
// Markdown writes in backticks.

const SLASH_COMMENTS = /\.(js|mjs|css|cpp|h|ino)$/;
const HASH_COMMENTS = /\.(sh|ps1|py|ya?ml)$|Dockerfile|Caddyfile/;

/**
 * Split one file into code and comments, line by line.
 * @param {string} file tracked file
 * @param {string} text content
 * @returns {{ code: string[], comments: { line: number, text: string }[] }}
 */
export function split(file, text) {
  const slash = SLASH_COMMENTS.test(file), hash = HASH_COMMENTS.test(file);
  const code = [], comments = [];
  let open = false;
  for (const [i, line] of text.replace(/\r/g, '').split('\n').entries()) {
    const part = slash ? slashParts(line, open) : hash ? hashParts(line) : { code: line, comment: '', open: false };
    open = part.open;
    code.push(part.code);
    if (part.comment.trim()) comments.push({ line: i + 1, text: part.comment });
  }
  return { code, comments };
}

/**
 * Code and comment of a line of a file with hash comments.
 * @param {string} line
 * @returns {{ code: string, comment: string, open: boolean }}
 */
function hashParts(line) {
  const m = line.match(/(^|\s)#(?!!).*$/);
  return m ? { code: line.slice(0, m.index), comment: m[0], open: false } : { code: line, comment: '', open: false };
}

/**
 * Code and comment of a line of a file with slash comments.
 * @param {string} line
 * @param {boolean} open inside a block comment
 * @returns {{ code: string, comment: string, open: boolean }}
 */
function slashParts(line, open) {
  if (open) {
    const end = line.indexOf('*/');
    if (end < 0) return { code: '', comment: line, open: true };
    const rest = slashParts(line.slice(end + 2), false);
    return { code: rest.code, comment: `${line.slice(0, end)} ${rest.comment}`, open: rest.open };
  }
  const start = line.match(/(^|[\s;{}(),=])(\/\/|\/\*)/);
  if (!start) return { code: line, comment: '', open: false };
  const at = start.index + start[1].length;
  if (start[2] === '//') return { code: line.slice(0, at), comment: line.slice(at), open: false };
  const rest = slashParts(line.slice(at + 2), true);
  return { code: line.slice(0, at) + rest.code, comment: rest.comment, open: rest.open };
}

/**
 * What stands in backticks, with its place.
 * @param {string} file
 * @param {string} text Markdown
 * @param {RegExp|null} [skip] lines that are not asked
 * @returns {{ place: string, text: string }[]}
 */
export function backticked(file, text, skip = null) {
  return text.split('\n').flatMap((line, i) => (skip?.test(line) ? [] : [...line.matchAll(/`([^`\n]+)`/g)].map((m) => ({ place: `${file}:${i + 1}`, text: m[1] }))));
}
