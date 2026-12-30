// Why does the camera on port 322 deliver no image? ffmpeg only sees the end of the connection to the local broker and reports
// "Invalid data found when processing input". The real reason is known to the broker (lib/http/tls-broker.js: connection, TLS, closing)
// and to the RTSP login (lib/auth/rtsp-login.js: status lines of the printer). Both record their observations here; reasonDetermine
// turns them into a German message with the next step. None of it contains the access code: only the method,
// the status line and the names of the header fields are kept, never their values.

/** Number of lines in the flow (the rest is discarded) */
const LINES_MAX = 60;
/** Longest part of the status line (the printer's explanation) */
const STATUS_TEXT_MAX = 40;
/** From this status code on, the answer is no longer a success message */
const STATUS_ERROR_FROM = 300;
/** Status code: login required */
const STATUS_LOGIN = 401;
/** Status codes: stream not found / session not free / service not available / from here on server errors */
const STATUS_NOT_FOUND = 404, STATUS_NO_SESSION = 453, STATUS_NOT_AVAILABLE = 503, STATUS_SERVER_ERROR = 500;
/** Status code: answer is fine */
const STATUS_OK = 200;
/** Error codes: peer not reachable (network, address) */
const UNREACHABLE = new Set(['EHOSTUNREACH', 'ENETUNREACH', 'EHOSTDOWN', 'ENOTFOUND', 'EAI_AGAIN']);
/** Error code the broker sets on silence (idle limit) */
export const IDLE_CODE = 'ERR_IDLE';

/**
 * @typedef {{ method: string, code: number, text: string, withLogin: boolean }} ErrorStatus
 * @typedef {{ lines: string[], answers: number, bytes: number, frames: number, lastMethod: string, errorStatus: ErrorStatus|null,
 *   noVideo: boolean, playOk: boolean }} Trace what the printer did at the RTSP level
 * @typedef {{ connected: boolean, closed: boolean, error: (Error & { code?: string })|null }} State what the broker saw at the printer
 *   (connected: TLS is established; closed: the printer ended the connection, not ffmpeg)
 * @typedef {{ kind: string, text: string }} Reason kind = short name for tests and log, text = message for humans
 */

/** Empty trace. @returns {Trace} */
export const newTrace = () => ({ lines: [], answers: 0, bytes: 0, frames: 0, lastMethod: '', errorStatus: null, noVideo: false, playOk: false });

/** Empty state of the broker. @returns {State} */
export const newState = () => ({ connected: false, closed: false, error: null });

/**
 * Names of the header fields of a message (no values, only harmless characters).
 * @param {string} head
 * @returns {string}
 */
function headNames(head) {
  const names = head.split('\r\n').slice(1).filter((z) => z.includes(':')).map((z) => z.slice(0, z.indexOf(':')).trim());
  return names.filter((n) => /^[\w-]{1,40}$/.test(n)).join(',');
}

/**
 * Remember a line (at most LINES_MAX).
 * @param {Trace} trace
 * @param {string} line
 * @returns {void}
 */
function lineRemember(trace, line) { if (trace.lines.length < LINES_MAX) trace.lines.push(line); }

/**
 * Record a request to the printer: method and names of the header fields, never values (not even that of Authorization).
 * @param {Trace} trace
 * @param {string} head sent head (with Authorization, if logged in)
 * @returns {void}
 */
export function traceRequest(trace, head) {
  trace.lastMethod = (/^([A-Z_]{3,20}) /.exec(head) || [])[1] || '?';
  lineRemember(trace, `an Drucker: ${trace.lastMethod} (${headNames(head)})`);
}

/**
 * Record the answer of the printer.
 * @param {Trace} trace
 * @param {{ head: string, body: string, method: string, delivered: boolean, withLogin: boolean }} a
 *   delivered: goes to ffmpeg (otherwise the broker answers the 401 itself); withLogin: the request went out with Authorization
 * @returns {void}
 */
