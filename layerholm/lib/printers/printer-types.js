// Printer types ("type / interface" per printer, column printers.iface) – the one list with everything that applies per type.
// Derived from it (no longer maintained by hand):
//   lib/printers/adapters/index.js  IFACES (name, port; plus the connection per type), missingText
//   lib/printers/print-send.js               SEND_IFACES (which types get files directly, file extensions, port)
//   lib/printers/print-control.js            controlCaps (live control), port of the control commands
//   lib/core/diagnosis.js                HTTP connections (listener at the base URL), kind of secret
//   lib/printers/printer-connections.js     default model, feature switch of the type
//   lib/core/schedule.js                send_ext per printer of the queue (the browser uses it to check the file type)
//   lib/printers/discover.js, connections   default ports
// What only the browser needs (labels, placeholders, hints: public/printer-drawings.js DRAWING_IFACES,
// public/settings.js, public/settings-events.js), is compared with this
// list. A new type: enter it here, connection in lib/printers/adapters/, then the test shows what is still missing.
// Properties per type:
//   name           display name (diagnosis, messages)
//   port           default port of the connection
//   missing        hint what still has to be entered for the connection
//   defaultModel   model (drawing) if none is chosen
//   http           connection via HTTP (printers/adapters/common.js)
//   secret         kind of the field "code" (diagnosis blacks it out accordingly); with a user (fields.user) it is a password
//   fields         which fields the setup shows: serial, user, code
//   send           file directly to the printer (lib/printers/print-send.js): { name, extensions } – null = cannot do that
//                  (Bambu Lab has its own way: lib/printers/bambu-send.js, function "bambu_send")
//   files          when the printer hands out the print file: 'always' (also after the print), 'running' (only while it prints), null = never
//   controls       live control (lib/printers/print-control.js): allowed actions – [] = cannot do that
//   feature        feature switch without which the type cannot be newly chosen (null = always)

/** Bambu Lab: MQTT over TLS */
const PORT_BAMBU_MQTT = 8883;
/** Klipper: Moonraker-API */
const PORT_MOONRAKER = 7125;
/** Web interface without port information (OctoPrint, PrusaLink) */
const PORT_HTTP = 80;
/** Creality K1/K2: WebSocket of the original firmware */
const PORT_CREALITY_WS = 9999;
/** Raise3D Pro2: local Remote Access API */
const PORT_RAISE3D = 10800;
/** Elegoo Centauri Carbon: WebSocket of the local protocol SDCP */
const PORT_ELEGOO = 3030;
/** Flashforge Adventurer 5M / AD5X: local HTTP interface */
const PORT_FLASHFORGE = 8898;
/** All control actions (pause, resume, cancel, heat nozzle and bed) */
const CONTROL_FULL = Object.freeze(['pause', 'resume', 'stop', 'nozzle', 'bed']);
/** Control without heating */
const CONTROL_WITHOUT_HEAT = Object.freeze(['pause', 'resume', 'stop']);
/** Type cannot do that (control) */
const NO_CONTROL = Object.freeze([]);
/** Setup fields: address and code */
const FIELDS_CODE = Object.freeze({ serial: false, user: false, code: true });

