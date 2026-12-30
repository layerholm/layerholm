// Finds "number + fixed plural noun" in visible texts ("1 Rollen"): an interpolation, a shell variable or a string that is
// glued on with +, followed by a German noun in its plural form. Used by wording.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Plural forms that differ from the singular (or the singular dative). "Stück", "Zeichen", "Posten", "Drucker" and "Fehler" stay as they are. */
const PLURALS = ['Abweichungen', 'Adressen', 'Anfragen', 'Angaben', 'Angebote', 'Anhänge', 'Antworten', 'Aufgaben', 'Aufträge', 'Aufträgen', 'Ausgaben',
  'Änderungen', 'Belege', 'Belegdateien', 'Bereiche', 'Bestellungen', 'Bilder', 'Bildern', 'Buchungen', 'Bytes', 'Clips', 'Dateien', 'Dienste',
  'Dosen', 'Dreiecke', 'Dreiecken', 'Drucke', 'Drucken', 'Druckplatten', 'Druckstunden', 'Dubletten', 'Düsen', 'Einladungen', 'Einträge',
  'Einträgen', 'Einkäufe', 'Ereignisse', 'Ergebnisse', 'Ersatzteile', 'Ersetzungen', 'Etiketten', 'Fächer', 'Fächern', 'Farben', 'Fehldrucke',
  'Fehlern', 'Felder', 'Filamente', 'Filamenten', 'Fotos', 'Funktionen', 'Gäste', 'Gästen', 'Geräte', 'Geräten', 'Gruppen', 'Hinweise', 'Hinweisen',
  'Hotends', 'Jahre', 'Jahren', 'Kameras', 'Kapseln', 'Karten', 'Käufe', 'Käufen', 'Kategorien', 'Kleinteile', 'Kommentare', 'Konten', 'Kunden',
  'Laufwerke', 'Leerspulen', 'Löschungen', 'Mahnungen', 'Mails', 'Materialien', 'Meldungen', 'Minuten', 'Modelle', 'Monate', 'Monaten',
  'Nachrichten', 'Objekte', 'Orte', 'Pakete', 'Papierkorb-Einträge', 'Plätze', 'Plätzen', 'Platten', 'Positionen', 'Profile', 'Projekte', 'Proben',
  'Punkte', 'Rechnungen', 'Refills', 'Rollen', 'Schritte', 'Sekunden', 'Shops', 'Sicherungen', 'Slots', 'Sorten', 'Spalten', 'Spulen',
  'Steckdosen', 'Sternen', 'Stunden', 'Tabellen', 'Tage', 'Tagen', 'Teile', 'Teilen', 'Termine', 'Videos', 'Vorgänge', 'Vorlagen', 'Warnungen',
  'Werte', 'Werten', 'Wochen', 'Wünsche', 'Wünschen', 'Zahlungen', 'Zeilen'];
const NOUN = `(?:[A-ZÄÖÜ][A-Za-zäöüß]*-)?(?:${PLURALS.join('|')})(?![A-Za-zÄÖÜäöüß-])`;
const ADJECTIVE = '(?:[a-zäöüß]{3,}(?:e|en|er|es)\\s+){0,2}';
// between the number and the noun: tags, spaces, a line break, or the seam of two joined strings
const GAP = '(?:</?[a-z][^<>]*>|&nbsp;|\\s|[`\'"]\\s*\\+\\s*[`\'"])+';
const JS_FINDS = [
  new RegExp(`\\}${GAP}${ADJECTIVE}(${NOUN})`, 'g'),
  new RegExp(`[\\w)\\]]\\s*\\+\\s*[\`'"](?:</[a-z]+>)*\\s+${ADJECTIVE}(${NOUN})`, 'g'),
];
const SHELL_FINDS = [new RegExp(`(?:\\$\\{[^}]*\\}|\\$\\w+|%[ds\\d])\\s+${ADJECTIVE}(${NOUN})`, 'g')];
const SCANNED = ['layerholm/public', 'layerholm/lib', 'layerholm/gateway', 'layerholm/shared', 'layerholm/ai', 'layerholm/server.js',
  'layerholm/helper', 'layerholm/docker-entrypoint.sh', 'layerholm/install.sh', 'layerholm/https-setup.sh', 'layerholm/https-ddnss.sh',
  'layerholm/start-windows.ps1', 'layerholm/uninstall-windows.ps1', 'tools/windows', 'tools/proxmox'];
const SKIPPED = new Set(['legacy', 'node_modules', 'gen', 'vendor', 'data']);

