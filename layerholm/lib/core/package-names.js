// Names of the copies "state before" in the backup folder (before-<time>.db, before-update-<version>.db, before-rollback-<time>.db), of the marker
// file in a package and of the header with the package password. Until NAMES_VERSION 16 the copies began with the German prefixes, the marker was
// 'layerholm-umzug.json' and the header 'X-Paket-Passwort'. Old copies, old packages and old scripts stay readable for good (data: lib/core/legacy/package-files.json).
// The way back (lib/db/names-rollback.js) renames the copies back, because a previous version looks for the German prefixes only.
import fs from 'node:fs';
import { PHOTOS_UNKNOWN } from '../backup/photo-source.js';

const DATA = JSON.parse(fs.readFileSync(new URL('./legacy/package-files.json', import.meta.url), 'utf8'));
/** Prefixes of the copies, old → new, the longest first (so "vorher-update-" wins over "vorher-") */
const PREFIXES = /** @type {Array<[string, string]>} */ (Object.entries(DATA.beforePrefixes).sort((a, b) => b[0].length - a[0].length));
/** Prefix of a plain state copy: old and new */
export const BEFORE_PREFIX_OLD = /** @type {string} */ (PREFIXES.at(-1)?.[0]);
export const BEFORE_PREFIX = /** @type {string} */ (PREFIXES.at(-1)?.[1]);
/** Prefix of the copy made before an update */
export const UPDATE_PREFIX = /** @type {string} */ (DATA.beforePrefixes[`${BEFORE_PREFIX_OLD}update-`]);
/** Prefix of the copy made by the way back */
export const ROLLBACK_PREFIX = /** @type {string} */ (Object.values(DATA.beforePrefixes).find((p) => /rollback/.test(String(p))));
/** Regular expression source for the start of a copy name: any of the new or old prefixes */
export const BEFORE_ANY = `(?:${PREFIXES.flatMap(([old, now]) => [now, old]).map((p) => p.replace(/[-]/g, '\\-')).join('|')})`;
/** Regular expression source for the start of a nightly backup name: the current one or one of earlier versions */
export const NIGHT_STEMS = `(${['layerholm', ...DATA.nightPrefixes].join('|')})`;
/** Word of a complete backup in its file name: the current one or one of earlier versions */
export const COMPLETE_WORDS = `(${['complete', ...DATA.completeWords].join('|')})`;
/** Marker file names in a package: the current one first, then the old ones that are still read */
export const INFO_NAMES = /** @type {string[]} */ (Object.values(DATA.packageMarkers).concat(Object.keys(DATA.packageMarkers)));
/**
 * Suffixes of the marker files next to a state copy (….db.names: the state before the names migration; ….db.pending: transition not yet finished).
 * Until NAMES_VERSION 16 they were called .namen and .offen. The app writes the new ones and reads both; the way back renames them back.
 */
export const MARK_SUFFIX = /** @type {{ names: { old: string, new: string }, open: { old: string, new: string } }} */ (DATA.markerSuffixes);
/** Field of the marker file with the kind of the package before NAMES_VERSION 8 (`art`), and the word of a media package in it (`medien`) */
export const OLD_KIND_FIELD = /** @type {{ old: string, mediaKind: string }} */ (DATA.kindField);
/** Kinds of a package before NAMES_VERSION 8, old → new */
const OLD_KINDS = /** @type {Record<string, string>} */ (DATA.oldKinds);
/** Headers with the package password: the current one first, then the old ones that are still read */
export const PASSWORD_HEADERS = /** @type {string[]} */ (Object.values(DATA.headers).concat(Object.keys(DATA.headers)));

/**
 * Name of a copy (or of its marker file) with the old prefix and the old marker suffix.
 * @param {string} name file name (new or old)
 * @returns {string}
 */
export function beforeOld(name) {
  let result = name;
  for (const [old, now] of PREFIXES) if (name.startsWith(now)) { result = old + name.slice(now.length); break; }
  for (const m of Object.values(MARK_SUFFIX)) if (result.endsWith(`.db${m.new}`)) return result.slice(0, -m.new.length) + m.old;
  return result;
}

/**
 * Used only by tests.
 * Name of a copy (or of its marker file) with the new prefix and the new marker suffix.
 * @param {string} name file name (new or old)
 * @returns {string}
 */
export function beforeNew(name) {
  let result = name;
  for (const [old, now] of PREFIXES) if (name.startsWith(old)) { result = now + name.slice(old.length); break; }
  for (const m of Object.values(MARK_SUFFIX)) if (result.endsWith(`.db${m.old}`)) return result.slice(0, -m.old.length) + m.new;
  return result;
}