export function traceAnswer(trace, a) {
  trace.answers++;
  const m = /^RTSP\/1\.0 (\d{3})[ \t]*([^\r\n]*)/.exec(a.head), code = m ? Number(m[1]) : 0, text = m ? m[2].replace(/[^\w .-]/g, '').slice(0, STATUS_TEXT_MAX) : '';
  lineRemember(trace, `vom Drucker: ${code || 'keine Statuszeile'} ${text} (${headNames(a.head)})${a.delivered ? '' : ' beantwortet der Vermittler'}`);
  if (a.delivered && (!m || code >= STATUS_ERROR_FROM)) trace.errorStatus ??= { method: a.method, code, text, withLogin: a.withLogin };
  if (code === STATUS_OK && a.method === 'DESCRIBE' && !/^m=video\b/m.test(a.body)) trace.noVideo = true;
  if (code === STATUS_OK && a.method === 'PLAY') trace.playOk = true;
}

/** Short text for humans about the method of the last request. @param {Trace} trace @returns {string} */
const to = (trace) => (trace.lastMethod && trace.lastMethod !== '?' ? ` nach ${trace.lastMethod}` : '');

/** Messages by kind. Each names what is going on and the next step. No dash, no address, never the access code. */
const TEXTS = /** @type {Record<string, (trace: Trace, s: ErrorStatus|null) => string>} */ ({
  refused: () => 'Drucker lehnt die Kamera-Verbindung ab (Port 322). Prüfe am Drucker, ob LAN-Liveview eingeschaltet ist.',
  unreachable: () => 'Drucker ist für die Kamera nicht erreichbar (Port 322). Prüfe, ob er eingeschaltet ist und im selben Netz hängt.',
  timeout: () => 'Drucker antwortet auf Port 322 nicht rechtzeitig. Prüfe Strom, WLAN und die IP-Adresse des Druckers.',
  tls: () => 'Die gesicherte Verbindung zur Kamera (Port 322) kommt nicht zustande. Starte den Drucker neu und prüfe seine Firmware.',
  hangup: () => 'Drucker beendet die Verbindung ohne Antwort. Oft schaut gerade ein anderes Programm auf die Kamera oder der Drucker braucht einen Neustart.',
  silent: () => 'Drucker nimmt die Verbindung an, antwortet aber nicht auf die Kamera-Anfrage. Schließe andere Programme mit Kamerabild oder starte den Drucker neu.',
  aborted: (trace) => `Drucker beendet den Kamera-Ablauf${to(trace)}. Schließe andere Programme mit Kamerabild oder starte den Drucker neu.`,
  bad_data: () => 'Drucker sendet Kamera-Daten, die die App nicht lesen kann. Starte den Drucker neu und prüfe seine Firmware.',
  code: () => 'Zugangscode falsch: Vergleiche den Code am Druckerdisplay.',
  unsupported_login: () => 'Drucker verlangt eine Anmeldung, die die App nicht beherrscht. Melde Druckermodell und Firmware, damit das ergänzt werden kann.',
  no_path: (_s, st) => `Drucker kennt den Kamera-Stream nicht (Status ${st?.code}). Prüfe das eingestellte Modell und die Firmware: A1, A1 mini, P1P und P1S nutzen Port 6000.`,
  busy: (_s, st) => `Drucker hat keine freie Kamera-Sitzung (Status ${st?.code}). Schließe andere Programme mit Kamerabild, etwa Bambu Studio oder die Handy-App.`,
  printer_error: (_s, st) => `Drucker meldet einen Fehler bei der Kamera (Status ${st?.code}). Starte den Drucker neu.`,
  status: (_s, st) => `Drucker lehnt die Kamera-Anfrage ab (Status ${st?.code}${st?.method ? ` bei ${st.method}` : ''}). Starte den Drucker neu.`,
  no_sdp: () => 'Drucker antwortet, beschreibt aber keinen Videostrom. Prüfe, ob LAN-Liveview eingeschaltet ist, und starte den Drucker neu.',
  slow: () => 'Die Kamera antwortet, schickt ihr Bild aber zu langsam. Schließe andere Programme mit Kamerabild, prüfe das WLAN am Drucker oder starte ihn neu.',
  no_stream: () => 'Drucker bestätigt den Kamerastart, sendet aber kein Bild. Schließe andere Programme mit Kamerabild oder starte den Drucker neu.',
});

