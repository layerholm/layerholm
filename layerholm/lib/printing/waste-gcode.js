// Flush and prime tower shares of a print file: reads G-code line by line and adds up the extruded filament per filament and kind.
// Markers verified in the installed Bambu Studio (profiles and program): `; FLUSH_START/END`, `; VFLUSH_START/END`,
// `; WIPE_TOWER_START/END`, `; FEATURE: …`. The markers `;TYPE:Wipe tower` (PrusaSlicer) and `;TYPE:Prime tower` (OrcaSlicer) come from
// their sources as far as known and are NOT verified with a real file. Without any marker in a print with several filaments the
// shares are unknown (null), never guessed.

/** Comment line in a slim G-code file (lib/printing/gcode-meta.js createSlimmer) that carries the shares read while downloading */
const WASTE_COMMENT = 'layerholm_waste';
/** Filament numbers from T commands above this are special commands of the printer (T255, T1000 …) */
const MAX_TOOL = 63;
/** Decimals of a share (4 = 0.01 %) */
const SHARE_SCALE = 10000;
/** Markers that open and close a block: word → [field of the state, value] */
const BLOCKS = { FLUSH_START: ['flush', true], FLUSH_END: ['flush', false], VFLUSH_START: ['flush', true], VFLUSH_END: ['flush', false],
  WIPE_TOWER_START: ['tower', true], WIPE_TOWER_END: ['tower', false] };
const MARKER_RE = /^(FLUSH_START|FLUSH_END|VFLUSH_START|VFLUSH_END|WIPE_TOWER_START|WIPE_TOWER_END)\b/;
const FEATURE_RE = /^(?:FEATURE:|TYPE:)\s*(.*)$/i;
const TOWER_FEATURE_RE = /^(prime|wipe) tower$/i;
const MOVE_RE = /^G[0-3](?![0-9.])/;
const E_RE = /\sE(-?(?:\d+\.?\d*|\.\d+))/;

/**
 * State of one scan.
 * @typedef {{ tool: number|null, relative: boolean, last: number, retracted: number, flush: boolean, tower: boolean, feature: boolean,
 *   marked: boolean, sums: Map<number|null, { total: number, flush: number, tower: number }> }} ScanState
 */

/** Comment: opens or closes a block, or names the feature that follows. @param {ScanState} st @param {string} comment without ";" */
function takeComment(st, comment) {
  const marker = MARKER_RE.exec(comment);
  if (marker) {
    const [field, value] = BLOCKS[marker[1]];
    st[field] = value;
    st.marked = true;
    return;
  }
  const feature = FEATURE_RE.exec(comment);
  if (!feature) return;
  st.feature = TOWER_FEATURE_RE.test(feature[1].trim());
  if (st.feature) st.marked = true;
}

/** Extruded length of a move; a retraction is taken back by the next extrusion. @param {ScanState} st @param {number} value E value */
function takeExtrusion(st, value) {
  const delta = st.relative ? value : value - st.last;
  st.last = value;
  if (delta < 0) { st.retracted -= delta; return; }
  const back = Math.min(delta, st.retracted);
  st.retracted -= back;
  const length = delta - back;
  if (!(length > 0)) return;
  let sum = st.sums.get(st.tool);
  if (!sum) st.sums.set(st.tool, sum = { total: 0, flush: 0, tower: 0 });
  sum.total += length;
  if (st.flush) sum.flush += length;
  else if (st.tower || st.feature) sum.tower += length;
}

/** Command line: extrusion mode, reset of E, tool change, move. @param {ScanState} st @param {string} code line without comment */
function takeCommand(st, code) {
  if (MOVE_RE.test(code)) {
    const e = E_RE.exec(code);
    if (e) takeExtrusion(st, Number(e[1]));
    return;
  }
  if (code.startsWith('M83')) st.relative = true;
  else if (code.startsWith('M82')) st.relative = false;
  else if (code.startsWith('G92')) { const e = E_RE.exec(code); if (e) st.last = Number(e[1]); }
  else {
    const tool = /^T(\d+)(?![0-9.])/.exec(code);
    if (tool && Number(tool[1]) <= MAX_TOOL) st.tool = Number(tool[1]);
  }
}

/**
 * Shares per filament (1-based as in the slicer), "*" = the file has only one filament and no T command.
 * @param {ScanState} st
 * @returns {Record<string, { flush: number, tower: number }>|null} null = not known
 */
function sharesOf(st) {
  const first = [...st.sums.keys()].find((k) => k !== null);
  const before = st.sums.get(null);
  if (before && first !== undefined) {
    const sum = /** @type {{ total: number, flush: number, tower: number }} */ (st.sums.get(first));
    for (const key of /** @type {const} */ (['total', 'flush', 'tower'])) sum[key] += before[key];
    st.sums.delete(null);
  }
  if (!st.sums.size || (!st.marked && st.sums.size > 1)) return null;
  /** A part of a total, rounded. */
  const share = (/** @type {number} */ part, /** @type {number} */ total) => Math.round((part / total) * SHARE_SCALE) / SHARE_SCALE;
  return Object.fromEntries([...st.sums].map(([tool, s]) => [tool === null ? '*' : String(tool + 1), { flush: share(s.flush, s.total), tower: share(s.tower, s.total) }]));
}

/**
 * Scanner: feed lines, then ask for the shares.
 * @returns {{ line: (text: string) => void, shares: () => Record<string, { flush: number, tower: number }>|null }}
 */
export function createWasteScanner() {
  /** @type {ScanState} */
  const st = { tool: null, relative: false, last: 0, retracted: 0, flush: false, tower: false, feature: false, marked: false, sums: new Map() };
  return {
    /** One line of the file. */
    line(text) {
      const semicolon = text.indexOf(';');
      const code = (semicolon < 0 ? text : text.slice(0, semicolon)).trim();
      if (code) takeCommand(st, code);
      else if (semicolon >= 0) takeComment(st, text.slice(semicolon + 1).trim());
    },
    shares: () => sharesOf(st),
  };
}

/** The comment line for a slim file, "" without shares. @param {Record<string, object>|null} shares @returns {string} */
export const wasteCommentLine = (shares) => (shares ? `; ${WASTE_COMMENT} = ${JSON.stringify(shares)}` : '');

/** Is a number a share (0 to 1)? @param {unknown} n @returns {boolean} */
const isShare = (n) => typeof n === 'number' && n >= 0 && n <= 1;

/**
 * Shares from the comment line of a slim file; damaged or implausible values count as not known.
 * @param {string} line
 * @returns {Record<string, { flush: number, tower: number }>|null|undefined} undefined = this is not the comment line
 */
export function sharesFromComment(line) {
  const m = new RegExp(`^;\\s*${WASTE_COMMENT}\\s*=\\s*(\\{.*\\})\\s*$`).exec(line);
  if (!m) return undefined;
  try {
    const shares = JSON.parse(m[1]);
    const good = Object.values(shares).every((s) => s && isShare(s.flush) && isShare(s.tower) && s.flush + s.tower <= 1);
    return good ? shares : null;
  } catch { return null; } // broken line: not known
}
