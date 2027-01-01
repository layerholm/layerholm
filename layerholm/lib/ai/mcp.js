// AI assistant interface following the Model Context Protocol (feature "mcp", off by default).
// An AI assistant (e.g. Claude Code, Claude Desktop through "mcp-remote") queries the stock:
//   POST /mcp   JSON-RPC 2.0 (MCP "Streamable HTTP", answer as JSON), header Authorization: Bearer lh_… (API key from
//   "API keys and webhooks"). Home network only. Nothing without a key.
// A connected assistant (feature `mcp_oauth`, lib/auth/assistant-oauth.js) signs in with its own token, over HTTPS, also from outside.
// The tools only read, except "shopping_list_add", and that only with a write key.
// The data stays in the home network; what the assistant does with it (e.g. sending it to a cloud AI) is up to the assistant.
import { strictNumber } from '../core/input-values.js';
import { DEFAULT_SPOOL_G } from '../util/util.js';
import { clampInt } from '../http/routes-helper.js';
import { MCP_NEEDS, needsMet, offNotice } from '../core/feature-needs.js';
import { cutText } from '../../shared/cut-text.js';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
// Error codes of JSON-RPC 2.0
const RPC_PARSE_ERROR = -32700, RPC_INVALID_REQUEST = -32600, RPC_METHOD_NOT_FOUND = -32601, RPC_INVALID_PARAMS = -32602;
const NO_WRITE_RIGHT = 'Dafür braucht es einen API-Schlüssel oder eine Verbindung mit Schreibrecht.';
const MAX_BODY_CHARS = 1e6;         // larger requests are rejected
const SPOOLS_DEFAULT = 50, SPOOLS_MAX = 500;  // hits of "stock_search"
const PRINTS_DEFAULT = 20, PRINTS_MAX = 200;  // entries of "recent_prints"
const MAX_NAME_CHARS = 60;          // manufacturer/material/color on the shopping list
const SHOPPING_QTY_MAX = 50;        // at most this many spools per entry
const SECONDS_PER_MINUTE = 60;
const ACTIVE_PRINT_STATES = ['RUNNING', 'PREPARE', 'PAUSE'];
/**
 * Current temperature from a live value { cur, … }.
 * @param {any} x live value
 * @returns {number|null} °C or null
 */
const currentTemp = (x) => (x && x.cur != null ? x.cur : null);
/**
 * Spool in short form for the assistant.
 * @param {any} s spool from /api/spools
 * @returns {Record<string, any>} spool with remaining weight
 */
const spoolLine = (s) => ({
  id: s.id, manufacturer: s.manufacturer, material: s.material, color: s.color || null, color_hex: s.color_hex || null, status: s.status,
  ...(s.more_colors && { more_colors: s.more_colors }),
  rest_g: s.status === 'empty' ? 0 : s.remaining_g ?? (s.status === 'new' ? s.weight_g || DEFAULT_SPOOL_G : null),
  location: s.location || null, purchased: s.purchase_date || null, price: s.price || null,
});
/**
 * Printer with its live state in short form.
 * @param {any} p printer from printer/list
 * @param {any} live live state (null = not available)
 * @returns {Record<string, any>} printer with running print and temperatures
 */
function printerLine(p, live) {
  const print = p.connected && live && live.print; // not connected: the last report is old
  const nozzleTemp = live && Array.isArray(live.nozzles) && live.nozzles[0] ? currentTemp(live.nozzles[0].temp) : null;
  const isPrinting = print && ACTIVE_PRINT_STATES.includes(print.state);
  return {
    id: p.id, name: p.name, model: p.model || null, interface: p.iface || null, connected: !!p.connected,
    ...(p.silent ? { notice: 'connected, but the printer sends no data (check the serial number)' } : {}),
    print: isPrinting
      ? { state: print.state_label || print.state, file: print.file || null, percent: print.percent ?? null, rest_min: print.remaining_min ?? null }
      : null,
    state: print ? print.state_label || print.state : null,
    nozzle_c: nozzleTemp ?? (print ? print.nozzle_temp ?? null : null),
    bed_c: live && live.bed ? currentTemp(live.bed) : print ? print.bed_temp ?? null : null,
  };
}

