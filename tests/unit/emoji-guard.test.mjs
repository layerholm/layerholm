// Headings, tabs, tiles, buttons, menus and search hits carry a drawn icon (public/icons.js) or none: no new emoji in the pages.
// Signs of a state (⚠ ✓ ⛔) stay in sentences and messages; everything else needs an entry in ALLOWED with the reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
const EMOJI = /\p{Extended_Pictographic}️?/gu;
const STATE = ['⚠', '✓', '✅', '❌', '⛔', '✖'];
/** A coloured state sign right at the start of a heading, a button or a fold-out head is a symbol, not a message. */
const SIGN_AS_SYMBOL = /<(h[1-6]|button|summary)\b(?![^>]*class="notice)[^>]*>\s*(⚠|⛔|✅|❌)/u;

const OPTION = 'Auswahlliste (option): dort geht kein gezeichnetes Symbol';
const SVG = 'Text in einer SVG-Grafik: dort geht kein HTML-Symbol';
const LINK = 'Zeichen für „führt nach außen“ hinter einem Link';
const PICK = 'der Nutzer wählt das Emoji der Druck-Animation selbst';
const STATE_LINE = 'zeigt einen Zustand in einer Zeile oder Meldung';
const TITLE = 'Browser-Tab-Titel und Zeitleiste: reiner Text';
const QUOTE = 'Anleitung zitiert die Meldung, den Tab-Titel oder den Telegram-Knopf wörtlich';
/** A line of the emoji picker of the print animation (public/appearance.js, DISPLAY_EMOJI_SETS). */
const PICKER = /^\s*(\['|\+ ')/;

/** Emojis that stay: file, a piece of the line (or a pattern), why. */
const ALLOWED = [
  ['public/accessories.js', 'value="">📍', OPTION],
  ['public/forms.js', '🔒 gesperrt', OPTION],
  ['public/printer.js', 'value="new">➕', OPTION],
  ['public/invoice-ledger.js', 'value="new">➕', OPTION],
  ['public/sales.js', 'value="new">➕', OPTION],
  ['public/prints.js', '>📁 ', OPTION],
  ['public/purchase-entry.js', '`📁 ', OPTION],
  ['public/purchase-receipt-devices.js', 'const receiptDeviceNameHtml', OPTION],
  ['public/repair.js', 'const REP_ICON', OPTION],
  ['public/repair.js', 'const deviceOptions', OPTION],
  ['public/ams-graphic.js', 'const hum =', SVG],
  ['public/gfx.js', 'const hum =', SVG],
  ['public/gfx.js', 'const gfxAmsDryingLine', SVG],
  ['public/purchase-entry.js', '>ansehen ↗', LINK],
  ['public/qr-print.js', '(MakerWorld ↗)', LINK],
  ['public/repair.js', 'Ticket öffnen ↗', LINK],
  ['public/help-data.js', '↗', LINK],
  ['public/help-faq-1.js', '↗', LINK],
  ['public/appearance.js', 'DISPLAY_DEFAULT_PRINT_EMOJI =', PICK],
  ['public/gfx.js', 'u.emoji ||', PICK],
  ['public/appearance.js', PICKER, PICK],
  ['public/basics.js', '📴 Server nicht erreichbar', STATE_LINE],
  ['public/offline.js', '📴 Offline', STATE_LINE],
  ['public/label-photo.js', '🤔 KI liest', STATE_LINE],
  ['public/library-settings.js', 'job.running ? \'⏳\'', STATE_LINE],
  ['public/print-wishes.js', 'const WISH_FILE_STATE', STATE_LINE],
  ['public/settings-events.js', '⏳ Import läuft', STATE_LINE],
  ['public/print-statistics.js', '⭐', STATE_LINE],
  ['public/workshop-tablet.js', '🔴 Defekt gemeldet', STATE_LINE],
  ['public/tab-progress.js', '\'⏸\' : \'▶\'', TITLE],
  ['public/timeline.js', '▶', TITLE],
  ['public/queue.js', 'startsWith(\'🙋 \')', 'gespeicherter Name eines Druckwunschs: die Liste zeichnet stattdessen das Symbol'],
  ['public/filament-database.js', '[™®]', 'Suchmuster für Markenzeichen, nichts Sichtbares'],
  ['public/help-data.js', '▶ 42', QUOTE],
  ['lib/core/features.js', '▶ 42', QUOTE],
  ['public/help-data.js', '🧩', QUOTE],
  ['public/help-faq-1.js', '🧩', QUOTE],
  ['public/help-faq-2.js', '📴', QUOTE],
  ['public/help-faq-2.js', '🎞 Zeitraffer zeigen', QUOTE],
];
/** Does the line match an exception? @param {string} line @param {string|RegExp} part */
const matches = (line, part) => (part instanceof RegExp ? part.test(line) : line.includes(part));

/** Lines of a file without comments. @param {string} src @returns {string[]} */
function codeLines(src) {
  let block = false;
  return src.split('\n').map((line) => {
    if (block || /^\s*\/\*/.test(line)) {
      block = !line.includes('*/');
      return '';
    }
    return /^\s*(\/\/|\*\s)/.test(line) ? '' : line.replace(/\s\/\/\s.*$/, '').replace(/\/\*.*?\*\//g, '');
  });
}

/** Every file that draws pages, plus the descriptions of the features (server). @returns {string[]} paths below layerholm/ */
function pageFiles() {
  /** Scripts and pages of one folder. @param {string} dir */
  const inDir = (dir) => fs.readdirSync(path.join(APP, dir)).filter((f) => /\.(js|html)$/.test(f)).map((f) => `${dir}/${f}`);
  return [...inDir('public'), ...inDir('gateway/public'), 'lib/core/features.js'];
}

/** Emojis of the pages as [file, line number, line, emoji]. */
const found = () => pageFiles().flatMap((file) => codeLines(fs.readFileSync(path.join(APP, file), 'utf8')).flatMap((line, i) =>
  [...line.matchAll(EMOJI)].map((m) => [file, i + 1, line, m[0].replace('️', '')])));

test('no emoji stands in for an icon on the pages', () => {
  const bad = found().filter(([file, , line, sign]) => (STATE.includes(sign) ? SIGN_AS_SYMBOL.test(line)
    : !ALLOWED.some(([f, part]) => f === file && matches(line, part))))
    .map(([file, n, line, sign]) => `${file}:${n} ${sign} ${line.trim().slice(0, 90)}`);
  // source guard: forbidden pattern, an emoji in the source of a page is the fault
  assert.deepEqual(bad, [], `use iconHtml (public/icons.js) instead, or add an entry to ALLOWED with the reason:\n${bad.join('\n')}`);
});

test('every exception is still in use', () => {
  const all = found();
  const stale = ALLOWED.filter(([file, part]) => !all.some(([f, , line]) => f === file && matches(line, part)));
  // source guard: forbidden pattern, a stale exception would let a new emoji through
  assert.deepEqual(stale.map(([file, part]) => `${file}: ${part}`), []);
});
