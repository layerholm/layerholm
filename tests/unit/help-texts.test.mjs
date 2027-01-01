// Help and hint texts state what the code does

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { needs } from '../../layerholm/lib/inventory/own-clip.js';
import vm from 'node:vm';
import { MAX_FILE } from '../../tools/code-rules-extra.mjs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
import '../helpers.mjs';
import { loadScripts } from './browser-source.mjs';

// ---------- help facts ----------
// Single facts that help texts state and the code decides: button and tab names, sizes of the own clip.

/** Read a file of the program. */
const read = (file) => fs.readFileSync(new URL(`../../layerholm/${file}`, import.meta.url), 'utf8');

// source guard: the help states a size in words; needs() computes it and the text must agree
test('the help names the smallest clip face for a usual home address as the app computes it', () => {
  const need = needs('http://192.168.178.50:3000/F/E-12', 'E-12');
  /** A clip face as the help writes it. */
  const size = (mm) => `${Math.floor(mm)} × ${Math.floor(mm)} mm`;
  const help = read('public/help-faq-1.js');
  assert.equal(help.split(size(need.qr)).length - 1, 2, `code alone: ${size(need.qr)}`);
  assert.equal(help.replace(/\s+/g, ' ').split(size(need.withText)).length - 1, 2, `with number: ${size(need.withText)}`);
});

// source guard: help texts quote tab and button labels; both sides are texts
test('texts name the tab and the button as they are labelled', () => {
  const texts = ['public/help.js', 'public/help-data.js', 'lib/core/features.js'].map(read).join('\n');
  assert.ok(read('public/printer.js').includes("['record', 'Druck erfassen']"));
  assert.ok(read('public/print-archive.js').includes('In die Warteschlange</button>'));
  assert.ok(!texts.includes('Zu erfassen'), 'the tab is „Druck erfassen“');
  assert.ok(!texts.includes('Archiv › Einplanen'), 'the button is „In die Warteschlange“');
  const questions = ['public/help-faq-1.js', 'public/help-faq-2.js'].map(read).join('\n');
  assert.ok(!/Drucker › Erfassen/.test(texts + questions), 'the tab is „Druck erfassen“');
});

test('the help page offers the quick start above the frequent questions, once', () => {
  const page = loadScripts(['search-words.js', 'help.js'], {
    HELP_DATA: { topics: [], faq: [] }, MORE_GROUPS: [], MORE_PDFS: [['schnellstart.pdf', '', 'Schnellstart', '']], ROUTES: {}, document: { getElementById: () => null },
    terms: (t) => t, termsTab: () => 'AMS', termsName: () => 'AMS', feat: () => false, esc: (t) => t,
  });
  const html = page.helpOverviewHtml({ topicId: '', categories: [] });
  assert.ok(html.indexOf('schnellstart.pdf') >= 0 && html.indexOf('schnellstart.pdf') < html.indexOf('Häufige Fragen'));
  assert.equal(html.split('schnellstart.pdf').length, 2);
});

// source guard: the developer mode locks the Bambu cloud out, so the help names it only for a printer that refuses a correct code
test('the help names the Bambu developer mode only after a refusal', () => {
  const texts = ['public/help-data.js', 'public/help-faq-1.js', 'public/help-faq-2.js'].map(read).join('\n').replace(/' \+\s*'/g, '').replace(/\s+/g, ' ');
  const orders = texts.split(/(?<=\.) /).filter((s) => /schalte am Drucker|am Drucker muss/i.test(s) && s.includes('Entwicklermodus'));
  assert.equal(orders.length, 2);
  for (const s of orders) assert.match(s, /obwohl/);
});

// ---------- help split ----------
// R22: The help texts live in three files (topics, questions part 1 and 2). Checked: load order in index.html, complete list after loading,
// no file over the length limit, questions with group, question and answer.

const FILES = ['help-data.js', 'help-faq-1.js', 'help-faq-2.js'];

/**
 * Read a file from public/.
 * @param {string} name
 * @returns {string}
 */
function readSplit(name) {
  return fs.readFileSync(new URL(`../../layerholm/public/${name}`, import.meta.url), 'utf8');
}

/**
 * Run the files once; if a name from another file is missing (a glossary constant), it is set as a placeholder and false is reported.
 * @param {string[]} names Files in load order
 * @param {Record<string, any>} context Execution context
 * @returns {boolean} true if everything ran
 */