/**
 * Send a JSON answer.
 * @param {any} res response
 * @param {number} code status
 * @param {any} [obj] body
 * @param {object} [extra] headers
 * @returns {void}
 */
function jsonReply(res, code, obj, extra = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(obj === undefined ? '' : JSON.stringify(obj));
}

/** Rolls to put on the list: none given = 1, anything that is no whole number in range is refused. @param {unknown} count @returns {number} */
const shoppingCount = (count) => strictNumber(count, 'Anzahl (count)', { min: 1, max: SHOPPING_QTY_MAX, whole: true }) ?? 1;

/** A wish while the wish list is off is refused. @param {unknown} wish @param {(name: string) => boolean} featOn */
function refuseWish(wish, featOn) {
  const off = wish ? offNotice(['wishlist'], featOn) : null;
  if (off) throw new Error(off);
}

/** A printer of a queue entry for the assistant. @param {Record<string, any>} p suitability (GET queue/fit) @returns {Record<string, any>} */
const mcpQueuePrinter = (p) => ({ name: p.name, fits: p.fits, unknown: p.unknown, fault: p.fault, paused: p.paused,
  missing: p.missing.map((m) => `${m.type} ${m.color || ''}`.trim()) });
/**
 * Who is calling: an API key from the home network, or a connected assistant (over HTTPS, also from outside).
 * @param {any} req
 * @param {(req: any) => any} apiUser account of an API key
 * @param {(req: any) => ({ me?: object, challenge: string }|null)} assistant null: no assistant sign-in for this request
 * @returns {{ me?: any, refused?: { status: number, body: object, headers?: Record<string, string> } }} the account, or the answer that refuses
 */
function signIn(req, apiUser, assistant) {
  const connected = assistant(req);
  if (req.isExternal && !connected) return { refused: { status: 403, body: { error: 'Nur aus dem Heimnetz' } } };
  const me = connected ? connected.me : apiUser(req);
  // the challenge points an assistant to the sign-in; without it only the key is named
  if (connected && !me) return { refused: { status: 401, body: { error: 'Anmeldung nötig' }, headers: { 'WWW-Authenticate': connected.challenge } } };
  if (req.method !== 'POST') return { refused: { status: 405, body: { error: 'Nur POST (MCP Streamable HTTP ohne Ereignisstrom)' }, headers: { Allow: 'POST' } } };
  if (me) return { me };
  return { refused: { status: 401, body: { error: 'API-Schlüssel fehlt oder ist ungültig (Authorization: Bearer lh_…)' },
    headers: { 'WWW-Authenticate': 'Bearer realm="layerholm"' } } };
}

/**
 * MCP endpoint: tools over the internal API (call) with the rights of the API key.
 * @param {{ featOn: (name: string) => boolean, apiUser: (req: object) => object|null,
 *   call: (me: object, method: string, path: string, body?: object) => Promise<{ status: number, body: any }>,
 *   allowed: (me: object, method: string, parts: string[]) => boolean, version?: string,
 *   assistant?: (req: object) => ({ me?: object, challenge: string }|null) }} deps
 * @returns {{ handle: (req: object, res: object) => Promise<void>, tools: string[] }}
 */
