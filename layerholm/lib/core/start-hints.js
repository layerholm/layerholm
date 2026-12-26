// Hints that the app start remembers for the UI (in memory only): data folder empty, old and new folder side by side.
// The setup page reads them via GET /api/auth/state (lib/auth/auth.js). Entry points: startHintSet(name, text), startHintGet(name).

/** @type {Map<string, string>} */
const hints = new Map();

/**
 * Remember a hint; an empty text deletes it.
 * @param {string} name key (for example „data-folder-empty“)
 * @param {string} text hint text (lines separated by \n)
 * @returns {void}
 */
export function startHintSet(name, text) {
  if (text) hints.set(name, text); else hints.delete(name);
}

/**
 * Remembered hint.
 * @param {string} name key
 * @returns {string} text, empty if there is none
 */
export const startHintGet = (name) => hints.get(name) ?? '';

/**
 * Fields for GET /api/auth/state: data_hint if the start reported that the data folder is empty.
 * @returns {Record<string, string>} empty if there is nothing to report
 */
export function startHintFields() {
  const text = startHintGet('data-folder-empty');
  return text ? { data_hint: text } : {};
}
