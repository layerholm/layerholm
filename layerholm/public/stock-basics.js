'use strict';
/*
 * Layerholm – stock basics that many pages need (stock, AMS, goods receipt, inventory, settings …).
 * Loads right after basics.js (group 1 in index.html).
 * Contents: "undo" for spools (undoChange), empty-spool weight (tareOf), loading suggestion lists/storage locations/varieties
 * (loadSuggest), form fields for spools, nozzles and expenses (FIELDS) and the storage location helpers (locById … locationOptions).
 * Depends on: basics.js (state, api, esc, toast, actionToast, fail, sortAZ, fmtNum, SPOOL_STATUS, HOTEND_STATUS,
 * DEFAULT_SPOOL_G); only when called: feat (feature-switches.js), stockRefresh (stock.js), renderAms (ams.js), viewerOnly
 * (feature-switches.js), profCoverLoad (profile.js).
 * Provides: undoable, undoChange, undoSend, tareOf, loadSuggest, FIELDS, locById, locByName, locPath, locDescendants,
 * locCounts, locUsage, locTree, capText, locationOptions, LOCATION_NEW_VALUE, locRemember, locFollow, locCatchUp,
 * printersReal, printersShown.
 */
// Prefix: none – base names without a prefix like in basics.js (exception in tools/global-names.mjs, list of files without a prefix)

// "Undo" for changes to spools (feature "undo"): the server takes back only what nothing done since would get lost (POST spools/undo)
/**
 * The ticket of a change: a write with `_undo` answers with the spools before and after it.
 * @param {'POST'|'PUT'} method
 * @param {string} url
 * @param {object} body
 * @returns {Promise<any>} the answer, with `undo`
 */
const undoable = (method, url, body) => api(method, url, { ...body, _undo: true });
/**
 * Notice with "Rückgängig" for changes to spools.
 * @param {string} msg Notice text
 * @param {SpoolChange[]|undefined} changes the `undo` of the answers
 * @returns {void}
 */
function undoChange(msg, changes) {
  if (!feat('undo') || !changes?.length) return toast(msg);
  actionToast(msg, 'Rückgängig', () => undoSend(changes));
}
/** Take the changes back, say what stays and draw the page again. @param {SpoolChange[]} changes @returns {Promise<boolean>} false = nothing was taken back */
async function undoSend(changes) {
  try {
    const done = await api('POST', 'spools/undo', { items: changes });
    toast(undoResultText(done));
    if (location.hash.startsWith('#stock')) await stockRefresh(); else if (location.hash.startsWith('#ams')) await renderAms();
    return done.restored > 0;
  } catch (e) { fail(e); return false; }
}
/** What the notice says after "Rückgängig". @param {{ restored: number, kept: { label: string, why: string }[] }} done @returns {string} */
function undoResultText({ restored, kept }) {
  if (!kept.length) return 'Rückgängig gemacht';
  /** The names of the spools left alone for this reason. */
  const names = (/** @type {string} */ why) => kept.filter((k) => k.why === why).map((k) => k.label).join(', ');
  const changed = names('changed'), loaded = names('loaded'), slot = names('slot'), unit = names('unit'), gone = names('gone');
  return [restored ? 'Zum Teil rückgängig gemacht.' : 'Nicht rückgängig gemacht.',
    changed && `Inzwischen geändert, zum Beispiel durch einen Druck: ${changed}. Das bleibt so.`,
    loaded && `Liegt inzwischen im Fach, deshalb bleibt der Zustand: ${loaded}.`, slot && `Das Fach ist wieder belegt, ${slot} liegt im Lager.`,
    unit && terms('Die Mehrfarb-Einheit mit diesem Fach gibt es nicht mehr, ') + `${unit} liegt im Lager.`, gone && `Gelöscht: ${gone}.`].filter(Boolean).join(' ');
}

/** The reusable spool a refill goes on, as the server picks it (reelFor). @param {Partial<Spool>} s @returns {AppEmptySpool|undefined} */
const stockReelFor = (s) => (state.reels || []).filter((e) => e.reusable && e.size_g === (Number(s.weight_g) || DEFAULT_SPOOL_G)
  && fdbLooseKey(e.manufacturer) === fdbLooseKey(s.manufacturer)).sort((a, b) => b.count - a.count || a.id - b.id)[0];

