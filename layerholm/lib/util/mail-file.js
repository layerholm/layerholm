// Mail files (.txt, .msg, .eml) -> text in the format of the order-mail store:
//   sender line: name <address>
//   subject line: ...
//   date line: 1.5.2026, 18:02:11
//   (blank line)
//   text
// The shop parsers read sender, subject and date from these header lines.
import { TZ } from './util.js';

/**
 * Parts of a mail for compose().
 * @typedef {{ from?: string, email?: string, subject?: string, date?: Date|null, body?: string }} MailParts
 */
/**
 * Part of a MIME message: header lines (lowercase names) and raw content.
 * @typedef {{ headers: Record<string, string>, body: string }} MimePart
 */

/** Roughly convert HTML to readable text (line breaks at block ends, spacing between table cells, common entities). @param {string} h @returns {string} */
const htmlToText = (h) => h
  .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
  .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, '\n')
  .replace(/<td[^>]*>/gi, '  ')
  .replace(/<[^<>]+>/g, '')
  .replace(/&([a-z]+\d*);/gi, (m, name) => NAMED_ENTITIES[name] ?? m)
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
/**
 * Named HTML characters that occur in order mails. "&times;" used to be missing: shop templates write "PLA &times; 2",
 * the parsers expect " × " – the item then silently disappeared. One pass for all, so that "&amp;times;" is not converted
 * twice.
 * @type {Record<string, string>}
 */
const NAMED_ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', times: '×', ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', copy: '©', reg: '®', trade: '™',
  deg: '°', pound: '£', dollar: '$', minus: '−', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', shy: '',
};
/** Collapse whitespace and remove links (the parsers do not need them, they only bloat the text). @param {string} t @returns {string} */
const tidy = (t) => t.replace(/\r/g, '').replace(/<?https?:\/\/\S+>?/g, '').replace(/(?<![ \t ])[ \t ]+\n/g, '\n')
  .replace(/[ \t ]{3,}/g, '  ').replace(/\n{3,}/g, '\n\n').trim();
/**
 * Returns a German date with time (app time zone) or empty.
 * @param {Date|null|undefined} d
 * @returns {string} German date with time (app time zone) or empty
 */
const deDate = (d) => (d && !Number.isNaN(d.getTime()) ? d.toLocaleString('de-DE', { timeZone: TZ }) : '');

/** Text in the format of the order-mail store (sender, subject and date lines, blank line, text). @param {MailParts} parts @returns {string} */
function compose({ from, email, subject, date, body }) {
  const head = [`Von: ${from || ''}${email && email.includes('@') ? ` <${email}>` : ''}`, `Betreff: ${subject || ''}`,
    `Datum: ${deDate(date)}`, ''];
  return head.join('\n') + tidy(body || '');
}

// ---------- Outlook .msg (OLE/CFB) ----------
const CFB_HEADER_SIZE = 512;
const CFB_LAST_REGULAR_SECTOR = 0xfffffffa; // everything above: end of chain, free or special sectors
const CFB_NO_STREAM = 0xffffffff;
const CFB_HEADER_DIFAT_COUNT = 109;           // this many FAT sector numbers are stored directly in the header
const CFB_DIR_ENTRY_SIZE = 128;
const CFB_MAX_DIFAT_SECTORS = 10000;          // protection against endless loops in broken files
const CFB_MAX_CHAIN = 1e6;
/** Position in the header where the first 109 FAT sector numbers start (4 bytes each) */
const CFB_HEADER_DIFAT_OFFSET = 76;
/** Signature at the start of every OLE compound file (.msg, old .doc/.xls) */
const OLE_SIGNATURE = Buffer.from('d0cf11e0a1b11ae1', 'hex');
/**
 * Is this a real sector number?
 * @param {number} n sector number
 * @returns {boolean} true for real sectors (not end of chain/free/special sector)
 */
const isRegularSector = (n) => n < CFB_LAST_REGULAR_SECTOR;