/**
 * Used only by tests.
 * Is this the name of a state copy (new or old prefix)?
 * @param {string} name file name
 * @returns {boolean}
 */
export const isBeforeName = (name) => PREFIXES.some(([old, now]) => name.startsWith(now) || name.startsWith(old));

/**
 * Regular expression source for the start of a copy name of one kind (new and old prefix).
 * @param {'plain'|'update'|'rollback'} kind plain state, state before an update, state set aside by the way back
 * @returns {string}
 */
function prefixesOf(kind) {
  const wanted = PREFIXES.filter(([, now]) => (kind === 'update' ? /update/.test(now) : kind === 'rollback' ? /rollback/.test(now) : !/update|rollback/.test(now)));
  return `(?:${wanted.flatMap(([old, now]) => [now, old]).map((p) => p.replace(/-/g, '\\-')).join('|')})`;
}
const STAMP = String.raw`\d{4}-\d{2}-\d{2}-\d{6}`;
/** The copy that the way back sets aside: before-rollback-YYYY-MM-DD-hhmmss.db (old: with the German word) */
export const ROLLBACK_RE = new RegExp(`^${prefixesOf('rollback')}${STAMP}\\.db$`);
/** The copy before an update: before-update-<previous version>.db */
export const UPDATE_RE = new RegExp(String.raw`^${prefixesOf('update')}[\w.-]{1,60}\.db$`);
/** Every `Stand vorher`: before-YYYY-MM-DD-hhmmss.db (with -2, -3 … for the same second), the copy before an update and the one the way back set aside */
export const PRE_RE = new RegExp(String.raw`^(?:${prefixesOf('plain')}${STAMP}(-\d+)?|${prefixesOf('update')}[\w.-]{1,60}|${prefixesOf('rollback')}${STAMP})\.db$`);
/** The plain state copy before a restore or reset, with its journal file (only the file name: the folder is the backup folder) */
export const BEFORE_PLAIN_RE = new RegExp(`^${prefixesOf('plain')}${STAMP}(-\\d+)?\\.db$`);

const SHARE_FILES = 'die Dateien im Druckordner';
const NO_FILES = 'Das Paket enthielt nur die Datenbank, keine Dateien (Modelle, Fotos, Kaufbelege, eigene Grafiken).';
/** What each package kind leaves out of the data folder, in words for the person who restored it (p14c M3) @type {Record<string, string>} */
const LEFT_OUT = {
  database: NO_FILES,
  migration: `Nicht im Paket: eigene Etiketten-Clips, Zeitraffer und ${SHARE_FILES}.`,
  night: `Nicht im Paket: Modell-Bibliothek, Druckarchiv, Warteschlange, Fotos, Clips, Zeitraffer, Modelle der Gäste und ${SHARE_FILES}.`,
  complete: `Nicht im Paket: ${SHARE_FILES}.`,
};
/** Kinds without photos and clips: the note says where to find them */
const WITHOUT_PHOTOS = ['database', 'night'];
/** Never taken over from a package: a restore keeps the trash and the change log of this installation (lib/db/trash.js) */
export const NOT_TAKEN = 'Papierkorb und Änderungsprotokoll übernimmt Layerholm aus dem Paket nicht.';
/**
 * Note about a restored package: old kind words count like the new ones; an old move package without any file held the database only
 * (the mark `only` came later).
 * @param {Record<string, any>|null} info marker file of the package
 * @param {string} kind `only` or kind of the marker file
 * @param {number} files number of files in the package
 * @param {string} [photos] see packageNote
 * @returns {string}
 */
export function packNote(info, kind, files, photos) {
  const now = OLD_KINDS[kind] || kind;
  return packageNote(now === 'migration' && !files && info?.[OLD_KIND_FIELD.old] !== undefined ? 'database' : now, photos);
}
/**
 * Sentences about what a restored package did not contain; '' for unknown kinds.
 * @param {string} kind package kind
 * @param {string} [photos] sentence that names the source of photos and clips (lib/backup/photo-source.js); without it: the old state is not known
 * @returns {string}
 */
export function packageNote(kind, photos = PHOTOS_UNKNOWN) {
  if (!Object.hasOwn(LEFT_OUT, kind)) return '';
  return [LEFT_OUT[kind], WITHOUT_PHOTOS.includes(kind) ? photos : '', NOT_TAKEN].filter(Boolean).join(' ');
}
