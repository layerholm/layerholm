// Messages of Node, the system and the database are English and technical. Where a user reads them (log page, notifications, bot, answers of the
// server, stored states) they get a German sentence in front; the technical message stays behind it in brackets. A message that already
// stands in brackets has its German sentence and stays as it is.
// Entry: plainError, plainMessage.

const REFUSED = 'Die Gegenstelle lehnt die Verbindung ab';
const UNKNOWN_NAME = 'Den Namen der Gegenstelle kennt das Netz nicht';
const NO_ANSWER = 'Die Gegenstelle antwortet nicht';
const NO_WAY = 'Die Gegenstelle ist nicht erreichbar';
const CUT_OFF = 'Die Verbindung wurde getrennt';
const DENIED = 'Der Zugriff wurde verweigert';
/** System code -> sentence */
const BY_CODE = /** @type {Record<string, string>} */ ({
  ECONNREFUSED: REFUSED, ENOTFOUND: UNKNOWN_NAME, EAI_AGAIN: UNKNOWN_NAME, ETIMEDOUT: NO_ANSWER,
  EHOSTUNREACH: NO_WAY, ENETUNREACH: NO_WAY, EHOSTDOWN: NO_WAY, ECONNRESET: CUT_OFF, EPIPE: CUT_OFF, ECONNABORTED: CUT_OFF,
  ENOSPC: 'Der Speicher ist voll', EDQUOT: 'Das Speicherkontingent ist aufgebraucht', EACCES: DENIED, EPERM: DENIED,
  EROFS: 'Der Ordner ist nur lesbar', EIO: 'Der Datenträger meldet einen Fehler', ENOENT: 'Eine Datei oder ein Programm fehlt',
  EBUSY: 'Die Datei ist gerade belegt', EADDRINUSE: 'Der Port ist schon belegt', EMFILE: 'Zu viele Dateien sind offen',
});
/** The end of a technical message: the next sentence, a bracket, the end of the line */
const END = '(?=\\.\\s+[A-ZÄÖÜ]|\\.?$|[()\\n])';

/** Shapes of raw messages with their sentence; the first that fits counts. */
const RAW_SHAPES = /** @type {Array<[string, (m: RegExpExecArray) => string|undefined]>} */ ([
  [`(?:connect|getaddrinfo|read|write|send|listen|spawn(?: [^\\s()]+)?) (E[A-Z_]+)\\b[^()\\n]*?${END}`, (m) => BY_CODE[m[1]]],
  [`\\b(E[A-Z]{2,}): [a-z][^\\n]*?${END}`, (m) => BY_CODE[m[1]]],
  ['\\bfetch failed(?: \\((\\w+)[^()]*\\))?', (m) => BY_CODE[m[1]] || NO_WAY],
  ['(?:The|This) operation was aborted(?: due to timeout)?', () => NO_ANSWER],
  ['\\b(?:socket hang up|other side closed)', () => CUT_OFF],
  [`\\b(?:self[- ]signed certificate|unable to verify the first certificate|certificate has expired)[^()\\n]*?${END}`,
    () => 'Das Zertifikat der Gegenstelle wird nicht angenommen'],
  ['\\bdatabase is locked', () => 'Die Datenbank ist gerade belegt'],
  ['\\b(?:Unexpected (?:token|end of JSON|non-whitespace)|[^\\s]{1,80} is not valid JSON)[^\\n]*', () => 'Die Antwort oder Datei ist nicht lesbar'],
  [`\\b(?:Cannot read propert(?:y|ies) of|(?:TypeError|ReferenceError|RangeError): )[^\\n]*?${END}`, () => 'Programmfehler'],
]);
const SHAPES = RAW_SHAPES.map(([source, say]) => /** @type {const} */ ([new RegExp(source, 'm'), say]));

/**
 * Put a German sentence in front of a technical message. Texts without one stay as they are.
 * @param {unknown} text message or a whole line
 * @returns {string}
 */
export function plainError(text) {
  const line = String(text);
  for (const [shape, say] of SHAPES) {
    const hit = shape.exec(line);
    if (!hit) continue;
    const sentence = say(hit), before = line.slice(0, hit.index);
    // behind an open bracket the German sentence already stands in front; an unknown code says nothing new
    if (!sentence || before.lastIndexOf('(') > before.lastIndexOf(')')) return line;
    return `${before}${sentence} (${hit[0]})${line.slice(hit.index + hit[0].length)}`;
  }
  return line;
}

/**
 * The same for a notification: only its text is read by the user as a message.
 * @template {any} T
 * @param {T} msg
 * @returns {T}
 */
export function plainMessage(msg) {
  const given = /** @type {any} */ (msg);
  return typeof given?.text === 'string' ? { ...given, text: plainError(given.text) } : msg;
}
