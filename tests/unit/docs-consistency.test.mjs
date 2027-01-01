// Docs and printed paths say what the app does

import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { infoFrame } from '../../layerholm/lib/guests/guest-data.js';
import { placesFrom } from '../../layerholm/lib/gateway/gateway-info.js';
import { BEFORE_DAYS } from '../../layerholm/lib/db/names-before.js';
import { backupMonths } from '../../layerholm/lib/core/retention.js';
import { OLD_ROLLBACK_COPY, OLD_SUFFIX_RENAME, OLD_SUFFIX_ROLLBACK } from '../legacy/old-file-names.mjs';

// ---------- doc install tests ----------
// Documentation after the installation tests (17.12.2026, rel-doku): the texts say what the code does.

/** @param {string} rel path from the repository root @returns {string} file content */
const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

// source guard: sentences of the setup guide
test('E2: moving a package into an installation with an account names what stays and what is replaced', () => {
  const setup = read('docs/setup.md');
  assert.doesNotMatch(setup, /Was dort stand, wird ersetzt/, 'control: the old, wrong sentence is gone');
  assert.match(setup, /\*\*Es bleiben\*\*[^\n]*Rechnungen, Zahlungen und Mahnungen/);
  assert.match(setup, /vollständigen Umzug[^\n]*\*Willkommen › Daten einspielen\*/);
  // that accounts, invoices and guests really stay is run in tests/restore-stock-test.mjs, restore-current-test.mjs and guest-restore-test.mjs
});

// source guard: the same instruction in three guides and in one app text
test('E4: switching the gateway on under Linux is described in full, without a wait of a minute (einrichtung B)', () => {
  const steps = /GATEWAY_ENABLED=1[^\n]*systemctl enable --now layerholm-gateway/;
  assert.match(read('docs/setup.md'), /\/var\/lib\/layerholm-gateway\/gateway\.env/);
  for (const rel of ['docs/setup.md', 'docs/handbook.md', 'layerholm/OPERATION.md']) {
    assert.match(read(rel), steps, rel);
    assert.doesNotMatch(read(rel), /etwa eine Minute lang „Pforte nicht erreichbar“/, rel);
    assert.match(read(rel), /innerhalb weniger Sekunden/, rel);
  }
  assert.doesNotMatch(read('layerholm/public/gateway-guests.js'), /etwa eine Minute/);
  assert.match(read('layerholm/public/gateway-guests.js'), /innerhalb weniger Sekunden/);
  // that the installer writes GATEWAY_ENABLED=0, the line the text names, is run in tests/unit/install-gateway.test.mjs
});

// source guard: encryption texts in the guides and in the backup page
test('E1, F3: the encryption texts say that old packages and the receipt archive stay unencrypted', () => {
  for (const rel of ['docs/setup.md', 'docs/handbook.md', 'layerholm/INSTALLATION.md']) {
    const text = read(rel);
    assert.match(text, /Pakete und `before-…`-Dateien \(früher `vorher-…`\) von vor dem Einschalten bleiben unverschlüsselt liegen/, rel);
    assert.match(text, /auf dem NAS-Ziel/, rel);
  }
  const app = read('layerholm/public/backup.js');
  assert.match(app, /id="backup-crypt-stays"[\s\S]*Das Belegarchiv bleibt immer unverschlüsselt/);
  assert.doesNotMatch(app, /Ältere Pakete bleiben mit dem Passwort/, 'control: the sentence that promised too much is gone');
});

// source guard: commands the operator types, printed in the guide
test('removal: the leftovers and their commands stand in the guide', () => {
  const guide = read('layerholm/OPERATION.md');
  assert.match(guide, /clamav-freshclam avahi-daemon\.socket avahi-daemon/);
  assert.match(guide, /\/etc\/apt\/sources\.list\.d\/nodesource\.\*/);
  assert.match(guide, /preferences\.d\/nodejs \/etc\/apt\/preferences\.d\/nsolid/, 'the pin file is called nodejs on a real Debian 12');
  assert.doesNotMatch(guide, /preferences\.d\/nodesource/, 'control: the wrong file name is gone');
  assert.match(read('docs/setup.md'), /Wieder entfernen \(Linux, Proxmox\)/);
});