/** All files below a path that can carry texts. @param {string} rel path below the repository @returns {string[]} */
export function textFiles(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return [];
  if (fs.statSync(full).isFile()) return [rel];
  return fs.readdirSync(full, { withFileTypes: true })
    .filter((e) => (e.isDirectory() ? !SKIPPED.has(e.name) : /\.(js|mjs|py|html|sh|ps1|iss)$/.test(e.name)))
    .flatMap((e) => textFiles(`${rel}/${e.name}`));
}

/** Comment lines do not show up on screen. @param {string} line */
const isComment = (line) => /^\s*(\/\/|\*|\/\*|#)/.test(line);

/**
 * Branches that only run for a number other than 1: the many-form of plural(), the else of "=== 1 ?" and the then of "> 1 ?".
 * The backtick in each pattern is the start of the string that holds the find.
 */
const GUARDED = [/(?:plural|Plural)\(.*,\s*'[^']*',\s*`[^`]*$/, /===? 1 \?.*: `[^`]*$/, /> 1 \? [^`]*`[^`]*$/];

/** Is the number a constant of at least 2, for example ${MAX_PHOTOS}? @param {string} before text in front of the noun @param {Set<string>} constants */
const isFixed = (before, constants) => constants.has(/\$\{([A-Z][A-Z0-9_]*)\}(?:<[^<>]*>|\s|[a-zäöüß]+ )*$/.exec(before)?.[1] ?? '');

/** Names of the number constants that are 2 or more everywhere they are declared. @param {string[]} texts @returns {Set<string>} */
export function largeConstants(texts) {
  const found = new Map();
  for (const text of texts) {
    for (const [, name, value] of text.matchAll(/(?:const |, )([A-Z][A-Z0-9_]*) = (\d[\d_]*)(?=\s*[;,])/g)) {
      found.set(name, Math.min(found.get(name) ?? Infinity, Number(value.replaceAll('_', ''))));
    }
  }
  return new Set([...found].filter(([, value]) => value >= 2).map(([name]) => name));
}

/**
 * The line up to the noun, with the line before it if that one stops in the middle of a call or branch.
 * @param {string[]} lines
 * @param {number} line
 * @param {string} start
 */
const beforeText = (lines, line, start) => (/[,(?:]\s*$/.test(lines[line - 2] ?? '') ? `${lines[line - 2]} ${start.trim()}` : start);

/** Is this find harmless (comment, guarded branch or fixed number)? @param {string} line @param {string} before @param {Set<string>} constants */
const isHarmless = (line, before, constants) => isComment(line) || GUARDED.some((g) => g.test(before)) || isFixed(before, constants);

/** A drawn icon (public/icons.js) as it stands in the source of a page; the lines stay where they are. */
const DRAWING = /\$\{\s*iconHtml\([^()]*\)\}|(?:' \+\s*)?iconHtml\('[a-z-]+'\) \+\s*'?/g;
/** A sign in place of the drawing; the line breaks inside it stay. @param {string} found */
const drawingSign = (found) => `§${'\n'.repeat(found.split('\n').length - 1)}`;
/**
 * Finds in one text.
 * @param {string} text source text
 * @param {string} file file name (decides the syntax)
 * @param {Set<string>} [constants]
 * @returns {{ line: number, noun: string, text: string }[]}
 */
export function findsIn(source, file, constants = new Set()) {
  const text = source.replace(DRAWING, drawingSign); // a drawing in front of a label is no number
  const patterns = /\.(sh|ps1|iss)$/.test(file) ? SHELL_FINDS : JS_FINDS;
  const lines = text.split('\n');
  const out = new Map();
  for (const m of patterns.flatMap((pattern) => [...text.matchAll(pattern)])) {
    const at = m.index + m[0].length - m[1].length;
    const line = text.slice(0, at).split('\n').length;
    const before = beforeText(lines, line, text.slice(text.lastIndexOf('\n', at) + 1, at));
    if (!isHarmless(lines[line - 1], before, constants)) out.set(at, { line, noun: m[1], text: lines[line - 1].trim() });
  }
  return [...out.values()];
}

/** Every find in the repository. @returns {{ file: string, line: number, noun: string, text: string }[]} */
export function allFinds() {
  const sources = SCANNED.flatMap(textFiles).map((file) => ({ file, text: fs.readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n') }));
  const constants = largeConstants(sources.map((s) => s.text));
  return sources.flatMap(({ file, text }) => findsIn(text, file, constants).map((f) => ({ file, ...f })));
}