/**
 * Header of the compound file: sector sizes, number of FAT sectors, start of directory, mini FAT and DIFAT.
 * @typedef {{ secSize: number, miniSize: number, nFat: number, dirStart: number, miniCutoff: number, miniFatStart: number, difatStart: number }} CfbHeader
 */

/**
 * Read the header of a compound file (fixed byte positions per [MS-CFB]; sector sizes stored as a power of two).
 * @param {Buffer} buf whole file
 * @returns {CfbHeader}
 */
function readCfbHeader(buf) {
  return {
    secSize: 1 << buf.readUInt16LE(30),
    miniSize: 1 << buf.readUInt16LE(32),
    nFat: buf.readUInt32LE(44),
    dirStart: buf.readUInt32LE(48),
    miniCutoff: buf.readUInt32LE(56),
    miniFatStart: buf.readUInt32LE(60),
    difatStart: buf.readUInt32LE(68),
  };
}

/**
 * Numbers of the FAT sectors: the first 109 in the header, more in a chain of DIFAT sectors.
 * @param {Buffer} buf whole file
 * @param {CfbHeader} header header
 * @param {(n: number) => Buffer} sector returns a sector
 * @returns {number[]}
 */
function fatSectorNumbers(buf, header, sector) {
  const { nFat, secSize } = header;
  const numbers = [];
  for (let i = 0; i < CFB_HEADER_DIFAT_COUNT && numbers.length < nFat; i++) numbers.push(buf.readUInt32LE(CFB_HEADER_DIFAT_OFFSET + i * 4));
  let difat = header.difatStart, guard = 0;
  while (numbers.length < nFat && isRegularSector(difat) && guard++ < CFB_MAX_DIFAT_SECTORS) {
    const difatSector = sector(difat);
    for (let i = 0; i < secSize / 4 - 1 && numbers.length < nFat; i++) numbers.push(difatSector.readUInt32LE(i * 4));
    difat = difatSector.readUInt32LE(secSize - 4); // last entry points to the next DIFAT sector
  }
  return numbers;
}

/**
 * Read a buffer as a list of 32-bit numbers.
 * @param {Buffer} buf data
 * @returns {number[]} all 32-bit numbers (little endian)
 */
const readUInt32List = (buf) => { const out = []; for (let i = 0; i + 4 <= buf.length; i += 4) out.push(buf.readUInt32LE(i)); return out; };

/**
 * Follows a sector chain (FAT or mini FAT) and concatenates the blocks.
 * @param {number} start first sector
 * @param {number[]} table FAT or mini FAT
 * @param {(n: number) => Buffer} blockAt returns a block
 * @returns {Buffer}
 */
function readChain(start, table, blockAt) {
  const out = [];
  let n = start, guard = 0;
  while (isRegularSector(n) && guard++ < CFB_MAX_CHAIN) { out.push(blockAt(n)); n = table[n]; }
  return Buffer.concat(out);
}

/**
 * Directory entry of a compound file.
 * @typedef {{ name: string, type: number, left: number, right: number, child: number, start: number, size: number }} CfbEntry
 */

/**
 * Read directory entries (128 bytes each; field positions per [MS-CFB], name UTF-16 with a terminating null).
 * @param {Buffer} dirBuf directory stream
 * @returns {CfbEntry[]}
 */
function readDirectoryEntries(dirBuf) {
  const dirs = [];
  for (let offset = 0; offset + CFB_DIR_ENTRY_SIZE <= dirBuf.length; offset += CFB_DIR_ENTRY_SIZE) {
    const nameLength = dirBuf.readUInt16LE(offset + 64);
    dirs.push({
      name: dirBuf.subarray(offset, offset + Math.max(0, nameLength - 2)).toString('utf16le'), type: dirBuf[offset + 66],
      left: dirBuf.readUInt32LE(offset + 68), right: dirBuf.readUInt32LE(offset + 72), child: dirBuf.readUInt32LE(offset + 76),
      start: dirBuf.readUInt32LE(offset + 116), size: dirBuf.readUInt32LE(offset + 120),
    });
  }
  return dirs;
}