function tryRun(names, context) {
  try {
    for (const n of names) vm.runInContext(`${readSplit(n)}\n;`, context);
    return true;
  } catch (e) {
    const missing = /(\w+) is not defined/.exec(/** @type {Error} */ (e).message);
    if (!missing || missing[1] === 'HELP_DATA') throw e;
    context[missing[1]] = `<${missing[1]}>`;
    delete context.HELP_DATA;
    return false;
  }
}

/**
 * Run the files one after another like the browser.
 * @param {string[]} names Files in load order
 * @returns {{ topics: any[], faq: any[][] }}
 */
function loadHelp(names) {
  const context = /** @type {Record<string, any>} */ ({});
  vm.createContext(context);
  for (let attempt = 0; attempt < 40; attempt++) {
    if (tryRun(names, context)) return JSON.parse(vm.runInContext('JSON.stringify(HELP_DATA)', context));
  }
  throw new Error('zu viele fehlende Namen');
}

// source guard: the load order of the plain script tags is what makes the help files work in the browser
test('R22: index.html lädt die Hilfe-Dateien in der richtigen Reihenfolge vor help.js', () => {
  const order = [...readSplit('index.html').matchAll(/<script src="([^"]+\.js)"/g)].map((m) => m[1]);
  const at = FILES.map((f) => order.indexOf(f));
  assert.ok(at.every((i) => i >= 0), 'alle drei eingebunden');
  assert.ok(at[0] < at[1] && at[1] < at[2] && at[2] < order.indexOf('help.js'), 'Themen, Teil 1, Teil 2, dann help.js');
});

test('R22: nach dem Laden stehen Themen und alle Fragen in HELP_DATA, jede Frage ist vollständig', () => {
  const help = loadHelp(FILES);
  assert.ok(help.topics.length >= 20 && help.faq.length >= 200, `${help.topics.length} Themen, ${help.faq.length} Fragen`);
  for (const f of help.faq) assert.ok(f[0] && f[1] && f[2], `Frage unvollständig: ${f[1]}`);
  assert.equal(new Set(help.faq.map((f) => f[1])).size, help.faq.length, 'keine Frage doppelt');
  assert.equal(loadHelp(FILES.slice(0, 1)).faq.length, 0, 'Gegenprobe: ohne die Fragen-Dateien bleibt die Liste leer');
});

// source guard: length limit of source files
test('R22: keine der Hilfe-Dateien liegt über der Längengrenze', () => {
  for (const f of FILES) assert.ok(readSplit(f).split('\n').length <= MAX_FILE, f);
});

// ---------- help wait time ----------
// Test helper: every connection of a test script to the database waits through a short foreign lock (the running test instance writes on the side),
// instead of reporting "database is locked" right away. That was the cause of the flaky tests 'druck-erfassen', 'waage-d2' and 'zurueckspielen-aktuell'.
// Control check: without the block "ALREADY_SET" in tests/helpers.mjs the test is red (error "database is locked" at once).

const HOLD_MS = 600;

/**
 * Start a foreign process that holds the write lock for HOLD_MS.
 * @param {string} file database file
 * @returns {Promise<{ ended: Promise<void> }>} done as soon as the lock is in place; ended: the other program has let go of the file
 */