export const PRINTER_TYPES = Object.freeze({
  bambu: Object.freeze({ files: 'always', name: 'Bambu Lab (LAN)', port: PORT_BAMBU_MQTT, missing: 'IP, Seriennummer und Zugangscode eintragen', defaultModel: 'H2C', http: false,
    secret: 'ZUGANGSCODE', fields: Object.freeze({ serial: true, user: false, code: true }), send: null, controls: CONTROL_FULL, feature: null }),
  moonraker: Object.freeze({ files: 'always', name: 'Klipper (Moonraker)', port: PORT_MOONRAKER, missing: 'Adresse eintragen', defaultModel: 'COREXY', http: true,
    secret: 'API_KEY', fields: FIELDS_CODE, send: Object.freeze({ name: 'Klipper', extensions: ['.gcode'] }), controls: CONTROL_FULL, feature: null }),
  octoprint: Object.freeze({ files: 'always', name: 'OctoPrint', port: PORT_HTTP, missing: 'Adresse und API-Key eintragen', defaultModel: 'COREXY', http: true,
    secret: 'API_KEY', fields: FIELDS_CODE, send: Object.freeze({ name: 'OctoPrint', extensions: ['.gcode'] }), controls: CONTROL_FULL, feature: null }),
  prusalink: Object.freeze({ files: 'running', name: 'PrusaLink', port: PORT_HTTP, missing: 'Adresse und Passwort eintragen', defaultModel: 'COREXY', http: true,
    secret: 'API_KEY', fields: Object.freeze({ serial: false, user: true, code: true }),
    send: Object.freeze({ name: 'PrusaLink', extensions: ['.gcode', '.bgcode'] }), controls: CONTROL_WITHOUT_HEAT, feature: null }),
  creality: Object.freeze({ files: null, name: 'Creality K1/K2 (ohne Root)', port: PORT_CREALITY_WS, missing: 'IP-Adresse eintragen', defaultModel: 'COREXY', http: false,
    secret: 'API_KEY', fields: Object.freeze({ serial: false, user: false, code: false }), send: null, controls: NO_CONTROL,
    feature: 'creality' }),
  raise3d: Object.freeze({ files: null, name: 'Raise3D Pro2 (lokal, nur lesen)', port: PORT_RAISE3D, missing: 'Adresse und Zugriffspasswort eintragen', defaultModel: 'PRO2',
    http: true,
    secret: 'PASSWORT', fields: FIELDS_CODE, send: null, controls: NO_CONTROL, feature: 'raise3d' }),
  elegoo: Object.freeze({ files: null, name: 'Elegoo Centauri Carbon (nur lesen, Beta)', port: PORT_ELEGOO, missing: 'IP-Adresse eintragen', defaultModel: 'CC',
    http: false, secret: 'API_KEY', fields: Object.freeze({ serial: false, user: false, code: false }), send: null, controls: NO_CONTROL, feature: 'elegoo' }),
  flashforge: Object.freeze({ files: null, name: 'Flashforge Adventurer 5M / AD5X (nur lesen, Beta)', port: PORT_FLASHFORGE,
    missing: 'IP-Adresse, Seriennummer und Zugangscode eintragen', defaultModel: 'AD5M', http: false, secret: 'ZUGANGSCODE',
    fields: Object.freeze({ serial: true, user: false, code: true }), send: null, controls: NO_CONTROL, feature: 'flashforge', serialInLogin: true }),
});

// Models (drawing in the live view): Bambu Lab and generic designs for other manufacturers – in the browser with name
// and design in public/printer-drawings.js (DRAWING_MODELS; the test compares both)
export const PRINTER_MODELS = Object.freeze(['A1M', 'A1', 'A2L', 'P1P', 'P1S', 'P2S', 'X1C', 'X1E', 'X2D', 'H2S', 'H2D', 'H2C', 'H3C', 'P3C',
  'MK4', 'MK3', 'MINI', 'XL', 'CORE1', 'VORON', 'K1', 'K2', 'K2PLUS', 'K2PRO', 'U1', 'PRO2', 'PRO2PLUS', 'CC', 'AD5M', 'AD5X', 'ENDER', 'COREXY', 'SLINGER', 'BOX']);

/** Added to every "not reachable" of a printer: what to look at next */
export const PRINTER_UNREACHABLE_HINT = 'Ist er eingeschaltet und im selben Netz? Prüfe auch die IP-Adresse am Drucker.';

/** Visible names of the connection fields a type needs, in the order of the form */
const NEEDED_FIELDS = Object.freeze({ bambu: { ip: 'IP-Adresse', serial: 'Seriennummer', code: 'Zugangscode' }, moonraker: { ip: 'Adresse' },
  octoprint: { ip: 'Adresse', code: 'API-Key' }, prusalink: { ip: 'Adresse', code: 'Passwort' }, creality: { ip: 'IP-Adresse' },
  raise3d: { ip: 'Adresse', code: 'Zugriffspasswort' }, elegoo: { ip: 'IP-Adresse' },
  flashforge: { ip: 'IP-Adresse', serial: 'Seriennummer', code: 'Zugangscode' } });