/**
 * Top-level entries (red-black tree under root.child) by name; `seen` protects against cycles.
 * @param {CfbEntry[]} dirs all directory entries
 * @param {number} rootChild root of the tree
 * @returns {Map<string, CfbEntry>}
 */
function topLevelEntries(dirs, rootChild) {
  const top = new Map();
  const seen = new Set();
  /**
   * Collect node i and its left/right neighbours (recursively).
   * @param {number} i index in the directory
   * @returns {void}
   */
  const walk = (i) => {
    if (i >= dirs.length || i === CFB_NO_STREAM || seen.has(i)) return;
    seen.add(i);
    top.set(dirs[i].name, dirs[i]);
    walk(dirs[i].left);
    walk(dirs[i].right);
  };
  walk(rootChild);
  return top;
}

/**
 * Minimal reader for OLE compound files (Outlook .msg): only the top-level streams.
 * @param {Buffer} buf whole file
 * @returns {{ get: (name: string) => Buffer|null }}
 */
function readCfb(buf) {
  const header = readCfbHeader(buf);
  const { secSize, miniSize, miniCutoff, miniFatStart } = header;
  const sector = (n) => buf.subarray(CFB_HEADER_SIZE + n * secSize, CFB_HEADER_SIZE + (n + 1) * secSize);
  const fat = fatSectorNumbers(buf, header, sector).flatMap((fatSector) => readUInt32List(sector(fatSector)));
  const chain = (start) => readChain(start, fat, sector);
  const dirs = readDirectoryEntries(chain(header.dirStart));
  const root = dirs[0];
  const miniStream = chain(root.start);
  const miniFat = isRegularSector(miniFatStart) ? readUInt32List(chain(miniFatStart)) : [];
  const miniBlock = (n) => miniStream.subarray(n * miniSize, (n + 1) * miniSize);
  // small streams are in the mini stream (64-byte blocks), large ones directly in sectors
  const read = (entry) => (entry.size < miniCutoff ? readChain(entry.start, miniFat, miniBlock) : chain(entry.start)).subarray(0, entry.size);
  const top = topLevelEntries(dirs, root.child);
  return { get: (name) => (top.has(name) ? read(top.get(name)) : null) };
}

const MSG_DATE_TAGS = [0x0e060040, 0x00390040]; // delivery time or send time (PT_SYSTIME)
const FILETIME_TICKS_PER_MS = 10000n;
const FILETIME_EPOCH_OFFSET_MS = 11644473600000n; // 1601-01-01 to 1970-01-01
/** Header of the properties stream of the top level of a .msg (bytes) */
const MSG_PROPS_HEADER = 32;
/** Size of an entry in the properties stream: id (4), flags (4), value (8) */
const MSG_PROP_ENTRY = 16;
/** Position of the value within an entry */
const MSG_PROP_VALUE_OFFSET = 8;

/**
 * Date from the properties stream of the .msg (entries of 16 bytes from byte 32, time as FILETIME).
 * @param {Buffer|null} props properties stream
 * @returns {Date|null}
 */
function msgDate(props) {
  if (!props) return null;
  for (let offset = MSG_PROPS_HEADER; offset + MSG_PROP_ENTRY <= props.length; offset += MSG_PROP_ENTRY) {
    if (!MSG_DATE_TAGS.includes(props.readUInt32LE(offset))) continue;
    const fileTime = props.readBigUInt64LE(offset + MSG_PROP_VALUE_OFFSET);
    return new Date(Number(fileTime / FILETIME_TICKS_PER_MS - FILETIME_EPOCH_OFFSET_MS));
  }
  return null;
}

/**
 * Outlook .msg → store text. The numbers are MAPI properties (1000 text, 1013 HTML, 0C1A/0042 sender name,
 * 0C1F/0065 sender address, 0037 subject).
 * @param {Buffer} buf file content
 * @returns {string}
 */