/**
 * Weight of the empty spool: the spool's own value, otherwise the manufacturer's value (per spool size 1 kg, 3 kg, 5 kg …).
 * @param {Partial<Spool>} s Spool (in the edit dialog also just the manufacturer)
 * @returns {{g: number, src: string}|null} Grams and where the value comes from; null = unknown
 */
function tareOf(s) {
  if (s.tare_g !== null && s.tare_g !== undefined && s.tare_g !== '') return { g: Number(s.tare_g), src: 'Rolle' };
  if (isSampleSize(s.weight_g)) return { g: 0, src: 'Probe ohne Spule' };
  const reel = s.refill && s.reel_id == null ? stockReelFor(s) : null;
  if (reel?.tare_g) return { g: reel.tare_g, src: `Mehrweg-Spule „${reel.name}“` };
  const spoolGrams = Number(s.weight_g) || DEFAULT_SPOOL_G;
  const maker = fdbLooseKey(s.manufacturer);
  const hit = (state.tare || []).find((x) => x.grams !== null && fdbLooseKey(x.manufacturer) === maker && (x.weight_g || DEFAULT_SPOOL_G) === spoolGrams);
  if (!hit) return null;
  const size = spoolGrams !== DEFAULT_SPOOL_G ? ` ${fmtNum(spoolGrams / 1000, 1)} kg` : '';
  return { g: hit.grams, src: hit.src === 'db' ? `${hit.manufacturer}${size}, Filament-Datenbank` : `${hit.manufacturer}${size}` };
}

/** Printers without the empty record of older installations (`empty`, lib/printers/empty-record.js): what lists show. @param {any[]} list */
const printersReal = (list) => (list || []).filter((p) => !p.empty);
/** The same for a choice: a stored printer stays (`keep`), and a choice never ends up without any entry. @param {any[]} list @param {unknown} [keep] */
const printersShown = (list, keep) => {
  const shown = (list || []).filter((p) => !p.empty || p.id === keep);
  return shown.length ? shown : list || [];
};

/**
 * A second unit of a letter got its printer in brackets from the app ("AMS A (P1S)"). Next to the other printers it reads "P1S · AMS A" like every unit.
 * @type {(text: string, printer: string) => string} the text without "(printer)"; a number behind the printer stays
 */
const stockUnitBare = (text, printer) => {
  const open = ` (${printer}`, at = text.indexOf(open), tail = /^( \d+)?\)/.exec(text.slice(at + open.length));
  return printer && at >= 0 && tail ? text.slice(0, at) + (tail[1] || '') + text.slice(at + open.length + tail[0].length) : text;
};

/**
 * The printer to name before a unit: as soon as another printer has a unit too; '' otherwise or if the unit carries its name already.
 * @type {(u: any, units?: any[], printers?: any[]) => string}
 */
const stockUnitPrinter = (u, units = state.amsUnits, printers = state.printers) => {
  const list = printersShown(printers), main = (list.find((p) => p.main) || list[0])?.id ?? null;
  /** The printer a unit sits on. @type {(x: any) => any} */
  const of = (x) => x.printer_id ?? main;
  if (!(units || []).some((x) => of(x) !== of(u))) return '';
  const name = list.find((p) => p.id === of(u))?.name || '';
  return stockUnitBare(String(u.name), name) === String(u.name) && String(u.name).toLowerCase().includes(name.toLowerCase()) ? '' : name;
};
/** Name of a unit for display. @type {(u: any, units?: any[], printers?: any[]) => string} */
const stockUnitTitle = (u, units, printers) => { const p = stockUnitPrinter(u, units, printers); return [p, stockUnitBare(String(u.name), p)].filter(Boolean).join(' · '); };
/** Where a spool lies, for display: the stored text; in a unit with the printer in front where needed. @type {(s: any, units?: any[], printers?: any[]) => string} */
const stockPlaceName = (s, units = state.amsUnits, printers = state.printers) => {
  const u = s.ams_unit_id ? (units || []).find((x) => x.id === s.ams_unit_id) : null;
  if (!u) return s.location || '';
  const p = stockUnitPrinter(u, units, printers), place = s.location || (u.slots > 1 ? `${u.name} · Fach ${s.ams_slot}` : u.name);
  return [p, stockUnitBare(place, p)].filter(Boolean).join(' · ');
};

