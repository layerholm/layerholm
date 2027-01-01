// Areas the admin may allow or remove per account, on top of the role (auth.js keeps the rules of the roles). The one place for this.
// - Writing: every first path part belongs to one area, to 'own' (the role decides) or to nothing (refused for accounts with areas).
// - Reading: only the areas 'customers' and 'prices' decide what can be read; what stays in an answer: lib/core/view-visibility.js.
// - A granted area gives what the role "workshop" may do there, never more: admin-only actions stay with the admin.
// - Stored in users.rights. With a removed area the stored role is 'view', so a version without this file grants nothing more than reading.

/** Areas and their names in the user window */
export const AREAS = { printers: 'Drucker steuern', prints: 'Drucke und Wartung erfassen', stock: 'Lager ändern', buying: 'Einkauf und Ausgaben',
  customers: 'Kunden, Namen und Rechnungen', prices: 'Preise und Kosten sehen', wishes: 'Druckwünsche bearbeiten' };

/** First path part → area; 'own' = the rule of the role alone (own account, or nothing to write). A new route needs a line here (tests/unit/rights.test.mjs). */
const PARTS = {
  printers: 'printer safety',
  prints: 'prints planned queue projects printfiles library timelapse failreasons printplus reprints archive maintenance repairs slips printreview license-hints '
    + 'waste layers shop-orders '
    + 'printer_jobs timefactor projectsummary insights spoolusage usagestats monthreview review badges stats forecast diagnosis',
  stock: 'spools hotends plates locations ams ams_units sorts stockplus stocktaking drylog nfc scale spooltag spoolphoto accessories products partial-spools spool_tare '
    + 'emptyspools color-table filamentdb labels caps codes profiles hueforge mixer own_kinds parts humidity sort-card traceback label-printers alerts shelfwarmers '
    + 'extra-fields scale-kit dryadvice stock-summary',
  buying: 'shopping order incoming receipt purchases expenses shipping shop_groups ai vat-prices',
  customers: 'customers invoices sales mail quotephoto projectquote export',
  prices: 'costrates costs what-costs bot',
  wishes: 'wishes pickup',
  own: 'auth comfort glance waiting ui users settings backup backups backup-plan offsite receipt-archive homeassistant import purchase-receipts log notify pv '
    + 'spoolmanapi status storage overhead_contributions statuslight idle power update gateway interface metrics demo migration printers trash report version changelog '
    + 'health filament vendor setting spool material location info suggest calib oauth',
};
const AREA_OF = new Map(Object.entries(PARTS).flatMap(([area, parts]) => parts.split(' ').map((part) => [part, area])));

/** Writes that reach into several areas: the account needs each of them. The shop import makes projects with prices and customers. */
const ALL_OF = { 'shop-orders': ['prints', 'customers', 'prices'] };

/**
 * Does this account hold every one of these areas? Without areas of its own the role decides: "view only" holds none.
 * @param {{ role?: string, areas?: Record<string, boolean>|null }} user
 * @param {string[]} names
 * @returns {boolean}
 */
export const holdsAll = (user, names) => names.every((area) => (user.role === 'view' ? user.areas?.[area] === true : user.areas?.[area] !== false));

/** Area of a first path part: an area, 'own' or undefined (unknown). @param {string} part @returns {string|undefined} */
export const areaOf = (part) => AREA_OF.get(part);

/** Does this request change something? Two kinds of GET assign numbers. @param {string} method @param {string[]} parts @returns {boolean} */
function writes(method, parts) {
  if (method !== 'GET' && method !== 'HEAD') return true;
  return (parts[0] === 'labels' && /^(cap|compartment|sample)\.3mf$/.test(parts[1] || '')) || (parts[0] === 'sort-card' && parts[1] === 'from');
}

