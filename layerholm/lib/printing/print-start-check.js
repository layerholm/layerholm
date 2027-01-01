// At print start check: is there enough filament on the assigned spools? Is the material the file
// needs in the printer at all? If a spool is not enough, the app suggests a replacement spool.
import { onShelf } from '../util/util.js';
import { spoolHex } from '../inventory/color-names.js';
import { colorDistanceHex, COLOR_SAME_SPOOL_GAP } from '../inventory/color-rules.js';
import { multicolorText } from '../core/terms.js';
import { isSample, elsewhere, unitPrinters, unsureSpool } from './spool-pick.js';
import { readScope } from '../util/read-scope.js';
import { withSafetyMargin } from './spool-margin.js';
import { shownPlace } from '../db/slot-place.js';

// Rank of a possible replacement spool: same type and colour / similar colour / does not fit
const SPARE_RANK_SAME = 0, SPARE_RANK_NEAR = 1, SPARE_RANK_NONE = 9;
// Spools without known remainder go to the end when sorting
const UNKNOWN_REST_SORT = 1e9;
// Filament under 1 g (purge tower leftovers, rounding) does not count in the check
const MIN_CHECK_GRAMS = 1;
const MATERIAL_HINT = 'Falsches Filament kann den Druck verderben oder die Düse verstopfen. Am Drucker prüfen und notfalls anhalten. '
  + '(Prüfung abschalten: Einstellungen › Funktionen › Materialprüfung beim Start)';
/** Hint for a printer without multi-colour unit: one holder, the change is by hand */
const HOLDER_HINT = 'Leg eine Ersatzrolle bereit. Nach dem Wechsel trag sie in der App bei „Spule am Drucker“ ein. Oder behalte den Druck im Auge.';
/** Hint for scarce filament (name of the multi-colour unit after the printers). @param {boolean} multi printer has a unit with several slots @returns {string} */
const shortageHint = (multi) => !multi ? HOLDER_HINT : 'Ersatzrolle ' + multicolorText('in die Mehrfarb-Einheit') + ' legen und in der App dem Fach zuordnen. '
  + 'Dann wechselt der Drucker bei gleicher Sorte selbst, '
  + 'und die App teilt den Verbrauch auf beide Rollen auf. Oder den Druck im Auge behalten.';

/**
 * Text for comparing: trimmed and lower case.
 * @param {unknown} value
 * @returns {string} trimmed and lower case
 */
const normalizeText = (value) => String(value || '').trim().toLowerCase();
/**
 * Order of replacement spools: no sample before a roll, better match, already in the AMS, opened, then the smallest that is enough.
 * @param {{ rank: number, remaining: number|null, spool: Record<string, any>, away?: boolean }} a
 * @param {{ rank: number, remaining: number|null, spool: Record<string, any>, away?: boolean }} b
 * @returns {number}
 */
const compareSpares = (a, b) => Number(a.away) - Number(b.away) || Number(isSample(a.spool)) - Number(isSample(b.spool)) || a.rank - b.rank
  || (a.spool.ams_unit_id ? 0 : 1) - (b.spool.ams_unit_id ? 0 : 1)
  || (a.spool.status === 'opened' ? 0 : 1) - (b.spool.status === 'opened' ? 0 : 1)
  || (a.remaining ?? UNKNOWN_REST_SORT) - (b.remaining ?? UNKNOWN_REST_SORT);

/**
 * Replacement spools for a slot that is running low: ranking, selection, short text.
 * Returns: spareFor, shortSpool, shortages, unweighed, spareText.
 * @param {{ db: any, effRemaining: any, spoolLabel: any, getRow: any, suggestFor: any, formatGrams: any, featOn: any }} deps what is needed from the main part
 */