// source guard: folder and command named in the setup message and the guides
test('Windows removal: README, setup text and guides name the guest folder and how to remove it', () => {
  const iss = read('tools/windows/layerholm.iss');
  assert.match(iss, /Layerholm-Gateway\. Wenn du die Daten nicht mehr brauchst, lösche die Ordner von Hand/, 'the message at the end of the setup');
  for (const rel of ['README.md', 'docs/setup.md', 'layerholm/INSTALLATION.md']) {
    const text = read(rel);
    assert.match(text, /C:\\ProgramData\\Layerholm-Gateway/, rel);
    assert.match(text, /Remove-Item -Recurse -Force 'C:\\ProgramData\\Layerholm-Gateway'/, rel);
  }
});

// source guard: statements about what was tested must not come back
test('stale test statements are gone, what is still untested stays named', () => {
  const guide = read('layerholm/INSTALLATION.md');
  const stale = [
    /Nicht an echtem Windows geprüft/, /Nicht an echtem Docker geprüft/, /Nicht an echtem Gerät geprüft\.\*\* \(Windows-Test-VM/,
    /Die Windows-Test-VM steht aus/, /Auf echtem Windows ungeprüft/, /nicht an echtem Windows geprüft/,
  ];
  for (const pattern of stale) {
    assert.doesNotMatch(guide, pattern, String(pattern));
  }
  assert.doesNotMatch(read('docs/setup.md'), /noch nicht an einem echten Windows geprüft/);
  assert.doesNotMatch(read('README.md'), /Docker mit Compose v1/);
  assert.match(guide, /Auf Windows 11 geprüft/);
  assert.match(guide, /Auf Debian 12 mit Docker geprüft/);
  assert.match(read('README.md'), /\*\*Ungeprüft:\*\* ARM und NAS[^\n]*Ubuntu und der Raspberry Pi/);
  // the finished image ran on a test machine (26.12.2026)
  assert.doesNotMatch(read('README.md'), /hat noch niemand geladen|\*\*Ungeprüft:\*\*[^\n]*ghcr\.io/);
  assert.match(guide, /\*\*Raspberry Pi:\*\* Nicht an echtem Gerät geprüft/);
});

// source guard: sentences of the two guides about the time zone
test('time zone: the guides name the setting in the app, the order of precedence and the way back', () => {
  const guide = read('layerholm/OPERATION.md');
  assert.match(guide, /Einstellungen › Zeitzone/);
  assert.match(guide, /Einstellung in der App, dann `TZ_DISPLAY` aus der Umgebung, dann `Europe\/Berlin`/);
  assert.match(guide, /geht beim Update verloren, weil das Setup die Datei neu schreibt\. Nimm die Einstellung in der App/);
  assert.match(guide, /Eine ältere Fassung kennt die Einstellung nicht/);
  const setup = read('docs/setup.md');
  assert.equal((setup.match(/\*\*Zeitzone[^*]*:\*\*/g) || []).length, 3, 'Windows, Docker and Home Assistant');
  assert.equal((setup.match(/Einstellungen › Zeitzone/g) || []).length, 3);
  assert.match(setup, /gilt die Zone des Supervisors/);
  // the behaviour the texts describe (setting, precedence, way back) is run in tests/zone-setting-test.mjs and tests/unit/time-and-period.test.mjs
});

// ---------- menu paths ----------
// Menu paths that scripts and docs print ("Einstellungen › …", "Mehr › …") must match the menu of the app. The names come from the code of the pages.
// Scripts: every path is listed here with the place that draws each step, so a moved button or a renamed group turns this red. Docs and help: the first step
// must be a real name; paths of other programs (Windows, Home Assistant, the printer) are listed with their owner. Chapter numbers that scripts cite are checked too.

/** Root of the repository. */
const ROOT = new URL('../../', import.meta.url);
/** Read a file of the repository. */
const readMenuPaths = (file) => readFileSync(new URL(file, ROOT), 'utf8');
/** Read a page file of the app. */
const publicFile = (name) => readMenuPaths(`layerholm/public/${name}`);
/** All files of a folder that end like this (relative to the root). */
const filesIn = (folder, ending) => readdirSync(new URL(`${folder}/`, ROOT)).filter((n) => ending.test(n)).map((n) => `${folder}/${n}`);

/** Titles of the settings groups and of the headings above them, and of the tiles and groups of „Mehr“. */
function menuNames() {
  const settings = publicFile('settings.js'), more = publicFile('more.js').split('const MORE_GROUPS')[0]; // after it: the list of the search, not the menu
  const inSettings = [...settings.matchAll(/grpOpen\('[a-z]+', '[^']*', (?:'([^']+)'|"([^"]+)")/g)].map((m) => m[1] || m[2]);
  inSettings.push(...[...settings.matchAll(/settingsHead\('([^']+)'\)/g)].map((m) => m[1]), 'Kosten', 'Drucker & Mehrfarb-Einheiten');
  const tiles = [...more.matchAll(/\['#[^']*', '[^']*', '([^']+)'/g)].map((m) => m[1]);
  const groups = [...more.matchAll(/^\s*\['([A-ZÄÖÜ][^'#]*)', \[/gm)].map((m) => m[1]);
  return { 'Einstellungen': [...new Set(inSettings)], 'Mehr': [...new Set([...tiles, ...groups, 'Einstellungen'])] };
}

/** Paths of other programs that share the word "Einstellungen": the text after it starts like this. */
const OTHER_PROGRAMS = {
  'Add-ons': 'Home Assistant', 'Apps': 'Windows', 'Netzwerk': 'display of the printer, Windows', 'DNS-Einstellungen': 'router', 'Spoolman': 'OrcaSlicer',
  'Application Keys': 'OctoPrint', 'Geräte &': 'Home Assistant', 'System › Speicher': 'Home Assistant', 'Personen': 'Home Assistant',
  'Konfigurieren': 'Bambu Studio', 'Materialien': 'Bambu Studio', 'höchstens': 'sentence in the handbook',
};
/** Short names used in running text; each is the start of a real group or tile name. */
const SHORT = ['Datensicherung', 'Benachrichtigungen', 'Drucker', 'Strom', 'Einkauf', 'Rechnungen', 'Sorten', 'Etiketten', 'Projekte', 'Tafel', 'Inventur',
  'Hilfe', 'Handbuch', 'Wartung', 'Funktionen', 'Konto', 'Mein', 'Status']; // the last one: messages of the app still use it

/** Every "Einstellungen › x" / "Mehr › x" of a text: { menu, rest }. Markup is removed first. */
function pathsOf(text) {
  const plain = text.replace(/<[^>]+>/g, '').replace(/&amp;|&&/g, '&').replace(/&rsaquo;/g, '›').replace(/\*+/g, '');
  return [...plain.matchAll(/(?<![\p{L}-])(Einstellungen|Mehr) ?[›→] ?([^\n"'`)\]]*)/gu)].map((m) => ({ menu: m[1], rest: m[2].replace(/^[„]/, '').trim() }));
}

const DOCS = ['layerholm/INSTALLATION.md', 'layerholm/OPERATION.md', 'layerholm/LEGACY-NAMES.md',
  'docs/setup.md', 'docs/handbook.md', 'docs/introduction.md', 'docs/quickstart.md', 'README.md', 'homeassistant/layerholm/DOCS.md',
  'scale/README.md', 'scale/BUILD.md', ...filesIn('layerholm/public', /\.js$/), ...filesIn('layerholm/lib/core', /\.js$/)];

// source guard: checks that the name extraction from settings.js and more.js still finds the real menu names the two tests below compare with
test('the menu names are read from the code', () => {
  const names = menuNames();
  for (const name of ['Konto & Benutzer', 'Funktionen', 'Datensicherung & Export', 'Drucken für andere']) assert.ok(names['Einstellungen'].includes(name), name);
  for (const name of ['Gäste', 'Status & Updates', 'Auswertung', 'Drucken', 'Papierkorb']) assert.ok(names['Mehr'].includes(name), name);
});

/** The paths of a text whose first step is no name of the app. */
function wrongPaths(text, names) {
  return pathsOf(text).filter(({ menu, rest }) => {
    if (!rest || rest.startsWith('…') || rest.startsWith('${')) return false;
    /** Does the path start with one of these names? */
    const start = (list) => list.some((name) => rest.startsWith(name));
    return !start(names[menu]) && !start(SHORT) && !start(Object.keys(OTHER_PROGRAMS));
  }).map(({ menu, rest }) => `${menu} › ${rest.slice(0, 50)}`);
}

// source guard: every menu path printed in documentation, help and app texts must name a real entry; the texts are the subject
test('docs, help and app texts name menu entries that exist', () => {
  const names = menuNames();
  assert.deepEqual(DOCS.flatMap((file) => wrongPaths(readMenuPaths(file), names).map((p) => `${file}: ${p}`)), []);
  assert.equal(wrongPaths('Geh zu *Einstellungen › Gibtesnicht*', names).length, 1, 'counterproof');
  assert.equal(wrongPaths('<span class="ui">Mehr › Pforte</span>', names).length, 1, 'counterproof');
});

/**
 * Every menu path of a script: the steps with the file that draws each of them and the text that is there.
 * @type {Array<[string, Array<[string, string]>]>}
 */
const SCRIPT_PATHS = [
  ['Einstellungen › Benachrichtigungen & E-Mail › Adresse der App', [['settings.js', "'Benachrichtigungen & E-Mail'"], ['settings.js', '>Adresse der App ']]],
  ['Einstellungen › Lager › QR-Codes und NFC', [['settings.js', "'Lager', 'Lagerorte, QR-Codes"], ['settings.js', '<span>QR-Codes und NFC</span>'],
    ['qr-print.js', 'QR-Codes und NFC']]],
  ['Einstellungen › Datensicherung & Export (Verschlüsselung', [['settings.js', "'Datensicherung & Export'"]]],
  ['Einstellungen › Datensicherung & Export › Stand vorher', [['settings.js', "'Datensicherung & Export'"], ['settings-events.js', 'Stand vorher']]],
  ['Einstellungen › Datensicherung & Export › Umziehen › Umzugspaket herunterladen', [['settings.js', "'Datensicherung & Export'"], ['settings.js', '<span>Umziehen ('],
    ['settings.js', 'Umzugspaket herunterladen</a>']]],
  ['Einstellungen › Konto & Benutzer › Erreichbar', [['settings.js', "'Konto & Benutzer'"], ['auth-ui.js', '<span>Erreichbar</span>']]],
  ['Einstellungen › Funktionen', [['settings.js', "'Funktionen'"]]],
  ['Mehr › Status', [['more.js', "'#status', 'status', 'Status & Updates'"]]],
  ['Mehr › Gäste › Fristen und Löschungen › Gast-Zugang neu aufbauen', [['more.js', "'#guests', 'guests', 'Gäste'"], ['gateway-guests.js', "'Fristen und Löschungen'"],
    ['gateway-guests.js', 'deadlines: rebuildArea'], ['gateway-rebuild.js', 'Gast-Zugang neu aufbauen']]],
];
const SCRIPTS = [...filesIn('layerholm', /\.(sh|ps1|cmd)$/), ...filesIn('layerholm/gateway', /\.sh$/), ...filesIn('tools/windows', /\.(iss|ps1|cmd)$/),
  ...filesIn('tools/proxmox', /\.sh$/)];

/** The listed path a printed path starts with; the quotes of „Stand vorher“ are dropped. */
const listed = (printed) => SCRIPT_PATHS.find(([name]) => printed.replace(/[„“"]/g, '').startsWith(name));

// source guard: menu paths printed by install scripts, listed with the file that draws each step; a script cannot be clicked through the app
test('every menu path a script prints is listed, and each step is where the path says', () => {
  const printed = SCRIPTS.flatMap((file) => pathsOf(readMenuPaths(file)).filter(({ rest }) => !Object.keys(OTHER_PROGRAMS).some((o) => rest.startsWith(o)))
    .map(({ menu, rest }) => ({ file, printed: `${menu} › ${rest}` })));
  assert.ok(printed.length >= 8, 'the search finds the paths');
  assert.deepEqual(printed.filter((p) => !listed(p.printed)).map((p) => `${p.file}: ${p.printed}`), []);
  assert.equal(listed('Einstellungen › Drucken für andere › Pforte neu aufbauen'), undefined, 'counterproof: the old wrong path');
  for (const [name, steps] of SCRIPT_PATHS) for (const [file, text] of steps) assert.ok(publicFile(file).includes(text), `${name}: ${text} in ${file}`);
});

/** Chapter numbers of the setup booklet that scripts may cite, with a word of the chapter title. */
const CHAPTERS = { 11: 'HTTPS', 12: 'HTTPS' };

// source guard: chapter numbers printed by scripts must match the headings of the setup booklet
test('chapters that scripts cite exist and are about that', () => {
  const booklet = readMenuPaths('docs/setup.md');
  const cited = SCRIPTS.flatMap((file) => [...readMenuPaths(file).matchAll(/Kapitel (\d+)/g)].map((m) => ({ file, chapter: Number(m[1]) })));
  assert.ok(cited.length >= 2, 'the search finds the citations');
  for (const { file, chapter } of cited) {
    assert.ok(CHAPTERS[chapter], `${file}: Kapitel ${chapter} is not listed here`);
    assert.match(booklet, new RegExp(`^## ${chapter}\\. .*${CHAPTERS[chapter]}`, 'm'), `${file}: Kapitel ${chapter}`);
  }
});

// ---------- retention text ----------
// Retention statements in the texts match the code (k12d2-2, k12d2-3, k12d2-6): copies before updates and rollback, backup months, processing register.

const ROOT_RETENTION_TEXT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @param {string} rel @returns {string} */
const readRetentionText = (rel) => fs.readFileSync(path.join(ROOT_RETENTION_TEXT, rel), 'utf8');
const WHO = { workshop: 'W', contact: 'k@example.invalid' };
/** @param {number} months @returns {string} */
const backupLine = (months) => infoFrame(WHO, { backupMonths: months }).retention_periods.find((f) => f.what.startsWith('Sicherungen'))?.deadline ?? '';

test('k12d2-2: the disclosure names the 90 days of the update and rollback copies and no longer "höchstens fünf"', () => {
  const line = backupLine(13);
  assert.ok(line.includes(`${BEFORE_DAYS} Tage`), line);
  assert.match(line, /Rückweg/);
  assert.doesNotMatch(line, /höchstens fünf/);
  assert.ok(placesFrom(true).backups[0].includes(`${BEFORE_DAYS} Tage`));
});

// source guard: texts. The privacy text and the processing register are read by people; their limits are compared with the constant of the code
test('k12d2-2: privacy text of the gateway and the processing register say the same as the code', () => {
  const gateway = readRetentionText('layerholm/gateway/public/privacy-text.js');
  const register = readRetentionText('docs/legal/PROCESSING-RECORD.md');
  for (const [name, text] of [['privacy-text.js', gateway], ['PROCESSING-RECORD.md', register]]) {
    assert.doesNotMatch(text, /höchstens fünf/, `${name}: the "five copies" claim is gone`);
    assert.ok(text.includes(`${BEFORE_DAYS} Tage`), `${name}: ${BEFORE_DAYS} Tage`);
    assert.match(text, /Rückweg/, name);
  }
  assert.match(gateway, /Fotos/, 'the word "Fotos" stays in the gateway text (photo attachments planned)');
});

// source guard: texts. The processing register is a legal document; every kind of kept copy has to be named in it
test('k12d2-6: the processing register lists app accounts, KI queue mails, rollback copies, aside tables and env file copies', () => {
  const register = readRetentionText('docs/legal/PROCESSING-RECORD.md');
  for (const needle of ['Benutzerkonten der App', 'ai_jobs.mail', OLD_ROLLBACK_COPY, '_aside_', OLD_SUFFIX_RENAME, OLD_SUFFIX_ROLLBACK, 'SMB_PASSWORD']) {
    assert.ok(register.includes(needle), needle);
  }
});

test('k12d2-3: the disclosure derives the backup months from the settings; Gegenprobe: the default stays at 13', () => {
  assert.match(backupLine(13), /13 Monate/);
  assert.match(backupLine(Number.NaN), /13 Monate/);
  const yearly = backupMonths({ backup_levels: { local: { daily: 0, weekly: 0, monthly: 0, yearly: 2 } } });
  assert.equal(yearly, 24);
  assert.match(backupLine(yearly), /24 Monate/);
  assert.doesNotMatch(backupLine(yearly), /13 Monate/);
  assert.match(placesFrom(true, yearly).backups[0], /24 Monate/);
  assert.match(placesFrom(false).backups[0], /13 Monate/);
});

// source guard: agreement of licence text, image workflow and Dockerfile; all three are only read, never run here
test('k12d2-4: LICENSES.md matches the image workflow (the image is distributed) and has the to-do section before the first release', () => {
  const licenses = readRetentionText('docs/legal/LICENSES.md');
  const workflow = readRetentionText('.github/workflows/docker-image.yml');
  assert.match(workflow, /ghcr\.io\/layerholm\/layerholm/);
  assert.doesNotMatch(licenses, /Bisher wird nur das Dockerfile geliefert/);
  assert.match(licenses, /verteilt diese Pakete mit/);
  assert.match(licenses, /### Vor der ersten Veröffentlichung des Abbilds zu erledigen/);
  for (const needle of ['Quellcode-Angebot', 'Lizenzliste', 'org.opencontainers.image.licenses']) assert.ok(licenses.includes(needle), needle);
  for (const pkg of ['samba-client', 'ffmpeg', 'clamav']) assert.ok(readRetentionText('layerholm/Dockerfile').includes(pkg) && licenses.includes(pkg), pkg);
});

// A relative link in a guide becomes an address on the computer that built the PDF
test('PDF guides: no link leads to a folder of the computer they were built on', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const pdfs = ['booklets', 'layerholm/public'].flatMap((dir) => readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.pdf')).map((f) => `${dir}/${f}`));
  assert.ok(pdfs.length >= 4, 'control: the guides are there'); // a fresh clone only has the four the app serves
  for (const pdf of pdfs) assert.doesNotMatch(readFileSync(path.join(root, pdf), 'latin1'), /\/URI \(file:/, pdf);
});

// source guard: the built PDF is the product; the two pictures of step 2 once slipped alone onto a page of their own
test('PDF quick start: four pages, one per step', () => {
  const pdf = readFileSync(new URL('../../layerholm/public/schnellstart.pdf', import.meta.url), 'latin1');
  assert.equal((pdf.match(/\/Type\s*\/Page[^s]/g) || []).length, 4);
});