/**
 * Build a reason.
 * @param {string} kind key in TEXTS
 * @param {Trace} trace
 * @param {ErrorStatus|null} [status]
 * @returns {Reason}
 */
const reason = (kind, trace, status = null) => ({ kind, text: TEXTS[kind](trace, status) });

/**
 * Reason from the error at the printer (connection, TLS, silence, unreadable data).
 * @param {State} z
 * @param {Trace} trace
 * @returns {Reason|null}
 */
function outConnection(z, trace) {
  const f = z.error, code = f?.code || '';
  if (!f) return null;
  if (/^RTSP:/.test(f.message)) return reason('bad_data', trace);
  if (code === 'ECONNREFUSED') return reason('refused', trace);
  if (code === IDLE_CODE) return reason(z.connected ? 'silent' : 'timeout', trace);
  if (code === 'ETIMEDOUT') return reason('timeout', trace);
  if (UNREACHABLE.has(code)) return reason('unreachable', trace);
  return reason(z.connected ? (trace.answers ? 'aborted' : 'hangup') : 'tls', trace);
}

/**
 * Reason from the answer of the printer (status line, SDP).
 * @param {Trace} trace
 * @returns {Reason|null}
 */
function outAnswer(trace) {
  const s = trace.errorStatus;
  if (!s) return trace.noVideo ? reason('no_sdp', trace) : null;
  if (s.code === 0) return reason('bad_data', trace);
  if (s.code === STATUS_LOGIN) return reason(s.withLogin ? 'code' : 'unsupported_login', trace, s);
  if (s.code === STATUS_NOT_FOUND) return reason('no_path', trace, s);
  if (s.code === STATUS_NO_SESSION || s.code === STATUS_NOT_AVAILABLE) return reason('busy', trace, s);
  return reason(s.code >= STATUS_SERVER_ERROR ? 'printer_error' : 'status', trace, s);
}

/**
 * Reason from the end of the connection without an error message (printer closes quietly, no stream).
 * @param {State} z
 * @param {Trace} trace
 * @returns {Reason|null}
 */
function outEnd(z, trace) {
  if (trace.playOk && trace.frames === 0) return reason('no_stream', trace);
  if (z.closed) return reason(trace.answers ? 'aborted' : 'hangup', trace);
  return z.connected && !trace.answers ? reason('silent', trace) : null;
}

/**
 * Determine the real reason when ffmpeg got no image. The caller handles certificate errors beforehand.
 * @param {State} z observation of the broker
 * @param {Trace} trace observation of the RTSP login
 * @returns {Reason|null} null = nothing clear, then the message from ffmpeg applies
 */
export function reasonDetermine(z, trace) {
  return outConnection(z, trace) || outAnswer(trace) || outEnd(z, trace);
}

/** The printer answers and sends data, but the time limit came before a complete image. @param {Trace} trace @returns {Reason} */
export const reasonSlow = (trace) => reason('slow', trace);

/**
 * Flow as one log line (for diagnosis): what went to the printer, what came back, how it ended.
 * @param {State} z
 * @param {Trace} trace
 * @returns {string}
 */
export function flowText(z, trace) {
  const f = z.error, kind = f && (f.code || (/^RTSP:/.test(f.message) ? f.message : 'ohne Code'));
  const end = [z.connected ? 'TLS steht' : 'TLS nicht aufgebaut', z.closed ? 'Drucker hat geschlossen' : '', f ? `Fehler ${kind}` : '',
    `${trace.bytes} Byte vom Drucker`, `${trace.frames} Datenrahmen`].filter(Boolean).join(', ');
  return `RTSP-Ablauf: ${[...trace.lines, end].join(' | ')}`;
}