function createSpareSpools(deps) {
  const { db, effRemaining, spoolLabel, getRow, suggestFor, formatGrams, featOn } = deps;
  /**
   * Rank of a possible replacement spool for a spool.
   * @param {Record<string, any>} candidate possible replacement spool
   * @param {Record<string, any>} spool spool that is not enough
   * @returns {number}
   */
  function spareRank(candidate, spool) {
    const isSame = normalizeText(candidate.manufacturer) === normalizeText(spool.manufacturer) && normalizeText(candidate.color) === normalizeText(spool.color);
    if (isSame) return SPARE_RANK_SAME;
    const distance = colorDistanceHex(spoolHex(candidate), spoolHex(spool));
    return distance !== null && distance < COLOR_SAME_SPOOL_GAP ? SPARE_RANK_NEAR : SPARE_RANK_NONE;
  }

  /**
   * Replacement spool with enough remainder: same manufacturer, same material, same colour (otherwise same material
   * with a very similar colour) – preferably already in the AMS, then opened, then the smallest that is enough.
   * @param {Record<string, any>|null} spool spool that is not enough
   * @param {number} needGrams need
   * @param {number[]} [exclude] spools that are out of the question
   * @param {number|null} [printerId] printing printer: spools in another one come last
   * @returns {object|null}
   */
  function spareFor(spool, needGrams, exclude = [], printerId = null, reads = readScope(db)) {
    if (!spool) return null;
    const rows = reads.prepare("SELECT * FROM spools WHERE status <> 'empty' AND namekey(COALESCE(material, '')) = namekey(?)").all(spool.material || '');
    const units = reads.once(`units ${printerId}`, () => unitPrinters(db, printerId));
    const best = rows.filter(onShelf(featOn('lent'))).filter((s) => s.id !== spool.id && !exclude.includes(s.id))
      .map((s) => ({ spool: s, remaining: effRemaining(s), rank: spareRank(s, spool), away: elsewhere(s, printerId, units) }))
      .filter((c) => c.rank < SPARE_RANK_NONE && (c.remaining === null || c.remaining >= withSafetyMargin(needGrams)))
      .sort(compareSpares)[0];
    if (!best) return null;
    return { spool_id: best.spool.id, label: spoolLabel(best.spool), location: shownPlace(db, best.spool) || null,
      remaining_g: best.remaining === null ? null : Math.round(best.remaining), same: best.rank === SPARE_RANK_SAME, in_ams: !!best.spool.ams_unit_id && !best.away };
  }

  /**
   * Assigned spool and its remainder if it is not enough for the need.
   * @param {Record<string, any>} filament filament from the spool suggestion (best, used_g)
   * @param {(id: number) => Record<string, any>|null|undefined} [spoolOf] how a spool is read
   * @returns {{ spool: Record<string, any>, remaining: number }|null} null = enough or remainder unknown
   */
  function shortSpool(filament, spoolOf = (id) => getRow('spools', id)) {
    const spool = spoolOf(filament.best);
    const remaining = spool ? effRemaining(spool) : null;
    if (remaining === null || !(remaining < withSafetyMargin(filament.used_g))) return null;
    return { spool, remaining };
  }

  /**
   * For filaments (from the print file) and a printer: which spool is not enough?
   * @param {Record<string, any>[]} filaments filaments of the plate
   * @param {number} printerId printer
   * @param {import('../util/read-scope.js').ReadScope} [reads] scope of the caller, so that the queue reads the stock once
   * @returns {Array<{ spool_id: number, label: string, color_hex: string|null, need_g: number, rem_g: number, spare: object|null }>}
   */
  function shortages(filaments, printerId, reads = readScope(db)) {
    const suggestion = suggestFor({ filaments }, printerId, new Set(), false, reads);
    /** All spools that are not empty, by id. @returns {Map<number, any>} */
    const byId = () => reads.once('spools by id', () => new Map(reads.prepare("SELECT * FROM spools WHERE status <> 'empty'").all().map((s) => [s.id, s])));
    /** The spool from the stock as read for this request. @param {number} id */
    const spoolOf = (id) => byId().get(id) ?? getRow('spools', id);
    const out = [];
    for (const f of suggestion.filaments) {
      if (!(f.used_g >= MIN_CHECK_GRAMS) || !f.best) continue;
      const short = shortSpool(f, spoolOf);
      if (!short) continue;
      const { spool, remaining } = short;
      out.push({ spool_id: spool.id, label: spoolLabel(spool), color_hex: spool.color_hex || null, more_colors: spool.more_colors || null, need_g: Math.round(f.used_g),
        rem_g: Math.max(0, Math.round(remaining)), spare: spareFor(spool, f.used_g, [], printerId, reads) });
    }
    return out;
  }

  /**
   * Rolls the print would take whose rest nobody knows: nothing can be said about whether they are enough.
   * @param {Record<string, any>[]} filaments filaments of the plate
   * @param {number} printerId printer
   * @param {import('../util/read-scope.js').ReadScope} [reads]
   * @returns {string[]} labels
   */
  function unweighed(filaments, printerId, reads = readScope(db)) {
    /** @type {Record<string, any>[]} */
    const all = suggestFor({ filaments }, printerId, new Set(), false, reads).filaments;
    const used = all.filter((f) => f.used_g >= MIN_CHECK_GRAMS && f.best);
    /** @type {Record<string, any>[]} */
    const taken = used.map((f) => getRow('spools', f.best)).filter(Boolean);
    const spools = taken.filter((s) => effRemaining(s) === null);
    return [...new Set(spools.map((s) => spoolLabel(s)))];
  }

  /**
   * Line for the replacement spool in the start warning.
   * @param {Record<string, any>|null} spare result of spareFor
   * @returns {string}
   */
  function spareText(spare) {
    if (!spare) return '\n   → keine Ersatzrolle mit genug Rest im Lager';
    const location = spare.location ? ` (${spare.location})` : '';
    const rest = spare.remaining_g !== null ? `, ca. ${formatGrams(spare.remaining_g)}` : '';
    return `\n   → Ersatz: ${spare.label}${location}${rest}${spare.same ? '' : ', ähnliche Farbe'}`;
  }

  return { spareFor, shortSpool, shortages, unweighed, spareText };
}