/**
 * Load suggestion lists, storage locations, varieties, settings, AMS, empty spools and printers into state and fill the <datalist> elements.
 * @returns {Promise<void>}
 */
async function loadSuggest() {
  /** @type {StorageLocation[]} */
  let allLocations = [];
  [state.suggest, allLocations, state.sorts, state.settings, state.amsUnits, state.tare, state.ownKinds, state.reels] = await Promise.all([api('GET', 'suggest'),
    api('GET', 'locations'), api('GET', 'sorts'), api('GET', 'settings'), api('GET', 'ams_units'), api('GET', 'spool_tare'), api('GET', 'own_kinds'),
    api('GET', 'emptyspools').then((r) => r.items, () => [])]);
  locationsSet(allLocations);
  displayAdoptDefaultStyle(state.settings);
  state.printers = await api('GET', 'printer/list').catch(() => state.printers || []); // a failed call keeps the list of before
  if (!state.share) state.share = (await api('GET', 'version').catch(() => null))?.share || ''; // once per visit; unread: no share is named
  if (typeof profCoverLoad === 'function') await profCoverLoad();
  for (const [k, list] of Object.entries(state.suggest)) {
    const dl = $('#dl-' + k);
    if (dl) dl.innerHTML = list.map((v) => `<option value="${esc(v)}">`).join('');
  }
}

/* ---------- Form building blocks ---------- */
const FIELDS = {
  spools: [
    { k: 'manufacturer', l: 'Hersteller', list: 'manufacturer', req: true },
    { k: 'material', l: 'Material', list: 'material', req: true },
    { k: 'color', l: 'Farbe', list: 'color' },
    { k: 'color_hex', l: 'Farbcode', type: 'colorhex', more: true },
    { k: 'weight_g', l: 'Rollengewicht (g)', type: 'number', weights: true },
    // Storage location near the top: lay users did not get all the way down (audit run 5, Lb-7)
    { k: 'location', l: 'Lagerort', type: 'location' },
    // only while the place has compartments (bins.js)
    { k: 'bin', l: 'Fach', type: 'bin' },
    // only while there is an own kind (own-kinds.js)
    { k: 'custom_kind', l: 'Eigene Art', type: 'ownkind' },
    { k: 'is_sample', l: 'Probe (zählt nicht zum Bestand)', type: 'checkbox', full: true },
    // Refill: filament without its own spool – occupies a reusable spool from stock › empty spools when opened
    { k: 'refill', l: 'Refill (ohne eigene Spule, kommt auf eine Mehrweg-Spule)', type: 'checkbox', full: true },
    { k: 'remaining_g', l: 'Restgewicht (g)', type: 'number', hint: 'Nur das Filament, ohne Spule.' },
    { k: 'tare_g', l: 'Leerspule (g)', type: 'number', hint: 'Leer: Es gilt der Wert des Herstellers.' },
    { k: 'price', l: 'Preis (€)', type: 'money', hint: 'Was du bezahlt hast.' },
    { k: 'vat_mode', l: 'MwSt.', type: 'vat', feat: 'purchase_vat' },
    { k: 'list_price', l: 'Listenpreis (€)', type: 'money', hint: 'Der Preis ohne Rabatt.' },
    { k: 'purchase_date', l: 'Kaufdatum', type: 'date' },
    { k: 'shop', l: 'Shop', list: 'shop' },
    { k: 'status', l: 'Status', type: 'select', options: SPOOL_STATUS },
    { k: 'opened_at', l: 'Angebrochen am', type: 'date' },
    { k: 'emptied_at', l: 'Verbraucht am', type: 'date' },
    { k: 'dried_at', l: 'Zuletzt getrocknet', type: 'date' },
    { k: 'lot', l: 'Charge / Lot', hint: 'Nummer der Herstellungsreihe, steht auf dem Etikett', feat: 'lot' },
    { k: 'notes', l: 'Notiz', type: 'textarea', full: true },
  ],
  hotends: [
    { k: 'name', l: 'Bezeichnung', list: 'hotend_name', req: true, full: true },
    { k: 'manufacturer', l: 'Hersteller', list: 'manufacturer' },
    { k: 'size', l: 'Größe (mm)', type: 'nozzle' },
    { k: 'nozzle_type', l: 'Düsenmaterial', list: 'nozzle_type' },
    { k: 'flow', l: 'Flow', list: 'flow', hint: 'High Flow lässt mehr Material durch' },
    { k: 'price', l: 'Preis (€)', type: 'money' },
    { k: 'vat_mode', l: 'MwSt.', type: 'vat', feat: 'purchase_vat' },
    { k: 'purchase_date', l: 'Kaufdatum', type: 'date' },
    { k: 'shop', l: 'Shop', list: 'shop' },
    { k: 'location', l: 'Lagerort', type: 'location', accessories: true },
    { k: 'printer_id', l: 'Gehört zu Drucker', type: 'printer' },
    { k: 'status', l: 'Status', type: 'select', options: HOTEND_STATUS },
    // Tool slot in the printer (selection per model from nozzlesSlotOptions) – for the hotend suggestion when booking
    { k: 'tool_slot', l: 'Platz im Drucker', type: 'toolslot', hint: 'für den Vorschlag beim Buchen' },
    { k: 'changer', l: 'liegt in einem Fach des Düsenwechslers (nicht im Druckkopf)', type: 'checkbox' },
    { k: 'slot_compartment', l: 'Fach im Wechsler', type: 'number', hint: 'optional' },
    { k: 'serial', l: 'Seriennummer', hint: 'z. B. vom Drucker gemeldet; die App setzt den Platz dann selbst' },
    { k: 'retired_at', l: 'Ausgemustert am', type: 'date' },
    { k: 'notes', l: 'Notiz', type: 'textarea', full: true },
  ],
  expenses: [
    { k: 'description', l: 'Was?', req: true, full: true },
    { k: 'category', l: 'Kategorie', list: 'category', req: true, full: true },
    { k: 'printer_id', l: 'Gehört zu Drucker', type: 'printer', hint: 'für Kosten je Drucker' },
    { k: 'price', l: 'Betrag (€)', type: 'money', req: true, hint: 'Gutschrift oder Erstattung: mit Minus.' },
    { k: 'vat_mode', l: 'MwSt.', type: 'vat', feat: 'purchase_vat' },
    { k: 'date', l: 'Datum', type: 'date', req: true },
    { k: 'shop', l: 'Shop', list: 'shop' },
    { k: 'order_no', l: 'Bestellnummer' },
    { k: 'warranty_until', l: 'Garantie bis', type: 'date' },
    { k: 'counts_for_print', l: 'zählt zu den Druckkosten (Verbrauchsmaterial)', type: 'checkbox', full: true },
    { k: 'notes', l: 'Notiz', type: 'textarea', full: true },
  ],
};

