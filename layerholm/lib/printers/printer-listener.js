// Listener for the diagnosis recording (lib/core/diagnosis.js): the places where the app reads the printers' answers
// already receives anyway pass them on here – HTTP responses (printers/adapters/common.js), Bambu MQTT
// (lib/printers/bambu.js) and the Creality WebSocket (via WebSocketImpl from lib/printers/printer-connections.js).
// READ ONLY: nothing is sent, changed or additionally queried here. Without a running recording
// every call is a single Map lookup. A listening error must never disturb the connection (see 'rawReport').
import { errorText } from '../util/util.js';

/**
  * Receiver of a recording: gets the source (path, MQTT topic, "websocket") and the received data.
 * @typedef {(source: string, data: unknown) => void} Listener
 */

/** @type {Map<string, Listener>} key (http:<base URL> or 'printer:<id>') → receiver; at most one per printer */
const LISTENER = new Map();

/** Key for HTTP connections (Moonraker, OctoPrint, PrusaLink): base URL as in common.js. @type {(base: string) => string} */
export const keyHttp = (base) => `http:${base}`;
/** Key for connections with their own link (Bambu, Creality): printer ID. @type {(pid: number|null|undefined) => string} */
export const keyPrinter = (pid) => `printer:${pid}`;

/**
  * Register a receiver; returns the unregister function.
 * @param {string} key
 * @param {Listener} fn
 * @returns {() => void} unregister
 */
export function subscribe(key, fn) {
  LISTENER.set(key, fn);
  return () => { if (LISTENER.get(key) === fn) LISTENER.delete(key); };
}

/**
  * Pass received data on to a running recording. Returns the data unchanged so that callers
  * can hand it on along their existing path; never throws.
 * @template T
 * @param {string} key
 * @param {string} source
 * @param {T} data
 * @returns {T}
 */
export function rawReport(key, source, data) {
  const fn = LISTENER.get(key);
  if (!fn) return data;
   try { fn(source, data); } catch (e) { console.error('Diagnose mithören:', errorText(e)); } // never disturb the connection
  return data;
}

/**
 * Pass on an HTTP response (called in printers/adapters/common.js, httpClient).
 * @template T
 * @param {string} base base URL of the printer
 * @param {string} path queried path
  * @param {T} answer answer that was read (JSON or Response for files/images)
  * @returns {T} unchanged
 */
export const httpBelongs = (base, path, answer) => rawReport(keyHttp(base), path, answer);

/**
  * WebSocket class that additionally passes every incoming message to the printer's listener (Creality).
  * It only attaches one more receiver; sending and connecting stay as in the normal class.
 * @param {number} pid printer
  * @param {typeof WebSocket|undefined} [Base] WebSocket class (default: the one from Node)
  * @returns {typeof WebSocket|undefined} undefined if Node has no WebSocket (the connection reports that itself)
 */
export function subscribeSocket(pid, Base = globalThis.WebSocket) {
  if (!Base) return undefined;
  const key = keyPrinter(pid);
  return class EavesdropSocket extends Base {
    /**
      * Like WebSocket, additionally with a listener for incoming messages.
     * @param {string|URL} url
     * @param {ConstructorParameters<typeof WebSocket>[1]} [protocols]
     */
    constructor(url, protocols) {
      super(url, protocols);
      this.addEventListener('message', (ev) => { if (LISTENER.has(key)) rawReport(key, 'websocket', ev.data); });
    }
  };
}