/** Does the answer consist of customer data? @param {string[]} parts @returns {boolean} */
function customerRead(parts) {
  const [first, second, third] = parts;
  if (['customers', 'invoices', 'projectquote', 'export', 'bot'].includes(first)) return true;
  if (first === 'sales') return second !== 'board' && second !== 'calendar';
  if (first === 'products') return second === 'invoice' || second === 'returns';
  if (first === 'wishes') return third === 'photo' || third === 'image';
  return first === 'comfort' && second === 'report';
}

/** Does the answer consist of amounts? @param {string[]} parts @returns {boolean} */
function moneyRead(parts) {
  const [first, second] = parts;
  if (['costs', 'costrates', 'what-costs', 'projectquote', 'invoices', 'export', 'bot', 'purchase-receipts', 'vat-prices'].includes(first)) return true;
  if (first === 'sales') return second !== 'board' && second !== 'calendar';
  // a document mail carries the document with its amounts, to an address the account may have entered itself
  if (first === 'mail') return second === 'receipt';
  return first === 'comfort' && second === 'report';
}

/**
 * May an account with areas of its own make this request?
 * @param {Record<string, boolean>} areas
 * @param {string} method
 * @param {string[]} parts path parts after /api/
 * @param {{ byRole: () => boolean, adminOnly: () => boolean }} rule what the role alone says, and whether only the admin may
 * @returns {boolean}
 */
export function allowedByAreas(areas, method, parts, rule) {
  const closed = (areas.customers === false && customerRead(parts)) || (areas.prices === false && moneyRead(parts));
  if (writes(method, parts)) {
    // taking something back out of the trash can touch every area
    if (parts[0] === 'trash') return !Object.values(areas).includes(false) && rule.byRole();
    const area = areaOf(parts[0]);
    if (closed || !area || areas[area] === false) return false;
    // byRole says whether the role may write at all, so an area that is not named counts only then
    const several = Object.hasOwn(ALL_OF, parts[0]) ? ALL_OF[/** @type {keyof typeof ALL_OF} */ (parts[0])] : [];
    if (!several.every((name) => areas[name] === true || (areas[name] !== false && rule.byRole()))) return false;
    return areas[area] === true && area !== 'prices' ? !rule.adminOnly() : rule.byRole();
  }
  if (closed) return false;
  // whoever may answer a wish also sees what the guest sent with it
  if (areas.wishes === true && areas.customers !== false && parts[0] === 'wishes') return !rule.adminOnly();
  // granted reading for "view only": customer pages, amounts
  if ((areas.customers === true && customerRead(parts)) || (areas.prices === true && moneyRead(parts) && !customerRead(parts))) return !rule.adminOnly();
  return rule.byRole();
}

/** Only known areas with yes or no. @param {unknown} raw @returns {Record<string, boolean>} */
const cleanAreas = (raw) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {})
  .filter(([area, on]) => Object.hasOwn(AREAS, area) && typeof on === 'boolean'));

/**
 * What goes into users.role and users.rights.
 * @param {string} userRole role chosen by the admin
 * @param {unknown} raw areas from the user window
 * @returns {{ role: string, rights: string|null }}
 */
export function storedRights(userRole, raw) {
  const areas = cleanAreas(raw);
  if (userRole === 'admin' || !Object.keys(areas).length) return { role: userRole, rights: null };
  const stored = Object.values(areas).includes(false) ? 'view' : userRole;
  return { role: stored, rights: JSON.stringify({ at: stored, base: userRole, areas }) };
}

/**
 * A row of users with the chosen role and its areas. Rights stored for another role than the row has now are void: a version without areas
 * has changed the role in between.
 * @template {{ role: string, rights?: string|null }} T
 * @param {T|undefined} row
 * @returns {(T & { areas?: Record<string, boolean> })|undefined}
 */
export function withRights(row) {
  if (!row?.rights) return row;
  let kept = null;
  try { kept = JSON.parse(row.rights); } catch { return row; /* unreadable: the stored role alone, which grants no more */ }
  if (kept?.at !== row.role || row.role === 'admin' || !['workshop', 'view'].includes(kept.base)) return row;
  const areas = cleanAreas(kept.areas);
  return { ...row, role: kept.base, areas };
}
