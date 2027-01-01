// One word for one thing (review run 3): a project is a „Projekt“, a run of the printer a „Druck“, the depreciation „Anteil Druckerpreis“.
// The print CSV keeps reading the old heading, the trash names every kind in German.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { source } from './browser-source.mjs';
import { categoryNow } from '../../layerholm/lib/util/util.js';
import { toRecords } from '../../layerholm/lib/util/importer.js';
import { guessMapping, KINDS } from '../../layerholm/lib/util/importer.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { TABLES } from '../../layerholm/lib/db/tables.js';
import { noteVersion } from '../../layerholm/lib/gateway/gateway-wish-send.js';

const ROOT = new URL('../../layerholm/', import.meta.url);
/** @param {string} path below layerholm/ */
const read = (path) => fs.readFileSync(new URL(path, ROOT), 'utf8');

test('print CSV: the new heading, and a file with the old one is still read', () => {
  assert.equal(KINDS.prints.labels.cost_depreciation, 'Anteil Druckerpreis €');
  for (const heading of ['Anteil Druckerpreis €', 'Abschreibung €']) {
    assert.equal(guessMapping(['Name', heading], 'prints').cost_depreciation, 1, heading);
  }
  const head = read('public/templates/import-prints.csv').split(/\r?\n/)[0].split(';');
  // source guard: the template is a shipped file, its heading is what the user downloads
  assert.ok(head.includes('Anteil Druckerpreis €') && !head.includes('Abschreibung €'));
});

/** Text without comments: line comments, block comments, SQL and HTML comments. @param {string} text */
const visible = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*(\/\/|--).*$/gm, '').replace(/\s\/\/ .*$/gm, '');
/** Lines that may say „Auftrag“: the job slip, invoice texts, search words, text recognition, orders that are no project and no print. */
const ALLOWED = new RegExp([/Auftragszettel|Wir freuen uns auf Ihren Auftrag|auftragsdatum|bestell|kw: |'auftrag |Auftragsverarbeiter/.source,
  /E-Mail-Auftrag|Löschaufträge|den Auftrag nicht|Der Auftrag war|\['Projekt', 'Aufträge'\]/.source].join('|'), 'i');

/** Shipped text files of the app and the guest gateway, without old data and search words. @returns {string[]} paths below layerholm/ */
const textFiles = () => ['lib', 'public', 'gateway/lib', 'gateway/public'].flatMap((dir) => fs.readdirSync(new URL(`${dir}/`, ROOT), { recursive: true })
  .map((name) => `${dir}/${String(name).replaceAll('\\', '/')}`)).filter((f) => /\.(js|json|html|csv)$/.test(f) && !/legacy\/|search-words|help-targets|\/vendor\//.test(f));
/** Does a line of visible text use an old word? @param {string} line */
const oldWord = (line) => (/Aufträg|Druckauftr|Auftrag(?!szettel)/.test(line) && !ALLOWED.test(line)) || /Abschreibung|[Aa]bgegeben/.test(line);

test('no visible text calls a project or a print an „Auftrag“, none says „Abschreibung“ or „abgegeben“', () => {
  const found = textFiles().flatMap((file) => visible(read(file)).split('\n').filter(oldWord).map((line) => `${file}: ${line.trim().slice(0, 120)}`));
  // source guard: the rule is about every text of the app, no single page shows them all
  assert.deepEqual(found, []);
});

test('trash: every kind that can land there has a German name', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE trash (id INTEGER PRIMARY KEY, created_at TEXT, kind TEXT, label TEXT, data TEXT, restored_at TEXT)');
  const trash = createTrash({ db, HttpError: Error, transaction: (f) => f(), deviceId: () => '' });
  const files = fs.readdirSync(new URL('lib/', ROOT), { recursive: true }).map((n) => `lib/${String(n).replaceAll('\\', '/')}`);
  const sources = files.filter((f) => f.endsWith('.js')).map(read);
  const named = sources.flatMap((s) => [...s.matchAll(/(?:trash\.put|trash\.putRow|trashRows)\('(\w+)'/g)].map((m) => m[1]));
  const kinds = [...new Set([...Object.keys(TABLES), ...named, 'products', 'product_variants'])];
  for (const kind of kinds) trash.put(kind, 'x', {});
  const without = trash.list().filter((e) => e.kind_label === e.kind).map((e) => e.kind);
  assert.deepEqual(without, []);
});

test('advice line of the gateway: the old stored line and the new one stay out of the note the guest sees', () => {
  for (const line of ['Beratung in der Pforte: Vorschlag PETG', 'Beratung im Gast-Zugang: Vorschlag PETG']) {
    assert.equal(noteVersion(`Bitte mit Ösen\n${line}`), 'Bitte mit Ösen', line);
  }
});

test('booking kinds: without selling no „Verschenkt“ beside „Weggegeben“, an old gift keeps its kind', () => {
  const page = vm.createContext({ esc: String, sells: false, Object });
  const dialogs = source('product-dialogs.js');
  const parts = [/const PRODD_KIND_WORDS = [\s\S]*?};/, /const proddKindWord = .*;/, /const proddKindOptions = [\s\S]*?join\(''\);/];
  vm.runInContext(`const prodsSells = () => sells;\n${parts.map((part) => dialogs.match(part)[0]).join('\n')}`, page);
  /** @param {string} code */
  const options = (code) => vm.runInContext(code, page);
  assert.ok(!options("proddKindOptions('opening')").includes('Verschenkt'));
  assert.ok(options("proddKindOptions('opening')").includes('Weggegeben'));
  assert.ok(options("proddKindOptions('gift')").includes('Verschenkt'), 'changing an old gift booking');
  page.sells = true;
  assert.ok(options("proddKindOptions('opening')").includes('Verschenkt'));
});