export function createMcp({ featOn, apiUser, call, allowed, version, assistant = () => null }) {
  /**
   * GET on the internal API; an error status becomes an exception.
   * @param {any} me user of the API key
   * @param {string} p path under /api/
   * @returns {Promise<any>} response body
   */
  const getJson = async (me, p) => {
    const result = await call(me, 'GET', p);
    if (result.status >= 400) throw new Error((result.body && result.body.error) || `Fehler ${result.status}`);
    return result.body;
  };

  const TOOLS = [
    { name: 'stock_search',
      description: 'Filamentrollen im Lager suchen (Hersteller, Material, Farbe, Lagerort, Notiz). '
        + 'Liefert je Rolle Status, Restgewicht in Gramm und Lagerort. Ohne Suchbegriff: alle nicht leeren Rollen.',
      inputSchema: { type: 'object', properties: {
        query: { type: 'string', description: 'Suchwörter, z. B. "PETG schwarz"' },
        include_empty: { type: 'boolean', description: 'auch verbrauchte Rollen' },
        max: { type: 'integer', description: 'höchstens so viele (Standard 50)' },
      } },
      /**
       * Searches spools that contain all search words (without a search term: all non-empty ones).
       * @param {any} me user of the API key
       * @param {Record<string, any>} args arguments of the tool
       * @returns {Promise<Record<string, any>>} { count, spools }
       */
      async run(me, args) {
        const words = String(args.query || '').toLowerCase().split(/\s+/).filter(Boolean);
        /**
         * Does the spool contain all search words?
         * @param {any} s spool
         * @returns {boolean} hit
         */
        const matches = (s) => words.every((w) => [s.manufacturer, s.material, s.color, s.location, s.notes].join(' ').toLowerCase().includes(w));
        const list = (await getJson(me, 'spools')).filter((s) => (args.include_empty || s.status !== 'empty') && matches(s));
        return { count: list.length, spools: list.slice(0, clampInt(args.max, 1, SPOOLS_MAX, SPOOLS_DEFAULT)).map(spoolLine) };
      } },
    { name: 'stock_overview', description: 'Bestand zusammengefasst je Material: Anzahl Rollen (neu/angebrochen) und Gramm im Lager.',
      inputSchema: { type: 'object', properties: {} },
      /**
       * Sums up the stock per material (without empty spools and samples), largest stock first.
       * @param {any} me user of the API key
       * @returns {Promise<Record<string, any>>} { materials }
       */
      async run(me) {
        const byMaterial = {};
        for (const s of (await getJson(me, 'spools')).filter((x) => x.status !== 'empty' && !x.is_sample)) {
          const material = s.material || '?';
          const sum = (byMaterial[material] ||= { material, spools: 0, new: 0, opened: 0, grams: 0 });
          sum.spools++; const key = s.status === 'new' ? 'new' : 'opened'; sum[key] = (sum[key] || 0) + 1; sum.grams += Number(spoolLine(s).rest_g) || 0;
        }
        return { materials: Object.values(byMaterial).sort((x, y) => y.grams - x.grams) };
      } },
    { name: 'printer_status', description: 'Alle Drucker: verbunden, druckt gerade (Datei, Fortschritt, Restzeit), Temperaturen.',
      inputSchema: { type: 'object', properties: {} },
      /**
       * Reads all printers with their live state; without a live state only the basic data.
       * @param {any} me user of the API key
       * @returns {Promise<Record<string, any>>} { printers }
       */
      async run(me) {
        const printers = await getJson(me, 'printer/list');
        const out = [];
        for (const p of Array.isArray(printers) ? printers : []) {
          let live = null; try { live = await getJson(me, `printer/live?id=${p.id}`); } catch { live = null; } // no live state: basic data only
          out.push(printerLine(p, live));
        }
        return { printers: out };
      } },
    { name: 'print_queue', description: 'Geplante Drucke mit Filament-Bedarf, welcher Drucker passt und Empfehlung.',
      inputSchema: { type: 'object', properties: {} },
      /**
       * Reads the queue with filament need, fitting printers and recommendation.
       * @param {any} me user of the API key
       * @returns {Promise<Record<string, any>>} { entries }
       */
      async run(me) {
        const queue = await getJson(me, 'queue/fit');
        return { entries: queue.map((it) => ({
          id: it.id, name: it.name, count: it.qty, duration_min: it.duration_s ? Math.round(it.duration_s / SECONDS_PER_MINUTE) : null,
          filament: it.filaments.map((f) => `${f.type || '?'} ${f.color || ''} ${Math.round(f.used_g || 0)} g`.trim()),
          recommended: it.best ? it.best.name : null,
          printers: it.printers.map(mcpQueuePrinter),
        })) };
      } },
    { name: 'recent_prints', description: 'Die letzten erfassten Drucke (Name, Datum, Ergebnis, Gramm, Kosten).',
      inputSchema: { type: 'object', properties: { max: { type: 'integer', description: 'Standard 20' } } },
      /**
       * Reads only as many of the last prints as asked for: without a limit several MB would come after years.
       * @param {any} me user of the API key
       * @param {Record<string, any>} args arguments of the tool
       * @returns {Promise<Record<string, any>>} { prints }
       */
      async run(me, args) {
        // fetch only the wanted number: without a limit all prints (several MB) would come after years
        const max = clampInt(args.max, 1, PRINTS_MAX, PRINTS_DEFAULT);
        const result = await getJson(me, `prints?limit=${max}`);
        const list = Array.isArray(result) ? result : result.items || result.prints || [];
        return { prints: list.slice(0, max).map((p) => ({
          id: p.id, name: p.name, date: p.date, result: p.unrated ? 'noch nicht bewertet' : p.success ? (p.flawed ? 'mit Mängeln' : 'gut') : 'Fehldruck',
          grams: p.grams, cost_eur: p.cost_total ?? null, ...(p.mark ? { marked: p.mark === 'test' ? 'Testdruck' : 'absichtlich abgebrochen' } : {}),
        })) };
      } },
    { name: 'shopping_list', description: 'Einträge auf dem Einkaufs- und Wunschzettel.',
      inputSchema: { type: 'object', properties: {} },
      /**
       * Reads the shopping and wish list.
       * @param {any} me user of the API key
       * @returns {Promise<Record<string, any>>} { entries }
       */
      async run(me) {
        const result = await getJson(me, 'shopping');
        const list = (Array.isArray(result) ? result : result.items || []).filter((/** @type {any} */ x) => !x.wish || featOn('wishlist'));
        return { entries: list.map((x) => ({
          id: x.id, what: [x.manufacturer, x.material, x.color].filter(Boolean).join(' ') || x.description,
          count: x.qty, wish: !!x.wish, target_price: x.target_price ?? null,
        })) };
      } },
    { name: 'shopping_list_add', description: 'Filament auf den Einkaufszettel setzen. Braucht einen API-Schlüssel mit Schreibrecht.',
      inputSchema: { type: 'object', required: ['manufacturer', 'material'], properties: {
        manufacturer: { type: 'string' }, material: { type: 'string' }, color: { type: 'string' }, count: { type: 'integer' },
        wish: { type: 'boolean', description: 'auf den Wunschzettel statt Einkaufszettel' },
      } },
      write: true,
      /**
       * Puts filament on the shopping or wish list (needs write permission).
       * @param {any} me user of the API key
       * @param {Record<string, any>} args arguments of the tool
       * @returns {Promise<Record<string, any>>} { ok, id }
       * @throws {Error} when the app refuses
       */
      async run(me, args) {
        refuseWish(args.wish, featOn);
        const result = await call(me, 'POST', 'shopping', {
          kind: 'spool', manufacturer: cutText(String(args.manufacturer || ''), MAX_NAME_CHARS), material: cutText(String(args.material || ''), MAX_NAME_CHARS),
          color: args.color ? cutText(String(args.color), MAX_NAME_CHARS) : null, qty: shoppingCount(args.count), wish: !!args.wish,
        });
        if (result.status >= 400) throw new Error((result.body && result.body.error) || `Fehler ${result.status}`);
        return { ok: true, id: result.body && result.body.id };
      } },
  ];

  /**
   * Answer one JSON-RPC message.
   * @param {any} me user of the API key
   * @param {any} msg JSON-RPC message
   * @returns {Promise<object|null>} answer; null for notifications (no answer)
   */
  async function rpc(me, msg) {
    const { id, method } = msg || {};
    // `params: null` or a text must not lead to a TypeError: treat it like "no parameters"
    const params = msg && msg.params && typeof msg.params === 'object' ? msg.params : {};
    /** Success answer. @type {(result: any) => object} */
    const ok = (result) => ({ jsonrpc: '2.0', id, result });
    /** Error answer. @type {(code: number, message: string) => object} */
    const err = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
    if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return err(RPC_INVALID_REQUEST, 'Ungültige Anfrage');
    if (method === 'initialize') {
      const protocolVersion = VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0];
      return ok({ protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'layerholm', version: version || 'dev' },
        instructions: 'Layerholm: Filamentlager, Drucker und Drucke einer 3D-Druck-Werkstatt. Gewichte in Gramm, Preise in Euro. Antworte auf Deutsch.' });
    }
    if (method === 'ping') return ok({});
    if (method === 'tools/list') {
      const visible = TOOLS.filter((t) => (!t.write || me.role !== 'view' || me.areas) && needsMet(MCP_NEEDS[t.name], featOn));
      return ok({ tools: visible.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    }
    if (method === 'tools/call') return callTool(me, params, ok, err);
    if (method.startsWith('notifications/')) return null; // no answer to notifications
    return err(RPC_METHOD_NOT_FOUND, `Unbekannte Methode: ${method}`);
  }

  /**
   * Run a tool; errors of the tool go to the assistant as an isError result (no JSON-RPC error).
   * @param {any} me user
   * @param {any} params { name, arguments }
   * @param {(result: any) => object} ok build the success answer
   * @param {(code: number, message: string) => object} err build the error answer
   * @returns {Promise<object>} JSON-RPC answer
   */
  async function callTool(me, params, ok, err) {
    const tool = TOOLS.find((x) => x.name === params.name);
    if (!tool) return err(RPC_INVALID_PARAMS, `Unbekanntes Werkzeug: ${params.name}`);
    const refused = offNotice(MCP_NEEDS[tool.name], featOn) || (tool.write && !allowed(me, 'POST', ['shopping']) ? NO_WRITE_RIGHT : null);
    if (refused) return ok({ content: [{ type: 'text', text: refused }], isError: true });
    try {
      const result = await tool.run(me, params.arguments || {});
      return ok({ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result });
    } catch (e) { return ok({ content: [{ type: 'text', text: `Fehler: ${e.message}` }], isError: true }); }
  }

  /**
   * POST /mcp: check (feature on, home network or a connected assistant, key or token), read the body, answer single or batched messages.
   * @param {any} req request
   * @param {any} res response
   * @returns {Promise<void>}
   */
  async function handle(req, res) {
    /** Send a JSON answer. @type {(code: number, obj?: any, extra?: object) => void} */
    const reply = (code, obj, extra = {}) => jsonReply(res, code, obj, extra);
    if (!featOn('mcp')) return reply(404, { error: 'KI-Schnittstelle (MCP) ist unter Einstellungen › Funktionen ausgeschaltet' });
    const { me, refused } = signIn(req, apiUser, assistant);
    if (refused) return reply(refused.status, refused.body, refused.headers);
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > MAX_BODY_CHARS) return reply(413, { error: 'Zu groß' }); }
    let msg; try { msg = JSON.parse(body); } catch { return reply(400, { jsonrpc: '2.0', id: null, error: { code: RPC_PARSE_ERROR, message: 'Kein gültiges JSON' } }); }
    const results = (await Promise.all((Array.isArray(msg) ? msg : [msg]).map((m) => rpc(me, m)))).filter(Boolean);
    if (!results.length) return reply(202);
    return reply(200, Array.isArray(msg) ? results : results[0]);
  }
  return { handle, tools: TOOLS.map((t) => t.name) };
}