function foreignLock(file) {
  const code = `const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(process.argv[1]); d.exec('BEGIN IMMEDIATE');
    console.log('gesperrt'); setTimeout(() => { d.exec('COMMIT'); d.close(); }, ${HOLD_MS});`;
  const kind = spawn(process.execPath, ['-e', code, file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = /** @type {Promise<void>} */ (new Promise((ok) => { kind.once('exit', () => ok()); }));
  return new Promise((ok, fail) => { kind.stdout.once('data', () => ok({ ended })); kind.once('error', fail); });
}

test('Testverbindung wartet auf eine kurze Fremdsperre statt sofort zu scheitern', async () => {
  const folder = tempDir('lh-hw-');
  const file = path.join(folder, 'x.db');
  try {
    const a = new DatabaseSync(file);
    a.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (x)');
    a.close();
    const other = await foreignLock(file);
    const b = new DatabaseSync(file);
    const t0 = Date.now();
    b.prepare('INSERT INTO t VALUES (1)').run();
    assert.ok(Date.now() - t0 >= HOLD_MS / 2, 'hat tatsächlich gewartet');
    assert.equal(b.prepare('SELECT COUNT(*) AS n FROM t').get().n, 1);
    b.close();
    await other.ended; // Windows does not delete a file that is still open
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('wer busy_timeout selbst setzt, behält seinen Wert', () => {
  const b = new DatabaseSync(':memory:');
  b.exec('PRAGMA busy_timeout = 250');
  b.prepare('SELECT 1').get();
  assert.equal(b.prepare('PRAGMA busy_timeout').get().timeout, 250);
});

// ---------- separation hint ----------
// Text of the separation self-test on the guests page: it must say who checks on this kind of installation. The platform words are the ones the server sends.

/** The guests page with the two functions of the hint, without a browser. */
function page() {
  const source = read('public/gateway-guests.js');
  const part = source.slice(source.indexOf('const GUEST_ADMIN_UNCHECKED'), source.indexOf('/** Explanation for a queued block'))
    + source.slice(source.indexOf('function guestAdminSeparationHtml'), source.indexOf('/**\n * Note when the gateway rejected'));
  return vm.runInNewContext(`const guestAdminWarning = (t) => t;\n${part}\n;({ html: guestAdminSeparationHtml, texts: GUEST_ADMIN_UNCHECKED })`, {});
}
const unknown = { connected: true, self_test: { permission_system: true, separation: 'unknown', checked_at: null } };

// source guard: contract between server and page. The platform words are read from server.js; the page has to hold a text for each
test('every platform the server reports has its own text', () => {
  const server = /const PLATFORM = .*;/.exec(read('server.js'))[0];
  const words = [...server.matchAll(/'(Windows|Home Assistant|Docker|Linux)'/g)].map((m) => m[1]);
  assert.equal(words.length, 4);
  for (const word of words) assert.ok(page().texts[word], word);
});

test('only Docker and the add-on promise a check at the next start; Windows promises none', () => {
  const { html } = page();
  assert.match(html(unknown, 'Windows'), /prüft Layerholm nicht selbst/);
  assert.match(html(unknown, 'Linux'), /jedem Update/);
  assert.doesNotMatch(html(unknown, 'Linux'), /nächsten Start/);
  assert.match(html(unknown, 'Docker'), /beim Start des Containers/);
  assert.match(html(unknown, 'Home Assistant'), /Add-on/);
});

// ---------- login http hint ----------
// Login page over http (round 11, H6): visible notice when the page is unencrypted and does not come from localhost.
// The login itself works over http (cookie without Secure, tests/login-protection-test.mjs); only functions that the browser ties to HTTPS are missing.
// Counter-check: without authWithoutHttps() in public/auth-ui.js (old state) this test is red.

const source = fs.readFileSync(new URL('../../layerholm/public/auth-ui.js', import.meta.url), 'utf8');
const func = source.match(/function authWithoutHttps\([^)]*\) \{[\s\S]*?\n\}/)?.[0];
const authWithoutHttps = func ? new Function(`${func}; return authWithoutHttps;`)() : () => { throw new Error('authWithoutHttps fehlt'); };

test('Hinweis: http im Heimnetz (IP oder Name) zeigt ihn, localhost und HTTPS nicht', () => {
  for (const hostname of ['192.168.1.40', 'layerholm.local', 'tower', 'nas.fritz.box', '10.0.0.5']) assert.equal(authWithoutHttps({ protocol: 'http:', hostname }), true,
    hostname);
  for (const hostname of ['localhost', '127.0.0.1', '[::1]', 'layerholm.localhost', 'LOCALHOST']) assert.equal(authWithoutHttps({ protocol: 'http:', hostname }), false, hostname);
  assert.equal(authWithoutHttps({ protocol: 'https:', hostname: '192.168.1.40' }), false);
  assert.equal(authWithoutHttps({ protocol: 'https:', hostname: 'layerholm.example.de' }), false);
});

/** Sign-in or setup form as the page renders it under this address. @param {string} protocol @param {boolean} setup @returns {string} */
function form(protocol, setup) {
  const page = loadScripts(['auth-ui.js'], { location: { protocol, hostname: '192.168.1.40' }, sourceFootHtml: () => '' });
  return page.authLoginFormHtml(setup);
}

test('Hinweis: steht im Anmelde- und im Einrichtungsformular, nennt Folgen und die Anleitung', () => {
  for (const setup of [false, true]) {
    const html = form('http:', setup);
    assert.ok(html.indexOf('id="auth-http"') > 0 && html.indexOf('id="auth-http"') < html.indexOf('id="auth-err"'), `setup=${setup}: above the error line`);
    assert.ok(!form('https:', setup).includes('auth-http'), `setup=${setup}: no notice over HTTPS`);
  }
  const html = /<div class="small warn-txt" id="auth-http"[\s\S]*?<\/div>/.exec(form('http:', false))[0];
  const words = ['nicht verschlüsselt', 'Startbildschirm', 'Offline lesen', 'NFC', 'Kamera-Livebild', 'Zwischenablage', 'HTTPS Schritt für Schritt'];
  for (const word of words) assert.ok(html.includes(word), word);
  assert.doesNotMatch(html, /[–—]/, 'keine Gedankenstriche');
});

// source guard: the link target stands in the data of the help page; M3: other brands lead to the printer settings, not to the API keys
test('the question about printers of other brands opens the printer settings', () => {
  const entry = read('public/help-faq-1.js').split("'Geht das auch mit Druckern anderer Hersteller?'")[1].split("\n    ['")[0];
  assert.match(entry, /'#settings\?g=printer&f=prn-add'\],/);
});

// source guard: help texts quote a window title; both sides are texts
test('the answer about the setup wizard names step 4 by its window title', () => {
  const title = /\n {4}4: \{ title: '([^']+)'/.exec(read('public/setup.js'))[1];
  const answer = read('public/help-faq-1.js').split("'Was fragt der Einrichtungsassistent?',")[1].split("\n    ['")[0];
  assert.ok(answer.includes(`<b>${title}</b> (Hinweis auf die Nachtsicherung`), title);
});

// source guard: the hint on the calibration page points to buttons; both sides are texts
test('the hint on the calibration page names buttons that exist', () => {
  /** Source without the drawn icons in front of a label: the words are what has to match. */
  const words = (file) => read(file).replace(/(\$\{\s*iconHtml\('[a-z-]+'\)\}|' \+ iconHtml\('[a-z-]+'\) \+ ')\s*/g, '');
  const hint = /Eintragen [\s\S]*?<\/p>/.exec(words('public/calibration.js'))[0];
  const buttons = words('public/stock-list.js') + words('public/spool-card.js');
  const names = [...hint.matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1]);
  assert.equal(names.length, 2);
  for (const name of names) assert.ok(buttons.includes(`>${name}</button>`), name);
  assert.doesNotMatch(hint, /✎/);
});

test('"Zur Seite" and the page tiles of the search never lead back to the help itself', () => {
  const help = loadHelp(FILES);
  const goes = [...help.faq.map((f) => [f[1], f[4]]), ...help.topics.map((t) => [t.title, t.go])];
  assert.deepEqual(goes.filter(([, go]) => /^#(help|more)(\?|$)/.test(go || '')).map(([title]) => title), []);
  // source guard: the page list of the search needs the whole browser to run; help-links-edge-test.mjs clicks its results
  assert.match(read('public/help.js'), /p\[0\] !== '#help'/);
});

test('the search for „nicht mehr bestellen“ leads with the answer about varieties, not about customer orders', () => {
  const page = loadScripts(['search-words.js', 'terms.js', 'help-data.js', 'help-faq-1.js', 'help-faq-2.js', 'help.js'], {
    MORE_GROUPS: [], MORE_PDFS: [], ROUTES: {}, document: { getElementById: () => null }, terms: (t) => t, termsTab: () => 'AMS', termsName: () => 'AMS',
    feat: () => true, routeOff: () => false, esc: (t) => t,
  });
  assert.equal(vm.runInContext("helpSearch('nicht mehr bestellen').faq[0].q", page), 'Sorte nicht mehr bestellen: wie geht das?');
});

test('no help text shows a piece of program code (a string joined inside a template literal)', () => {
  const code = /['"`]\s*\+\s*['"`]|\$\{|\bundefined\b|\[object /;
  const help = loadHelp(FILES), shown = help.faq.flat().concat(help.topics.flatMap((t) => Object.values(t))).filter((text) => typeof text === 'string');
  assert.ok(shown.length > 100, `${shown.length} texts read`);
  assert.deepEqual(shown.filter((text) => code.test(text)).map((text) => text.slice(0, 80)), []);
});