test('finished parts: without selling the column counts every piece that left, also the ones used by oneself', () => {
  const page = vm.createContext({ sells: false });
  vm.runInContext(`const prodsSells = () => sells;\n${source('product-stock.js').match(/const prodsGone = .*;/)[0]}`, page);
  /** @returns {string} */
  const gone = () => vm.runInContext('prodsGone({ sold: 1, own_use: 2, gift: 3 }).join()', page);
  assert.equal(gone(), 'Entnommen,6');
  page.sells = true;
  assert.equal(gone(), 'Verkauft,1');
});

test('nozzle costs: the new name, and a stored expense or an old CSV line with the old one counts there', () => {
  assert.equal(categoryNow('Hotends & Düsen'), 'Düsen & Hotends');
  assert.equal(categoryNow('Versand'), 'Versand');
  const rows = [['2026-01-02', 'Hotends & Düsen', 'Nozzle', '5']];
  const { items } = toRecords('costs', rows, { date: 0, category: 1, description: 2, price: 3 }, { today: () => '2026-01-02' });
  assert.equal(items[0].category, 'Düsen & Hotends');
});

test('D3: the guest reads that own notes of the workshop stay with the workshop', () => {
  for (const file of ['gateway/public/guest.js', 'gateway/public/privacy-text.js', 'public/legal-texts.js']) {
    // source guard: three shipped legal texts must carry the same sentence
    assert.match(read(file), /Eigene Notizen[^']*in denen dein Name vorkommt, (muss die Werkstatt selbst|müssen wir selbst) ändern\./, file);
  }
});

/** Names that keep the old word: Windows service and firewall rule, old folder and service, identifiers, the advice line stored in old notes. */
const KEPT_NAMES = /Layerholm Gast-Pforte|Layerholm-Pforte|LayerholmPforte|layerholm-pforte|PforteExe(Alt)?|RunOnceId: "[^"]*"|'Beratung in der Pforte:'/g;
/** Files a user reads or whose output a user sees. Developer docs, changelogs, legacy data and search words are left out. */
const USER_FILES = ['install.sh', 'docker-entrypoint.sh', 'INSTALLATION.md', 'OPERATION.md', 'server.js', 'gateway/server.js', 'gateway/gateway-https.sh',
  'gateway/HTTPS-GUIDE.md', 'gateway/package.json', '../README.md', '../SECURITY.md', '../docs/handbook.md', '../docs/setup.md', '../docs/introduction.md',
  '../docs/quickstart.md', '../docs/legal/DISCLAIMER.md', '../docs/legal/PROCESSING-RECORD.md', '../homeassistant/layerholm/DOCS.md',
  '../tools/windows/layerholm.iss', '../tools/windows/folder-change.iss', '../tools/windows/rollback-windows.ps1'];
/** Comment lines of shell, PowerShell and Inno scripts. @param {string} file @param {string} text */
const scriptText = (file, text) => (/\.(sh|ps1|iss)$/.test(file) ? text.replace(/^\s*(#|;).*$/gm, '').replace(/\s#\s.*$/gm, '') : text);

test('no script, message or user doc says „Pforte“: it is the „Gast-Zugang“', () => {
  const files = [...new Set([...USER_FILES, ...textFiles().filter((f) => !f.endsWith('.tsv'))])];
  const found = files.flatMap((file) => scriptText(file, visible(read(file))).split('\n')
    .filter((line) => /Pforte/.test(line.replace(KEPT_NAMES, ''))).map((line) => `${file}: ${line.trim().slice(0, 120)}`));
  // source guard: the messages of installers and scripts only show on a real installation
  assert.deepEqual(found, []);
});