/* ---------- Storage locations: "located in", capacity ---------- */
/** Storage location by id. @param {number|null|undefined} id @returns {StorageLocation|null} */
const locById = (id) => locEverything().find((l) => l.id === id) || null;
/** Every place: filament, accessories and product stores. @returns {StorageLocation[]} */
const locEverything = () => [...state.locations, ...state.accessoryLocations, ...state.productLocations];
/**
 * Is this place dry? An own statement (is_dry 1 dry, -1 not dry) counts, otherwise that of the place it lies in (like
 * dryPlaceNames in lib/inventory/drying-advice.js).
 * @param {Partial<StorageLocation>|null|undefined} l
 * @param {Set<number>} [seen] guards against a loop
 * @returns {boolean}
 */
const locationIsDry = (l, seen = new Set()) => {
  if (!l || seen.has(l.id)) return false;
  return l.is_dry ? l.is_dry > 0 : locationIsDry(locById(l.parent_id), seen.add(l.id));
};
/** Value to store for the box "dry": the same as the place it lies in = nothing of its own. @param {boolean} checked @param {number|null|undefined} parentId @returns {number} */
const locationDryValue = (checked, parentId) => {
  if (checked === locationIsDry(locById(parentId))) return 0;
  return checked ? 1 : -1;
};
/** Storage location by name. @param {string|null|undefined} n @returns {StorageLocation|null} */
const locByName = (n) => locEverything().find((l) => l.name === n) || null;
/**
 * Sort storage locations from the API: locations for filament go to state.locations (all filament selections), locations only for accessories and
 * spare parts go to state.accessoryLocations (nozzles, small parts, settings), stores for finished products only to state.productLocations.
 * @param {StorageLocation[]} items All locations from the API
 * @returns {void}
 */
