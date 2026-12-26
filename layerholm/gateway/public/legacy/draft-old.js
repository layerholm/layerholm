'use strict';
// Prefix: guestOld
// Draft of a wish from the time before the English names (browser storage key and field names are data of the old pages). A tab that stayed
// open over the update still holds such a draft; it is read once, translated and removed. Loaded before guest-new.js, which calls
// guestOldDraftRead() and guestOldDraftRemove() only if they exist. Delete this file with its entries in guest-api.js and guest.html when old tabs are no longer a concern.
/** Storage key of the old draft */
const GUEST_OLD_DRAFT_KEY = 'gp_entwurf';
/** Storage key of a draft that already has today's field names */
const GUEST_OLD_DRAFT_KEY_EN = 'gp_draft';
/** Old field name -> new field name of the draft. */
const GUEST_OLD_DRAFT_RENAMES = {
  'anfrage_id': 'request_id', 'schritt': 'step', 'titel': 'title', 'farben': 'colors', 'anzahl': 'quantity', 'zweck': 'purpose', 'beraten': 'advise',
  'antworten': 'answers', 'frage': 'question', 'vorschlag': 'suggestion', 'notiz': 'note', 'wunsch_bis': 'wanted_by', 'datei': 'file', 'bilder': 'images',
  'fest': 'sent', 'direkt': 'direct',
};
/** The same for the answer of the advice inside the old draft. */
const GUEST_OLD_ADVICE_RENAMES = {
  'rueckfrage': 'query', 'vorschlag': 'suggestion', 'alternativen': 'alternatives', 'begruendung': 'rationale', 'katalog_version': 'catalog_version',
};
/** The same for the file of the old draft. */
const GUEST_OLD_FILE_RENAMES = { 'groesse': 'size', 'grund': 'reason' };

/**
 * Names of an object renamed with a table (unknown names stay).
 * @param {any} object
 * @param {Record<string, string>} table
 * @returns {any}
 */
function guestOldRename(object, table) {
  if (!object || typeof object !== 'object' || Array.isArray(object)) return object;
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [Object.hasOwn(table, key) ? table[key] : key, value]));
}

/** Draft of the time before the English names, translated; null when there is none. @returns {any} */
function guestOldDraftRead() {
  const english = JSON.parse(sessionStorage.getItem(GUEST_OLD_DRAFT_KEY_EN) || 'null');
  if (english) return english;
  const old = JSON.parse(sessionStorage.getItem(GUEST_OLD_DRAFT_KEY) || 'null');
  if (!old || typeof old !== 'object') return null;
  const draft = guestOldRename(old, GUEST_OLD_DRAFT_RENAMES);
  draft.suggestion = guestOldRename(draft.suggestion, GUEST_OLD_ADVICE_RENAMES);
  draft.file = guestOldRename(draft.file, GUEST_OLD_FILE_RENAMES);
  return draft;
}

/** Remove the old draft from browser storage. @returns {void} */
function guestOldDraftRemove() {
  sessionStorage.removeItem(GUEST_OLD_DRAFT_KEY);
  sessionStorage.removeItem(GUEST_OLD_DRAFT_KEY_EN);
}