/**
 * Checks at print start.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {{ spareFor: Function, shortages: Function, unweighed: Function, checkJobStart: Function }}
 */
export function createStartCheck(deps, shared) {
  const { db, getRow, notify, suggestFor, effRemaining, spoolLabel, bambuLive } = deps;
  const { formatGrams, featOn, planFor } = shared;

  const { spareFor, shortSpool, shortages, unweighed, spareText } = createSpareSpools({ db, effRemaining, spoolLabel, getRow, suggestFor, formatGrams, featOn });

  /**
   * Slots of the printer that hold filament of a known type (AMS and external spool).
   * @param {number} printerId printer
   * @returns {Record<string, any>[]}
   */
  function loadedTrays(printerId) {
    try {
      const live = bambuLive(printerId);
      return [...((live && live.ams) || []).flatMap((a) => a.trays || []), ...((live && live.ext) || [])].filter((t) => t && !t.empty && t.type);
     } catch { return []; /* without live data no check */ }
  }

  /** Does no slot hold what this position needs? @param {Record<string, any>} f position @param {Record<string, any>[]} trays @returns {boolean} */
  const misfit = (f, trays) => trays.length > 0 && (f.used_g || 0) >= MIN_CHECK_GRAMS && !!f.type && !trays.some((t) => deps.typeFits(f.type, t.type));

  /**
   * Material check: does the file need a material that is currently in no slot of this printer?
   * (e.g. PETG file, only PLA loaded)
   * @param {{ plate: Record<string, any> }} plan print file
   * @param {Record<string, any>[]} trays loaded slots of the printer
   * @returns {string[]} warning lines
   */
  function materialMismatches(plan, trays) {
    if (!trays.length) return [];
    const loaded = [...new Set(trays.map((t) => String(t.type).toUpperCase()))].join(', ');
    const lines = [];
    for (const f of plan.plate.filaments) {
      if (!misfit(f, trays)) continue;
       // strip < > &: the type comes from the print file and ends up in Telegram HTML
      const amount = f.used_g ? ` (${formatGrams(f.used_g)})` : '';
      lines.push(`• Datei braucht ${String(f.type).replace(/[<>&]/g, '')}${amount}, im Drucker steckt keins (geladen: ${loaded})`);
    }
    return lines;
  }

  /**
   * Warning lines for spools whose remainder is not enough (with replacement suggestion, function "spool_enough").
   * @param {{ sug: Record<string, any> }} plan print file with spool suggestion
   * @param {number} printerId printing printer
   * @param {Record<string, any>[]} trays slots already reported as wrong material (empty: no material check)
   * @returns {{ text: string, short: boolean, unknown?: boolean }[]} short: the filament may not last
   */
  function filamentShortLines(plan, printerId, trays) {
    const lines = [];
    for (const f of plan.sug.filaments) {
      if (f.used_g < MIN_CHECK_GRAMS || misfit(f, trays)) continue;
      if (!f.best) {
        lines.push(unsureLine(f));
        continue;
      }
      const spool = getRow('spools', f.best);
      if (spool && effRemaining(spool) === null) { lines.push(unknownLine(spool)); continue; }
      const short = shortSpool(f);
      if (!short) continue;
      const spare = featOn('spool_enough') ? spareText(spareFor(short.spool, f.used_g, [], printerId)) : '';
      lines.push({ short: true, text: `• ${spoolLabel(short.spool)}: braucht ${formatGrams(f.used_g)}, Rest laut App ca. ${formatGrams(short.remaining)}${spare}` });
    }
    return lines;
  }

  /** A spool whose rest nobody knows. @param {Record<string, any>} spool @returns {{ text: string, short: boolean, unknown: boolean }} */
  const unknownLine = (spool) => ({ short: false, unknown: true, text: `• ${spoolLabel(spool)}: Den Rest kennt die App nicht. Ob er reicht, ist offen.` });

  /**
   * Line for a filament without a certain spool. It counts as scarce unless one of the possible spools here has enough left.
   * @param {Record<string, any>} f filament of the print file
   * @returns {{ text: string, short: boolean }}
   */
  function unsureLine(f) {
    const { here, detail } = unsureSpool(f.candidates || []);
    const why = detail ? `Rolle nicht eindeutig (${detail})` : 'keine passende Rolle im Lager gefunden';
    const enough = here.some((c) => c.remaining_g === null || c.remaining_g >= withSafetyMargin(f.used_g));
    return { short: !enough, text: `• ${[f.vendor, f.type].filter(Boolean).join(' ') || 'Filament'}: ${why} (${formatGrams(f.used_g)} nötig)` };
  }

  /** Has this printer a multi-colour unit, not only its holder? @param {number} printerId @returns {boolean} */
  const hasUnit = (printerId) => !!db.prepare("SELECT 1 FROM ams_units WHERE printer_id = ? AND type <> 'Extern'").get(printerId);

  /**
   * Print has started: report urgently for wrong material or scarce filament.
   * @param {number} jobId job
   * @returns {void}
   */
  function checkJobStart(jobId) {
    const job = getRow('printer_jobs', jobId);
    if (!job || job.ended_at) return;
    const plan = planFor(job);
    if (!plan) return;
    const checked = featOn('material_check') && deps.typeFits ? loadedTrays(job.printer_id) : [];
    const wrongMaterial = materialMismatches(plan, checked);
    const shortLines = filamentShortLines(plan, job.printer_id, checked);
    if (wrongMaterial.length) {
      notify('start', `startmat:${jobId}`, { title: `⚠ ${job.name}: Material passt nicht`, urgent: true, hash: '#printer',
        text: `${wrongMaterial.join('\n')}\n\n${MATERIAL_HINT}` });
    }
    if (!shortLines.length) return;
    notifyShort(job, jobId, shortLines);
  }

  /**
   * The message about the spools: scarce or uncertain is urgent, an unknown rest alone is only said.
   * @param {Record<string, any>} job
   * @param {number} jobId
   * @param {ReturnType<typeof filamentShortLines>} lines
   * @returns {void}
   */
  function notifyShort(job, jobId, lines) {
    const scarce = lines.some((l) => l.short), list = lines.map((l) => l.text).join('\n');
    if (lines.every((l) => l.unknown)) {
      notify('start', `start:${jobId}`, { title: `⚖ ${job.name}: Rest unbekannt`, urgent: false, hash: '#ams',
        text: `${list}\n\nWiege die Rolle, dann prüft die App, ob sie reicht.` });
      return;
    }
    const hint = scarce ? shortageHint(hasUnit(job.printer_id)) : 'Ordne die Rolle in der App zu.';
    notify('start', `start:${jobId}`, { title: `⚠ ${job.name}: ${scarce ? 'Filament wird knapp' : 'Rolle nicht eindeutig'}`, urgent: true, hash: '#ams',
      text: `${list}\n\n${hint}` });
  }

  return { spareFor, shortages, unweighed, checkJobStart };
}