function locationsSet(items) {
  const sorted = [...items].sort((a, b) => sortAZ(a.name, b.name));
  state.locations = sorted.filter((l) => !l.only_accessories && l.product_store !== 1);
  state.productLocations = sorted.filter((l) => !l.only_accessories && l.product_store === 1);
  state.accessoryLocations = sorted.filter((l) => l.only_accessories);
}
// Things kept on this device (draft of a goods receipt, stock filter, queued bookings) name storage locations. They also keep the
// numbers of those places ({ name: number }), so a rename made meanwhile is followed before the thing is used.
/**
 * The numbers of the places that stand under `location` anywhere in the value.
 * @param {any} value
 * @param {Record<string, number>} [known] numbers noted before
 * @returns {Record<string, number>}
 */
function locRemember(value, known) {
  const noted = known || {};
  if (!value || typeof value !== 'object') return noted;
  const place = typeof value.location === 'string' && [...state.locations, ...state.accessoryLocations].find((l) => l.name === value.location);
  if (place) noted[place.name] = place.id;
  for (const inner of Object.values(value)) locRemember(inner, noted);
  return noted;
}
/**
 * Give every `location` in the value the name its place has now (in place); a deleted place keeps its name, like the rolls lying there.
 * @param {any} value
 * @param {Record<string, number>|undefined} known from locRemember
 * @returns {void}
 */
function locFollow(value, known) {
  if (!known || !value || typeof value !== 'object') return;
  const id = typeof value.location === 'string' ? known[value.location] : 0;
  const place = id ? [...state.locations, ...state.accessoryLocations].find((l) => l.id === id) : null;
  if (place) value.location = place.name;
  for (const inner of Object.values(value)) locFollow(inner, known);
}
/** As locFollow, with the locations loaded anew (renamed on another device). @param {any} value @param {Record<string, number>|undefined} known @returns {Promise<void>} */
async function locCatchUp(value, known) {
  if (!known || !Object.keys(known).length) return;
  try { locationsSet(await api('GET', 'locations')); } catch { /* without the server the names stay as they are */ }
  locFollow(value, known);
}
/** Storage location with its parent locations ("shelf › compartment 2"); unknown names unchanged. @param {string|null|undefined} name @returns {string} */
function locPath(name) {
  const l = locByName(name);
  if (!l) return name || '';
  const parts = [l.name];
  for (let p = locById(l.parent_id), g = 0; p && g < 20; p = locById(p.parent_id), g++) parts.unshift(p.name);
  return parts.join(' › ');
}
/**
 * Location including all sub-locations (for filters)
 * @param {string} name Name of the storage location
 * @returns {Set<string>}
 */
function locDescendants(name) {
  const out = new Set([name]);
  while (appAddChildLocations(out)) { /* repeat until no more sub-locations are added */ }
  return out;
}
/**
 * One pass: add all locations whose parent is already in the set.
 * @param {Set<string>} out  Location names, gets extended
 * @returns {boolean} Was anything added? (then another pass is needed)
 */
function appAddChildLocations(out) {
  let added = false;
  for (const l of state.locations) {
    const p = locById(l.parent_id);
    if (p && out.has(p.name) && !out.has(l.name)) { out.add(l.name); added = true; }
  }
  return added;
}
// Occupancy: spools directly at the location + slots that sub-locations (e.g. sample compartment) occupy
// counts: optionally pre-counted spools per location (locCounts) – much faster with many locations × many spools
/** Count spools per storage location (only existing ones, not in the AMS) – preparation for locUsage(). @param {Spool[]} spools @returns {Map<string, number>} */
const locCounts = (spools) => {
  const m = new Map();
  for (const s of spools) if (s.status !== 'empty' && !s.ams_unit_id && s.location) m.set(s.location, (m.get(s.location) || 0) +
  1); return m; };
/**
 * Spools directly at a location (without empty ones and AMS).
 * @param {string} name Storage location
 * @param {Spool[]} spools All spools
 * @param {Map<string, number>|null} counts Pre-counted or null
 * @returns {number}
 */
