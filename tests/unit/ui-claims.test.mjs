// What the interface claims and shows matches the behaviour

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { source, cut } from './browser-source.mjs';
import { KEY_AAD } from '../../layerholm/lib/core/format-ids.js';

// ---------- l12 ui ----------
// Test run 12, UI agent: interface claims of the app, the guest gate and the booklets that need no browser: functions, texts and the built handbook.
// Layout, clicks, colors and served pages are measured in tests/ui-measure-l12-edge-test.mjs.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/**
 * Read a file of the project.
 * @param {string} rel
 * @returns {string}
 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('l12-8: Schritt 2 ohne Farben der Werkstatt zeigt keinen leeren Kasten, sondern einen Satz', () => {
  const t = read('layerholm/gateway/public/guest-new.js');
  const fn = t.slice(t.indexOf('function guestStep2'), t.indexOf('function guestColorsAdopt'));
  /**
   * Node dummy: name, text and appended children.
   * @param {string} tag
   * @param {string} text
   * @returns {{ tag: string, text: string, kids: any[], append: (...k: any[]) => void, value: string }}
   */
  function mk(tag, text) {
    const node = { tag, text, kids: [], append: (/** @type {any[]} */ ...k) => node.kids.push(...k), value: '' };
    return node;
  }
  const ctx = { guestE: { colors: [], quantity: 1 }, guestOpt: { colors: [], limits: { color_name: 20, quantity: 99, colors: 4 } },
    guestEl: mk, guestColorSelection: () => mk('label', ''), guestField: () => mk('input', ''), guestErrorField: () => mk('p', ''), guestColorsAdopt: () => true };
  const card = mk('section', '');
  vm.runInNewContext(`${fn}\nguestStep2(card);`, { ...ctx, card });
  assert.ok(!card.kids.some((k) => k.tag === 'fieldset'), 'kein leeres Fieldset');
  assert.ok(card.kids.some((k) => k.tag === 'p' && /noch keine Farben/.test(k.text)));
});

/** A page without a picture and with this few lines (header and footer count) is an orphan continuation. */
const MIN_PAGE_LINES = 6;

test('ad12-1: keine Seite des Handbuch-PDFs ist eine Fortsetzung mit nur ein paar Zeilen', (t) => {
  // The goal is no orphan page (chapter 27 once ran onto a page with three lines), not a fixed page count: the manual grows.
  const file = path.join(ROOT, 'layerholm/public/handbuch.pdf');
  const probe = spawnSync('pdftotext', ['-v'], { timeout: 300000, encoding: 'utf8' });
  if (probe.error) return t.skip('pdftotext fehlt (poppler-utils): Seiten lassen sich nicht lesen');
  const pdf = fs.readFileSync(file).toString('latin1');
  const pages = [...pdf.matchAll(/<<\/Type \/Page\n[\s\S]*?\nendobj/g)].map((m) => m[0]);
  // source guard: false hit. The built booklet is measured here, no source is read
  assert.ok(pages.length > 50 && pages.some((p) => !p.includes('/XObject')), 'pages found, with and without pictures');
  const short = [];
  for (let p = 1; p <= pages.length; p++) {
    if (pages[p - 1].includes('/XObject')) continue; // a page of pictures is full although it has few lines
    const text = spawnSync('pdftotext', ['-f', String(p), '-l', String(p), '-layout', file, '-'], { timeout: 300000, encoding: 'utf8' }).stdout || '';
    const lines = text.split('\n').filter((l) => l.trim()).length;
    if (lines <= MIN_PAGE_LINES) short.push(`Seite ${p}: ${lines} Zeilen`);
  }
  assert.deepEqual(short, []);
});