/**
 * Sentence naming exactly the fields that are still empty, so nobody has to guess.
 * @param {string} iface printer type
 * @param {Record<string, any>} cfg connection settings
 * @returns {string} '' if nothing is missing
 */
export function missingFields(iface, cfg) {
  const needed = NEEDED_FIELDS[/** @type {keyof typeof NEEDED_FIELDS} */ (iface)] || NEEDED_FIELDS.bambu;
  const open = Object.entries(needed).filter(([field]) => !cfg[field]).map(([, label]) => label);
  if (!open.length) return '';
  const names = open.length > 1 ? `${open.slice(0, -1).join(', ')} und ${open[open.length - 1]}` : open[0];
  return `${open.length > 1 ? 'Es fehlen noch' : 'Es fehlt noch'}: ${names}`;
}

/**
 * Entry of a printer type; unknown gives null (never an exception).
 * @param {string|null|undefined} iface identifier (printers.iface)
 * @returns {typeof PRINTER_TYPES[keyof typeof PRINTER_TYPES]|null}
 */
export const printerType = (iface) => (iface && Object.hasOwn(PRINTER_TYPES, iface) ? PRINTER_TYPES[/** @type {keyof typeof PRINTER_TYPES} */ (iface)] : null);

/**
 * Can the app get the print file from a printer of this type?
 * @param {string|null|undefined} iface identifier
 * @param {boolean} running is the print still running?
 * @returns {boolean}
 */
export const handsOutFile = (iface, running) => {
  const files = printerType(iface)?.files;
  return files === 'always' || (files === 'running' && running);
};

/**
 * Identifiers of all types that fulfil a property.
 * @param {(typ: typeof PRINTER_TYPES[keyof typeof PRINTER_TYPES]) => boolean} condition check per type
 * @returns {string[]} identifiers in the order of the list
 */
export const printerTypesWith = (condition) => Object.entries(PRINTER_TYPES).filter(([, type]) => condition(type)).map(([id]) => id);

// serialInLogin: the serial number sits in the column "login". A version before this type takes such a row for a Bambu printer;
// without a value in "serial" it counts as not set up: no connection, no access code sent, no search for it in the network.
/**
 * Row of the table printers with the serial number in `serial`, wherever the type keeps it.
 * @param {Record<string, any>} row
 * @returns {Record<string, any>}
 */
export const serialRow = (row) => (/** @type {any} */ (printerType(row.iface))?.serialInLogin ? { ...row, serial: row.login, login: null } : row);

/**
 * Columns to write: moves a serial number to "login" if the type keeps it there.
 * @param {string} iface
 * @param {Record<string, any>} sets column → value, gets changed
 * @returns {void}
 */
export function keepSerialApart(iface, sets) {
  if (!(/** @type {any} */ (printerType(iface))?.serialInLogin)) return;
  delete sets.login;
  if ('serial' in sets) sets.login = sets.serial || null;
  sets.serial = null;
}

/**
 * File extensions a type accepts directly (lower case); empty = sending does not work for this type.
 * @param {string|null|undefined} iface identifier
 * @returns {string[]}
 */
export const sendSuffixes = (iface) => [...(printerType(iface)?.send?.extensions || [])];

/**
 * Does the file name match the extensions of the type (case-insensitive)?
 * @param {string|null|undefined} iface identifier
 * @param {string} name file name
 * @returns {boolean}
 */
export const suffixFits = (iface, name) => sendSuffixes(iface).some((e) => String(name || '').toLowerCase().endsWith(e));

/** Names of the types that receive files directly, as an enumeration ("Klipper, OctoPrint und PrusaLink"). @returns {string} */
export function sendTypesText() {
  const names = Object.values(PRINTER_TYPES).filter((t) => t.send).map((t) => /** @type {{ name: string }} */ (t.send).name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names.join('');
}