const locDirect = (name, spools, counts) => (counts ? counts.get(name) || 0 : spools.filter((s) => s.status !== 'empty' && !s.ams_unit_id && s.location === name).length);
/** Is this a drawer for samples only? Without an own kind ticked as well. @param {StorageLocation} c @returns {boolean} */
const locSampleDrawer = (c) => c.only_status === 'sample' && !String(c.custom_kinds || '').split(',').some((id) => (state.ownKinds || []).some((k) => String(k.id) === id));
/**
 * Occupancy of a storage location: spools directly at the location plus slots that sub-locations (e.g. sample compartment) occupy.
 * @param {string} name Name of the storage location
 * @param {Spool[]} [spools=state.spools || []]
 * @param {Map<string, number>|null} [counts=null] Pre-counted spools per location (locCounts), much faster with many locations
 * @returns {AppLocUsage}
 */
function locUsage(name, spools = state.spools || [], counts = null) {
  const l = locByName(name);
  const direct = locDirect(name, spools, counts);
  const children = l ? state.locations.filter((c) => c.parent_id === l.id) : [];
  // Sub-location with the "samples only" rule (drawer): own maximum, occupies no slot in the parent, shown separately
  const samples = children.filter(locSampleDrawer);
  const kids = children.filter((c) => !locSampleDrawer(c)).reduce((s, c) => s + (c.parent_slots ?? 1), 0);
  const cap = l && l.capacity ? l.capacity : null;
  return { used: direct + kids, direct, kids, cap, free: cap !== null ? cap - direct - kids : null,
    samples: samples.map((c) => ({ name: c.name, used: locDirect(c.name, spools, counts), cap: c.capacity || null })) };
}
/**
 * Tree order: main locations, below them their sub-locations; by name, or as sorted by hand (position)
 * @param {boolean|'all'} [withAccessories] also the locations only for accessories and spare parts (nozzles); 'all': product stores too (settings)
 * @returns {Array<{ l: StorageLocation, depth: number }>}
 */
function locTree(withAccessories = false) {
  const out = [];
  const locations = withAccessories === 'all' ? locEverything() : withAccessories ? [...state.locations, ...state.accessoryLocations] : state.locations;
  const parentOf = (l) => (l.parent_id && locById(l.parent_id) ? l.parent_id : null);
  /** Storage locations that lie directly in location pid. */
  const byParent = (pid) => locations.filter((l) => parentOf(l) === pid)
    .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || sortAZ(a.name, b.name));
  /** Collect storage locations under pid in order, sub-locations right behind (at most 10 levels). */
  const walk = (pid, depth) => {
    if (depth > 10) return;
    for (const l of byParent(pid)) { out.push({ l, depth }); walk(l.id, depth + 1); }
  };
  walk(null, 0);
  return out;
}
/** Occupancy as a suffix for selection lists (" (3/10)", marked when full); empty without capacity. @param {AppLocUsage} u @returns {string} */
const capText = (u) => (u.cap !== null ? ` (${u.used}/${u.cap}${u.free <= 0 ? ', voll' : ''})` : '');
/**
 * <option> list of all storage locations as a tree (with occupancy when spools are loaded); an unknown current value stays selectable.
 * @param {string|null|undefined} current Current storage location
 * @param {boolean} [withAccessories] also offer locations only for accessories and spare parts (nozzles); never for filament
 * @returns {string} HTML
 */
function locationOptions(current, withAccessories = false) {
  const withUsage = (state.spools || []).length > 0;
  const counts = withUsage ? locCounts(state.spools) : null;
  const opts = locTree(withAccessories).map(({ l, depth }) => {
    const label = `${'   '.repeat(depth)}${depth ? '› ' : ''}${l.name}${withUsage ? capText(locUsage(l.name, state.spools, counts)) : ''}`;
    return `<option value="${esc(l.name)}"${l.name === current ? ' selected' : ''}>${esc(label)}</option>`;
  });
  const offered = locTree(withAccessories).map(({ l }) => l.name);
  opts.push(formKeptOption(current, offered, String(current)));
  // create an own location right here (audit run 6, Lb6-4: the spool dialog had no way to do so) – locations.js locationsNewInSelection
  const fresh = typeof viewerOnly === 'function' && viewerOnly() ? '' : `<option value="${LOCATION_NEW_VALUE}">+ Neuer Lagerort …</option>`;
  return `<option value="">ohne Lagerort</option>${opts.join('')}${fresh}`;
}
/** Value of the entry "+ new storage location …" in every storage location selection (placeholder, never saved) */
const LOCATION_NEW_VALUE = '__new_location__';