// source guard: the three booklet sources carry the same date line
test('Stand auf den Titelseiten aller drei Hefte ist gleich', () => {
  const dates = ['handbook', 'setup', 'introduction', 'quickstart'].map((n) => read(`docs/${n}.md`).match(/Stand (\p{L}+ 20\d\d)/u)?.[1]);
  assert.ok(dates[0], 'the handbook carries a date');
  assert.deepEqual(dates, dates.map(() => dates[0]));
});

// source guard: wording and order of one changelog entry
test('l12-3: „Was ist neu?“ nennt Handlungen zuerst und hält Entwicklerjargon im Abschnitt „Für Entwickler“', () => {
  const md = read('layerholm/CHANGELOG.md');
  const entry = md.split(/^## /m).find((e) => e.startsWith('15.12.2026'));
  const lai = entry.slice(0, entry.indexOf('### Für Entwickler'));
  assert.ok(lai.length > 0, 'Abschnitt „Für Entwickler“ fehlt');
  assert.ok(lai.indexOf('### Das musst du tun') < lai.indexOf('### Das ändert sich für dich'));
  assert.match(lai, /Nur bei Docker mit altem Ordner `daten`: prüfe die Zeile/);
  assert.ok(lai.indexOf('Docker') < 400, 'der Docker-Schritt steht gleich oben');
  for (const wort of ['API-Pfad', 'Umgebungsvariable', 'lh-offline', 'Spalten', 'Dateinamen im Browser']) assert.ok(!lai.includes(wort), wort);
});

// source guard: the texts that tell how to switch on files at the gateway name the setting and the file for every kind of installation
test('l12-4: Schalter, Gäste-Seite und Hilfe sagen, dass auch die Pforte Dateien annehmen muss, je Installationsart', () => {
  const feature = read('layerholm/lib/core/features.js');
  assert.match(feature, /Auch der Gast-Zugang muss Dateien annehmen/);
  assert.doesNotMatch(feature, /schaltet GATEWAY_FILES den Upload frei/);
  for (const text of [read('layerholm/public/gateway-guests.js'), read('layerholm/public/help-faq-1.js')]) {
    assert.match(text, /GATEWAY_FILES=1/);
    assert.match(text, /\/var\/lib\/layerholm-gateway\/gateway\.env/);
    assert.match(text, /GATEWAY_FILES: "1"/);
    assert.match(text, /Home-Assistant-Add-on/);
  }
});

// source guard: the help says in words that guests cannot upload photos (the form itself is clicked in the browser test)
test('l12-5: Hilfe sagt, dass Gäste keine Fotos hochladen können', () => {
  assert.match(read('layerholm/public/help-faq-1.js'), /Fotos können Gäste nicht hochladen/);
});

// source guard: the shown texts are the thing under test – both name the places they do not reach, with the heading of the name search
test('D1/D5: customer report and guest delete question point to the name search', () => {
  const heading = 'Datenschutz: Namen in Freitexten';
  assert.ok(read('layerholm/public/usage-kind.js').includes(`<span>${heading}</span>`));
  for (const file of ['layerholm/lib/billing/sales.js', 'layerholm/public/gateway-guests.js']) assert.ok(read(file).includes(`bei „${heading}“.`), file);
  assert.match(read('layerholm/lib/billing/sales.js'), /Nicht durchsucht sind Angaben/);
});

test('l12-9: Auskunft erklärt „Nein“ beim Passwort und fehlende Anmeldung', () => {
  const t = read('layerholm/gateway/public/guest.js');
  const konst = t.match(/const GUEST_REPORT_EXPLAINED = \{[\s\S]*?\n\};/)[0];
  const helpers = "const GUEST_REPORT_YES_NO = new Set(['has_strong_password']);\nconst GUEST_REPORT_DAYS = /_days$/;\nconst GUEST_REPORT_ISO = /^$/;\n"
    + 'const GUEST_REPORT_SEC = [1e9, 4.2e9];\nconst GUEST_REPORT_MS = 1000;\nconst GUEST_REPORT_VALUES = {};\nfunction guestReportTime() { return \'\'; }\n';
  const start = t.indexOf('function guestReportValue');
  const code = `${konst}\n${helpers}${t.slice(start, t.indexOf('\n}\n', start) + 3)}\nguestReportValue`;
  const f = vm.runInNewContext(code, {});
  assert.match(f(false, 'has_strong_password'), /Nein.*nur bei Zugang von außen/);
  assert.match(f(null, 'last_login'), /noch keine Anmeldung/);
  assert.equal(f(true, 'has_strong_password'), 'Ja');
  assert.equal(f(null, 'name'), 'nichts gespeichert');
});

// ---------- l12 polish2 ----------
// Correction round run 12 pass 2, UI (schliff2): "Was ist neu?" (What's new?), legacy use in Status, data folder hint and texts.
// Without a browser: functions run in a vm environment. Contrast, wrapping, tap targets and booklets are measured in tests/ui-measure-l12-edge-test.mjs.

/**
 * File of the project as text.
 * @param {string} part path from the project folder
 * @returns {string}
 */
function readL12Polish2(part) {
  return fs.readFileSync(new URL(`../../${part}`, import.meta.url), 'utf8');
}

/**
 * Functions of the "Was ist neu?" (What's new?) display in an environment.
 * @returns {any}
 */
function newsEnvironment() {
  const text = source('status.js');
  const ctx = vm.createContext({ esc: (/** @type {unknown} */ t) => String(t).replace(/</g, '&lt;') });
  vm.runInContext(`const STATUS_MD_LIST_ITEM = /^\\s*- /;\n${text.slice(text.indexOf('function statusMdInline'), text.indexOf('/** Remembers the version shown last'))}`, ctx);
  vm.runInContext(`${cut(text, 'function statusLegacyReadHtml')}\n${cut(text, 'function statusLegacyHtml')}`, ctx);
  return ctx;
}

test('l12d2-4: „Was ist neu?“: Entwicklerteil eingeklappt, Handlungen davor', () => {
  const ctx = newsEnvironment();
  const entry = readL12Polish2('layerholm/CHANGELOG.md').split(/^## /m).find((e) => e.startsWith('15.12.2026'));
  const html = vm.runInContext('statusMdLite', ctx)(entry);
  const dev = html.indexOf('<details class="wn-dev">');
  assert.ok(dev > 0, 'eingeklappter Abschnitt');
  assert.ok(html.indexOf('Das musst du tun') < dev && html.indexOf('Das ändert sich für dich') < dev);
  assert.ok(html.indexOf('API-Pfade umbenannt') > dev, 'Entwicklerteil steht innerhalb');
  assert.ok(html.endsWith('</details>'));
  assert.ok(!html.includes('<details') || html.indexOf('<details') === dev);
});

// source guard: wording of one changelog entry
test('l12d2-4: CHANGELOG 15.12.: Docker-Hinweis passt zum Zeitpunkt nach dem Start, Datei genannt', () => {
  const entry = readL12Polish2('layerholm/CHANGELOG.md').split(/^## /m).find((e) => e.startsWith('15.12.2026'));
  assert.doesNotMatch(entry, /bevor du startest/);
  assert.match(entry, /Nur bei Docker mit altem Ordner `daten`: prüfe die Zeile/);
  assert.match(entry, /Siehst du nach dem Update die Einrichtungsseite/);
  assert.match(entry, /Tabelle der alten Namen in `INSTALLATION.md`/);
  assert.match(entry, /löscht die Kopie nach 90 Tagen selbst/);
});

test('m12d2-V8: Statusseite zeigt legacy_use (Form aus lib/core/legacy-use.js), ohne das Feld nichts', () => {
  const ctx = newsEnvironment();
  const html = vm.runInContext('statusLegacyHtml', ctx);
  assert.equal(html(undefined), '');
  assert.equal(html({}), '');
  const shown = html({ since: '2026-12-15T10:00:00Z', api_paths: [{ old: '/api/old-glance', new: '/api/glance', count: 12 }],
    env: [{ old: 'PFORTE_AKTIV', new: 'GATEWAY_ENABLED', count: 1 }] });
  assert.match(shown, /12-mal aufgerufen/);
  assert.match(shown, /<code>\/api\/old-glance<\/code> → <code>\/api\/glance<\/code> \(12×\)/);
  assert.match(shown, /<code>PFORTE_AKTIV<\/code>/);
  assert.match(html({ since: '', api_paths: [], env: [] }), /Niemand hat eine alte Adresse der App aufgerufen/);
});

test('f12d2-5: Datenordner-Hinweis nennt die Entwarnung für Neuinstallationen zuerst', () => {
  const text = source('auth-ui.js');
  const ctx = vm.createContext({ esc: (/** @type {unknown} */ t) => String(t) });
  vm.runInContext(cut(text, 'function authDataHintHtml'), ctx);
  const html = vm.runInContext('authDataHintHtml', ctx)('Lage\nRat\nSchritt 1\nSchritt 2\nNeu installiert? Alles richtig.');
  assert.ok(html.indexOf('Neu installiert?') < html.indexOf('Lage'));
  assert.ok(html.indexOf('Lage') < html.indexOf('Schritt 1'));
});

// source guard: the backup hint must not name a container anywhere in this file
test('f12d2-12: Sicherungshinweis spricht nicht vom Container (gilt auch für Windows)', () => {
  assert.doesNotMatch(readL12Polish2('layerholm/lib/backup/backup.js'), /nur hier im Container|bleibt im Container; außerhalb/);
});

// source guard: the second sentence about missing access data is gone by name (the page itself is checked in the browser test)
test('ad12d2 Zusatz: der zweite Satz über fehlende Zugangsdaten ist weg', () => {
  assert.doesNotMatch(source('ams-graphic.js'), /lvFehltText/);
});

test('E1a: Statusseite zeigt die Vermerke der Einrichtungsskripte (scripts), ohne das Feld keine Zeile', () => {
  const html = vm.runInContext('statusLegacyHtml', newsEnvironment());
  const shown = html({ since: '2026-12-16T10:00:00Z', api_paths: [], env: [], scripts: [{ old: '--old-back', new: '--rollback', count: 2 }] });
  assert.match(shown, /Alte Namen von Skripten, Schaltern, Diensten und Dateien beim Einrichten benutzt: .*<code>--old-back<\/code> → <code>--rollback<\/code> \(2×\)/);
  assert.doesNotMatch(html({ since: '2026-12-16T10:00:00Z', api_paths: [], env: [] }), /beim Einrichten benutzt/);
  assert.doesNotMatch(html({ since: '2026-12-16T10:00:00Z', api_paths: [], env: [], scripts: [] }), /beim Einrichten benutzt/);
});

// ---------- l12d3 ui ----------
// Fixes after audit run 12, pass 3 (UI part): gateway row in Status, "What's new" without developer text, double "Neu" mark, handbook wording,
// language rule in the developer docs. Contact hint, photo note, tap areas and labels are clicked and measured in tests/ui-measure-l12-edge-test.mjs.
// Every claim has a control: the same check fails on the old state.

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Text of a repo file. @param {string} rel @returns {string} */
const readL12d3 = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

/**
 * Function source of a classic browser script, evaluated in a bare context.
 * @param {string} rel file below the repo root
 * @param {string[]} names functions (plain or async) to extract
 * @param {Record<string, any>} [globals] values the functions use
 * @returns {Record<string, any>}
 */
function load(rel, names, globals = {}) {
  const text = readL12d3(rel);
  const ctx = vm.createContext({ ...globals });
  for (const name of names) {
    const start = text.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
    assert.ok(start >= 0, `${name} in ${rel}`);
    const end = text.indexOf('\n}\n', start);
    vm.runInContext(text.slice(start, end + 3), ctx);
  }
  return Object.fromEntries(names.map((n) => [n, vm.runInContext(n, ctx)]));
}

// ---- l12d3-3: gateway row in Status ----
test('l12d3-3: Status shows a gateway row for every state; without data there is no row', () => {
  const { statusGatewayItem, statusAgoText } = load('layerholm/public/status.js', ['statusAgoText', 'statusGatewayItem'], {
    STATUS_MS_PER_MIN: 60_000, STATUS_MIN_PER_H: 60, STATUS_MIN_PER_DAY: 1440, STATUS_HOURS_AS_TIME: 48,
  });
  const NOW = 1_800_000_000_000;
  assert.equal(statusGatewayItem(null, NOW), null, 'not readable: no row');
  const off = statusGatewayItem({ enabled: false, configured: false, connected: false }, NOW);
  assert.equal(off.state, 'off');
  assert.equal(off.name, 'Gast-Zugang');
  assert.equal(statusGatewayItem({ enabled: true, configured: false, connected: false }, NOW).state, 'warn');
  const lost = statusGatewayItem({ enabled: true, configured: true, connected: false, last_error: 'Zeitüberschreitung' }, NOW);
  assert.equal(lost.state, 'warn');
  assert.match(lost.text, /nicht verbunden: Zeitüberschreitung/);
  assert.match(statusGatewayItem({ enabled: true, configured: true, connected: false, version_mismatch: true }, NOW).text, /verschiedene Fassungen/);
  const ok = statusGatewayItem({ enabled: true, configured: true, connected: true, last_sync: NOW - 5 * 60_000, gateway_files: true }, NOW);
  assert.equal(ok.state, 'ok');
  assert.match(ok.text, /an, verbunden · letzter Abgleich vor 5 Min\. · Dateien von Gästen: an/);
  assert.match(statusGatewayItem({ enabled: true, configured: true, connected: true, last_sync: null, gateway_files: null }, NOW).text, /noch kein Abgleich$/);
  assert.equal(statusAgoText(NOW - 30_000, NOW), 'gerade eben');
  assert.equal(statusAgoText(NOW - 3 * 3_600_000, NOW), 'vor 3 Std.');
  assert.equal(statusAgoText(NOW - 4 * 86_400_000, NOW), 'vor 4 Tagen');
});

// ---- l12d3-9: "What's new" has no developer text outside the developer section ----
/** Developer words that must stay inside the developer section heading. */
// the former app name is read from the fixed format bytes: it must not be written anywhere in the repository
const OLD_NAME = KEY_AAD.toString('latin1').split('-')[0];
const NIGHT_PREFIXES = JSON.parse(fs.readFileSync(new URL('../../layerholm/lib/core/legacy/package-files.json', import.meta.url), 'utf8')).nightPrefixes;
const DEV_TEXT = new RegExp(String.raw`ghcr\.io|docker login|read:packages|(?<![\w/])lib\/|\bpublic\/|${NIGHT_PREFIXES.join('|')}|${OLD_NAME}|\.test\.mjs`, 'i');
/**
 * Lines of one changelog entry that carry developer text outside its developer section.
 * @param {string} entry text after "## "
 * @returns {string[]} "title: line start"
 */
function devLines(entry) {
  const [title, ...lines] = entry.split('\n');
  let dev = false;
  const hits = [];
  for (const line of lines) {
    if (/^### /.test(line)) dev = /^### Für Entwickler/.test(line);
    else if (!dev && DEV_TEXT.test(line)) hits.push(`${title.slice(0, 40)}: ${line.slice(0, 50)}`);
  }
  return hits;
}
/**
 * Lines per changelog entry that carry developer text outside the developer section.
 * @param {string} md CHANGELOG.md
 * @returns {string[]} "title: line start"
 */
export function devTextOutside(md) {
  return md.split(/^## /m).slice(1).flatMap(devLines);
}

// source guard: the changelog the app shows
test('l12d3-9: every version of "Was ist neu?" keeps developer text in its collapsed developer section', () => {
  assert.deepEqual(devTextOutside(readL12d3('layerholm/CHANGELOG.md')), []);
  const old = '## 14.12.2026: Fertiges Docker-Abbild\n\n- **Abbild.** Das Abbild `ghcr.io/layerholm/layerholm` holt `docker compose pull`. Mit `docker login ghcr.io` anmelden.\n';
  assert.equal(devTextOutside(old).length, 1, 'control: the old Docker entry has developer text in the open part');
  assert.deepEqual(devTextOutside(`${old.split('\n\n')[0]}\n\n- Nur Docker.\n\n### Für Entwickler\n${old.split('\n\n')[1]}`), []);
});

test('l12d3-9: the viewer folds the developer section of each entry', () => {
  const { statusMdLite } = load('layerholm/public/status.js', ['statusMdBlockLineHtml', 'statusMdLite'], {
    esc: (/** @type {string} */ s) => String(s), STATUS_MD_LIST_ITEM: /^\s*- /, statusMdInline: (/** @type {string} */ s) => s,
  });
  for (const md of ['Text\n### Für Entwickler\n- `ghcr.io`\n', 'Text\n- x\n### Für Entwickler\n- `lib/x.js`\n']) {
    const html = statusMdLite(md);
    assert.match(html, /<details class="wn-dev">[\s\S]*<\/details>$/);
    assert.ok(html.indexOf('<details') < html.search(/ghcr\.io|lib\/x\.js/), 'developer text only after the fold starts');
  }
});

// source guard: no tile text of any role uses the long word again (the admin tile is measured in the browser test)
test('l12d3-8: no tile on "Mehr" says "Rechnungsausgangsbuch"', () => {
  assert.doesNotMatch(readL12d3('layerholm/public/more.js'), /Rechnungsausgangsbuch: offen/);
});

// ---- l12d3-14: double "Neu" ----
test('l12d3-14: a wish in state "Neu" with unread messages shows "Nachricht", not a second "Neu"', () => {
  const { wishNewMark } = load('layerholm/public/print-wishes.js', ['wishNewMark']);
  assert.equal(wishNewMark({ status_label: 'Neu', unread_messages: 1 }), 'Nachricht');
  assert.equal(wishNewMark({ status_label: 'Neu', unread_messages: 3 }), '3 Nachrichten');
  assert.equal(wishNewMark({ status_label: 'Angenommen', unread_messages: 1 }), 'Neu', 'other states keep the old mark');
  assert.equal(wishNewMark({ status_label: 'Geändert', unread_messages: 2 }), '2 neu');
  assert.notEqual(wishNewMark({ status_label: 'Neu', unread_messages: 1 }), 'Neu', 'control: the old code returned "Neu" here');
});

// ---- ad12d3-1: handbook ----
// source guard: the handbook names the card as the guest page does
test('ad12d3-1: the handbook names the card "Was darf es sein?", not "Meine Wünsche"', () => {
  const book = readL12d3('docs/handbook.md');
  assert.doesNotMatch(book, /Karte <b>Meine Wünsche<\/b>/);
  assert.match(book, /Karte <b>Was darf es sein\?<\/b>/);
});

// ---- j12d3-1: language rule ----
// source guard: developer docs agree on the language rule
test('j12d3-1: decisions.md and code-rules.md say the same about the language of developer docs', () => {
  for (const rel of ['docs/decisions.md', 'docs/code-rules.md']) {
    const text = readL12d3(rel);
    assert.match(text, /Entwickler-Doku|developer docs/, `${rel} names the developer docs`);
    assert.doesNotMatch(text, /Oberfläche, Meldungen und Doku (bleiben|sind) deutsch|docs (stay|are) German/, `${rel}: no claim that the docs are German`);
  }
});