function parseMsg(buf) {
  const cfb = readCfb(buf);
  /**
   * Text property (Unicode stream __substg1.0_<id>001F) without trailing nulls.
   * @param {string} id MAPI property (hex)
   * @returns {string} text or empty
   */
  const textProp = (id) => { const raw = cfb.get(`__substg1.0_${id}001F`); return raw ? raw.toString('utf16le').replace(/\0+$/, '') : ''; };
  const date = msgDate(cfb.get('__properties_version1.0'));
  let body = textProp('1000');
  if (!body.trim()) { const html = cfb.get('__substg1.0_10130102'); if (html) body = htmlToText(html.toString('utf8')); }
  return compose({
    from: textProp('0C1A') || textProp('0042'), email: textProp('0C1F') || textProp('0065'),
    subject: textProp('0037').replace(/(?<!\*)\*+SPAM\*+\s*/gi, '').trim(), date, body,
  });
}

// ---------- .eml (MIME) ----------
/**
 * Read bytes in the given character set; unknown character set → latin1 (never fails).
 * @param {Buffer} buf data
 * @param {string|null|undefined} charset character set from the header line
 * @returns {string}
 */
function decodeBytes(buf, charset) {
  const name = String(charset || 'utf-8').toLowerCase().replace(/^"|"$/g, '');
  try { return new TextDecoder(name === 'us-ascii' ? 'utf-8' : name).decode(buf); } catch { return buf.toString('latin1'); }
}

/**
 * Decode quoted-printable (soft line breaks "=" are dropped).
 * @param {string} s encoded text
 * @returns {Buffer}
 */
function decodeQP(s) {
  const bytes = [];
  const text = s.replace(/=\r?\n/g, '');
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '=' && /^[0-9A-F]{2}$/i.test(text.substr(i + 1, 2))) { bytes.push(parseInt(text.substr(i + 1, 2), 16)); i += 2; }
    else bytes.push(text.charCodeAt(i) & 0xff);
  }
  return Buffer.from(bytes);
}
/**
 * Decode a header line with "encoded words" (RFC 2047, =?charset?B|Q?…?=).
 * @param {string|null|undefined} s header line
 * @returns {string}
 */
const decodeWords = (s) => String(s || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, charset, encoding, encoded) => {
  const buf = encoding.toLowerCase() === 'b' ? Buffer.from(encoded, 'base64') : decodeQP(encoded.replace(/_/g, ' '));
  return decodeBytes(buf, charset);
});
/** Raw header text read as latin1: bytes above 127 are UTF-8 (senders that skip the =?…?= form); anything else stays. @param {string} value */
const rawHeader = (value) => {
  if (!/[\x80-\xff]/.test(value)) return value;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(value, 'latin1')); } catch { return value; /* not UTF-8: another encoding, kept as read */ }
};
/**
 * Split a MIME part into header lines and content (continuation lines are appended, for duplicate header lines the first wins).
 * @param {string} raw part as text
 * @returns {MimePart}
 */
function splitPart(raw) {
  const m = /\r?\n\r?\n/.exec(raw);
  const headRaw = m ? raw.slice(0, m.index) : raw;
  const body = m ? raw.slice(m.index + m[0].length) : '';
  /** @type {Record<string, string>} */
  const headers = {};
  for (const line of headRaw.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    if (!(key in headers)) headers[key] = rawHeader(line.slice(i + 1).trim());
  }
  return { headers, body };
}

/**
 * Parameter of a header line ("charset", "boundary" …), with or without quotation marks.
 * @param {string|undefined} header header line
 * @param {string} name parameter name
 * @returns {string|null}
 */
const param = (header, name) => {
  const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|[^;\\s]+)`, 'i').exec(header || '');
  return m ? (m[2] ?? m[1]) : null;
};
/**
 * Content of a MIME part as text (Base64/quoted-printable, character set from Content-Type).
 * @param {MimePart} part MIME part
 * @returns {string}
 */
function partText(part) {
  const encoding = (part.headers['content-transfer-encoding'] || '').toLowerCase();
  const charset = param(part.headers['content-type'], 'charset');
  let buf;
  if (encoding === 'base64') buf = Buffer.from(part.body.replace(/\s+/g, ''), 'base64');
  else if (encoding === 'quoted-printable') buf = decodeQP(part.body);
  else buf = Buffer.from(part.body, 'latin1');
  return decodeBytes(buf, charset);
}
/** protection against endlessly nested multipart parts */
const MAX_MIME_DEPTH = 8;
/**
 * Is the part an attachment (Content-Disposition: attachment)?
 * @param {MimePart} part
 * @returns {boolean} true if the part is an attachment
 */
const isAttachment = (part) => /attachment/i.test(part.headers['content-disposition'] || '');

/**
 * Search the parts of a multipart part one after another.
 * @param {MimePart} part
 * @param {{ plain?: string, html?: string }} out
 * @param {number} depth nesting depth (protection against endless nesting)
 * @returns {void}
 */
function findMultipartBodies(part, out, depth) {
  const boundary = param(part.headers['content-type'], 'boundary');
  if (!boundary) return;
  for (const chunk of part.body.split(`--${boundary}`).slice(1)) {
    if (chunk.startsWith('--')) break; // closing boundary
    findBodies(splitPart(chunk.replace(/^\r?\n/, '')), out, depth + 1);
  }
}
/**
 * Collect the first text part and the first HTML part (no attachments) into out.plain / out.html.
 * @param {MimePart} part MIME part
 * @param {{ plain?: string, html?: string }} out collector
 * @param {number} [depth] nesting depth
 * @returns {void}
 */
function findBodies(part, out, depth = 0) {
  const contentType = (part.headers['content-type'] || 'text/plain').toLowerCase();
  if (contentType.startsWith('multipart/') && depth < MAX_MIME_DEPTH) return findMultipartBodies(part, out, depth);
  if (contentType.startsWith('text/plain') && !isAttachment(part)) out.plain ??= partText(part);
  else if (contentType.startsWith('text/html') && !isAttachment(part)) out.html ??= partText(part);
}
/** a shorter text part counts as "almost empty" – then the HTML part is used (characters) */
const MIN_PLAIN_TEXT_CHARS = 40;
/**
 * .eml (MIME) → store text; text part preferred unless it is (almost) empty.
 * @param {Buffer} buf file content
 * @returns {string}
 */
function parseEml(buf) {
  const top = splitPart(buf.toString('latin1'));
  const out = {};
  findBodies(top, out);
  const fromRaw = decodeWords(top.headers.from || '');
  const emailMatch = /<([^<>]+)>/.exec(fromRaw);
  const from = fromRaw.replace(/<[^<>]*>/, '').replace(/"/g, '').trim() || (emailMatch ? emailMatch[1] : fromRaw);
  const body = out.plain && out.plain.trim().length > MIN_PLAIN_TEXT_CHARS ? out.plain : (out.html ? htmlToText(out.html) : out.plain || '');
  return compose({
    from, email: emailMatch ? emailMatch[1] : '', subject: decodeWords(top.headers.subject || ''),
    date: top.headers.date ? new Date(top.headers.date) : null, body,
  });
}

// ---------- Entry point ----------
/** typical header lines at the start of a mail file (recognises .eml even without an extension) */
const MAIL_HEADER_RE = /^(received|return-path|delivered-to|from|mime-version|x-[\w-]+|message-id|date):/im;
/** this many bytes from the start of the file are searched for header lines */
const MAIL_HEADER_SNIFF_BYTES = 400;
/**
 * Convert a mail file (.msg, .eml or text) into the text of the order-mail store; kind by extension or content.
 * @param {string} name file name
 * @param {Buffer} buf content
 * @returns {string}
 */
export function mailFileToText(name, buf) {
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.msg') || buf.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) return parseMsg(buf);
  if (lower.endsWith('.eml') || MAIL_HEADER_RE.test(buf.subarray(0, MAIL_HEADER_SNIFF_BYTES).toString('latin1'))) {
    if (!lower.endsWith('.txt')) return parseEml(buf);
  }
  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // remove the byte order mark at the start
  return text;
}
