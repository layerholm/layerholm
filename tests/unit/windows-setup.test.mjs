// Windows setup: Inno script and the PowerShell scripts it runs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BIND_RESET_FLAG } from '../../layerholm/lib/http/listen-scope.js';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import { startServer, tempDir } from '../helpers.mjs';

// ---------- windows setup ----------
// Unit tests: Windows setup (tools/windows/layerholm.iss) – the installation folder can always be chosen, an update keeps it,
// and a change of the folder during an update removes the service of the old installation.
// What the setup does at run time is checked for real in a Windows VM by tools/windows/setup-check.ps1 (docs/tests-and-checks.md). Here only
// guards remain: settings, texts, forbidden patterns and the few paths that script cannot reach, each with the reason. The PowerShell scripts
// and the command line of the gateway key run in windows-setup.test.mjs.

const ISS = fs.readFileSync(fileURLToPath(new URL('../../tools/windows/layerholm.iss', import.meta.url)), 'utf8');
/** Lines without comments (lines starting with ";" or "//") */
const CODE = ISS.split(/\r?\n/).filter((z) => !/^\s*(;|\/\/)/.test(z)).join('\n');

// source guard: setting and forbidden value. One directive decides whether an update shows the folder page
test('Ordnerseite erscheint immer (auch bei Updates), nicht nur bei der Erstinstallation', () => {
  assert.match(CODE, /^DisableDirPage=no$/m);
  assert.doesNotMatch(CODE, /DisableDirPage=(auto|yes)/);
});

// source guard: setting. Two directives of the setup, the values are the contract with existing installations
test('Update schlägt den früher gewählten Ordner vor', () => {
  assert.match(CODE, /^UsePreviousAppDir=yes$/m);
  assert.match(CODE, /^DefaultDirName=\{autopf\}\\Layerholm$/m);
});

// Audit run 10, a1b-7: write permission on the data and logs folders for the service SID instead of S-1-5-19 (LocalService as a whole).
// Control check: the old state (1fa2b65) had only the two "/grant *S-1-5-19" lines without a check → test red.
// source guard: rights contract. The [Run] entries are declarations; which account gets or loses write access has to stay exactly so
// (the real rights are read by setup-check.ps1: 'service SID may write the data folder')
test('a1b-7: Dienst-SID bekommt die Rechte, S-1-5-19 verliert sie, mit Rückfall wenn sidtype scheitert', () => {
  const lines = CODE.split('\n').filter((z) => z.includes('icacls.exe'));
  const sid = lines.filter((z) => z.includes('NT SERVICE\\Layerholm:(OI)(CI)M'));
  assert.equal(sid.length, 2, 'Daten- und logs-Ordner');
  assert.ok(sid.every((z) => /Check: ServiceSidActive$/.test(z)));
  const withdrawal = lines.filter((z) => z.includes('/remove:g *S-1-5-19'));
  assert.equal(withdrawal.length, 2);
  assert.ok(withdrawal.every((z) => /Check: ServiceSidActive$/.test(z)), 'Entzug nur, wenn die SID wirklich aktiv ist');
  const fallback = lines.filter((z) => z.includes('/grant *S-1-5-19:(OI)(CI)M'));
  assert.equal(fallback.length, 2);
  assert.ok(fallback.every((z) => /Check: not ServiceSidActive$/.test(z)), 'S-1-5-19 nur als Rückfall');
  assert.match(CODE, /sidtype Layerholm unrestricted/);
  // order: set up the service, only then the SID lines
  const run = CODE.slice(CODE.indexOf('[Run]'), CODE.indexOf('[UninstallRun]'));
  assert.ok(run.indexOf('"install"') < run.indexOf('NT SERVICE'));
});

// source guard: setting of the service description that Windows applies, not code that runs in the app
test('Dienst: eine tote App schleift nicht im 60-s-Takt (dritte Stufe 5 min)', () => {
  assert.match(CODE, /onfailure action="restart" delay="5 min"/);
});

// source guard: the mark is written before the copy. setup-check.ps1 sets it by hand ('aborted setup: app.old is still the good version') and sees
// it gone afterwards ('update: completion mark is gone'), an interrupted copy itself cannot be produced on purpose
test('D2 bt2d2-03: Marke wird vor dem Kopieren gesetzt', () => {
  const step = CODE.slice(CODE.indexOf('procedure CurStepChanged'), CODE.indexOf('if CurStep = ssPostInstall'));
  assert.match(step, /CurStep = ssInstall[\s\S]*SaveStringToFile\(ExpandConstant\('\{app\}\\app\\\.setup-running'\)/);
});

// The switch from the earlier version is removed (R25, NOT CHECKED ON REAL WINDOWS, source text only): no preprocessor value for an
// earlier name, no InstallDelete list, no rules for old service, task and firewall.
// source guard: forbidden pattern. The removed switch from the earlier version must not come back
test('Umstieg entfernt: das Setup kennt keinen früheren Namen, keinen alten Dienst und keine alten Firewall-Regeln', () => {
  assert.doesNotMatch(ISS, /^#define Alter/m);
  assert.doesNotMatch(ISS, /\{#Alter/);
  // winsetup2: [InstallDelete] holds the two old start menu files with a dash in the name; since 22.12.2026 also the old service shell files (see windows-service-legacy.test.mjs)
  const del = ISS.slice(ISS.indexOf('[InstallDelete]'), ISS.indexOf('[UninstallDelete]')).split('\n').filter((z) => z.startsWith('Type:'));
  assert.equal(del.length, 7);
  assert.equal(del.filter((z) => z.includes('{autoprograms}') && z.includes('.lnk')).length, 2);
  assert.doesNotMatch(ISS, /OldTaskExists|schtasks\.exe(?!.*Layerholm-Update)/);
  assert.doesNotMatch(ISS, /FwWegAlt/);
});
// source guard: identities. AppId, setup name, service name and data folder have to stay, or an update no longer finds the installation
test('Setup: gleiche AppId, Setup-Name und Dienst „Layerholm“, Datenordner-Vorbelegung nur unter Layerholm', () => {
  assert.match(ISS, /AppId=\{\{6E2B6C3A-9F7D-4C1E-B5A1-3D2F9C8E7A10\}/);
  assert.match(ISS, /OutputBaseFilename=Layerholm-Setup/);
  assert.match(ISS, /<id>Layerholm<\/id>/);
  assert.match(CODE, /Result := ExpandConstant\('\{localappdata\}\\Layerholm'\);\s*if not FileExists\(Result \+ '\\layerholm\.db'\) then Result := '';/);
});

// source guard: forbidden pattern. A single brace stops the build, which cannot be tried here
test('Inno Setup: eine geschweifte Klammer ohne Konstante ist verdoppelt (sonst bricht der Bau ab, Testsysteme 10.12.)', () => {
  // Inno reads every single "{" as the start of a constant; PowerShell blocks in [Run] need "{{"
  const lines = ISS.split('[Code]')[0].split('\n').filter((z) => !z.trimStart().startsWith(';')); // does not apply in the Pascal part [Code]
  const wrong = lines.filter((z) => /(^|[^{])\{[\s$]/.test(z));
  assert.deepEqual(wrong, []);
});

// source guard: rights contract. The order of the [Run] declarations is the protection: folder checked before owner, lock and files (the steps are
// run for real by setup-check.ps1, block 'planted')
test('Pforten-Ordner (N2): zuerst der Ordner selbst geprüft, dann Besitz und Rechte, erst danach die Dateien, zuletzt alles rekursiv', () => {
  const lines = ISS.split('\n').filter((z) => z.startsWith('Filename:') && z.includes('GetGatewayDir'));
  /** Line of the first match. @param {RegExp} re @returns {number} */
  function place(re) { return lines.findIndex((z) => re.test(z)); }
  const folder = place(/\.LinkType\) \{\{ \[System\.IO\.Directory\]::Delete\(\$d\)/);
  const rights = place(/\/setowner \*S-1-5-32-544 \/L"/);
  const lock = place(/\/inheritance:r \/grant:r \*S-1-5-18:\(OI\)\(CI\)F \*S-1-5-32-544:\(OI\)\(CI\)F"/);
  const files = place(/foreach \(\$n in 'sync-key\.json'/);
  const recursive = place(/folder-rights\.ps1"" -Mode reset/);
  assert.ok(folder >= 0 && rights >= 0 && lock >= 0 && files >= 0 && recursive >= 0, 'alle fünf Schritte sind da');
  assert.ok(folder < rights && rights < lock && lock < files && files < recursive, 'Reihenfolge: Ordner, Besitz, Sperre, Dateien, rekursiv');
  assert.match(lines[folder], /notin 'S-1-5-32-544','S-1-5-18'/, 'fremder Besitzer des Ordners wird geprüft');
  assert.match(lines[folder], /Rename-Item/, 'fremder Ordner wird beiseite gelegt, nicht übernommen');
});

// Way back and the English names (owner 15.12.2026, l12-win): The setup places rollback-windows.ps1 next to "app" and offers it in the Start menu;
// on rollback after a failed update it runs with -Auto BEFORE renaming back. If restoring the data state does not succeed,
// nothing is swapped. Only source text checked (no ISCC); the flow of the script itself: tests/unit/windows-rollback.test.mjs.
// Control check: the old state (11ec2db) has neither the file nor the shortcut nor NamesBack → these tests are red there.
// source guard: contract of the [Files] and [Icons] entries with the script of the way back, which is run in windows-rollback.test.mjs
test('Rückweg: rollback-windows.ps1 wird neben app installiert und liegt im Startmenü', () => {
  assert.match(CODE, /^Source: "rollback-windows\.ps1"; DestDir: "\{app\}"; Flags: ignoreversion$/m);
  const icon = CODE.split('\n').find((z) => z.includes('Vorige Fassung wiederherstellen'));
  assert.ok(icon && icon.includes('{autoprograms}') && icon.includes('-File ""{app}\\rollback-windows.ps1""'), 'Verknüpfung ruft das Skript');
  assert.ok(fs.existsSync(fileURLToPath(new URL('../../tools/windows/rollback-windows.ps1', import.meta.url))));
});

// source guard: order of the steps when the previous version does not know the English names. setup-check.ps1 runs this path with an -OldSetup from
// before them ('broken update from a version without the English names: data were restored'); the failure of the restore (no data swap) it cannot
// produce. The script that is called runs in windows-rollback.test.mjs
test('Rückroll: Datenstand zuerst (rollback-windows.ps1 -Auto), bei Fehlschlag kein Tausch, neue Fassung wird wieder gestartet', () => {
  const back = CODE.slice(CODE.indexOf('function VersionRollBack'), CODE.indexOf('procedure CurStepChanged'));
  const names = CODE.slice(CODE.indexOf('function NamesBack'), CODE.indexOf('function VersionRollBack'));
  assert.match(names, /-Auto' \+ Question \+ ' -Data "' \+ GetDataDir\(''\) \+ '"'/);
  assert.match(names, /if WizardSilent then begin Shown := SW_HIDE; Question := ' -NoPrompt'; end else begin Shown := SW_SHOWNORMAL/,
    'sichtbar nur, damit die Passwortfrage erscheint; im stillen Lauf nie fragen');
  const call = back.indexOf('NamesBack()'), fail = back.indexOf('Result := 3'), rename = back.indexOf('RenameFile(Old, Folder)');
  assert.ok(call > 0 && call < fail && fail < rename, 'Reihenfolge: Datenstand, Abbruch, erst dann der Tausch');
  assert.match(back.slice(call, fail), /Exec\(Service, 'start'/, 'neue Fassung läuft weiter');
  assert.ok(back.slice(fail, rename).trimStart().startsWith('Result := 3;\n    exit;'), 'kein Tausch nach dem Abbruch');
});

// source guard: exit code 13 and its message. Only a failing data restore leads there (see above); the codes 10 to 12 are produced for real by
// setup-check.ps1 ('broken update: exit code 10', 'port taken: exit code 11', 'broken first install: exit code 12')
test('Rückroll abgebrochen (3): eigene Meldung und Rückgabewert 13 im stillen Lauf', () => {
  const step = CODE.slice(CODE.indexOf('procedure CurStepChanged'));
  assert.match(step, /else if Back = 3 then\s+SuppressibleMsgBox/);
  assert.match(step, /ExitProcess\(13\)/);
  assert.match(CODE, /LAYERHOLM_BACKUP_PASSWORD/, 'die Meldung nennt den Weg für den stillen Lauf');
});

// source guard: text. The first page names the start menu entry; the way by hand (full path the setup writes to) stays in INSTALLATION.md
test('Browser-Assistent nennt für Windows den Startmenü-Eintrag, INSTALLATION.md den ganzen Dateipfad', () => {
  /** A file of the app. @param {string} rel @returns {string} */
  const read = (rel) => fs.readFileSync(new URL(`../../layerholm/${rel}`, import.meta.url), 'utf8');
  assert.match(read('public/auth-ui.js'), /Startmenü <b>Layerholm Einrichtungscode<\/b>/);
  assert.doesNotMatch(read('public/auth-ui.js'), /Get-Content/);
  assert.match(read('INSTALLATION.md'), /Get-Content C:\\ProgramData\\Layerholm\\setup-code\.txt/);
});

// Windows release test: the page "Bereit zur Installation" (ready to install) named only the target folder and tasks. Now UpdateReadyMemo also shows
// data folder, port, access to the data folder and reachability; on an update unchanged values carry the "carried over" mark.
// Control check: on the state before this change (fdbb7aac) there was no UpdateReadyMemo, all tests of this block are red there.
const READY = CODE.slice(CODE.indexOf('function ScopeText'), CODE.indexOf('function DataNotInProgram'));

// source guard: texts. Every choice of the access page needs a short line of its own on the ready page
test('Bereit-Seite: jede Auswahl der Zugriffsseite hat eine kurze Zeile', () => {
  const access = READY.slice(READY.indexOf('function AccessText'));
  assert.match(access, /ACCESS_LOCKED_LIBRARY_OPEN: Result := 'Nur Administratoren, Bibliothek und Druckordner für alle'/);
  assert.match(access, /ACCESS_LOCKED: Result := 'Nur Administratoren, auch Bibliothek und Druckordner'/);
  assert.match(access, /else\s+Result := 'Alle Benutzer dieses PCs dürfen lesen'/);
  assert.match(READY, /Heimnetz/);
  for (const line of access.split('\n').filter((z) => z.includes('Result :='))) assert.ok(line.split("'")[1].length < 70, 'kurz: ' + line.trim());
});

// winsetup2: house rule, no em dashes in visible texts. All lines without a comment are checked; one exception is
// [InstallDelete], where the old file names of the Start menu entries stand, which the update removes. There is no separate language file
// (Windows and Inno standard texts come from compiler:Languages\German.isl and are not part of this script).
// Control check: on 82be46d4 there were em dashes in the access page, in messages, service descriptions and Start menu names: red.
// source guard: texts. House rules over every visible string of the setup: no dashes, informal address, Start menu names
test('Setup-Texte: keine Gedankenstriche, Startmenü-Namen ohne Strich, alte Einträge werden beim Update entfernt', () => {
  const visible = CODE.split('\n').filter((z) => !z.startsWith('Type: files; Name: "{autoprograms}')).map((z) => z.replace(/\s\/\/\s.*$/, ''));
  const dashes = visible.filter((z) => /[–—]/.test(z));
  assert.deepEqual(dashes, [], 'Gedankenstrich in: ' + dashes.join(' | ').slice(0, 300));
  assert.match(CODE, /Name: "\{autoprograms\}\\Layerholm Bibliothek \(Modelle\)"/);
  assert.match(CODE, /Name: "\{autoprograms\}\\Layerholm Vorige Fassung wiederherstellen"/);
  const del = CODE.slice(CODE.indexOf('[InstallDelete]'), CODE.indexOf('[UninstallDelete]'));
  assert.ok(del.includes('Layerholm – Bibliothek (Modelle).lnk') && del.includes('Layerholm – Vorige Fassung wiederherstellen.lnk'));
  assert.doesNotMatch(CODE, /\bIhr(e|en|er|em)?\b|\b(Klicken|Wählen|Geben|Schließen) Sie\b/, 'eigene Texte duzen');
});

// Windows release test: after the restart the app needed over 100 s. Measurement on the Windows test machine: 143 to 146 s after the restart command, of which
// about 125 s after boot until WinSW started. Cause: start type "automatic, delayed" (delayedAutoStart), Windows then waits ~2 minutes.
// Control check: on state fdbb7aac both service descriptions had <delayedAutoStart>true</delayedAutoStart>, the test is red there.
// source guard: setting and forbidden value in the two service descriptions
test('Dienste starten mit „Automatisch“, nicht verzögert (sonst wartet die App nach dem Hochfahren rund zwei Minuten)', () => {
  assert.equal(CODE.split("<startmode>Automatic</startmode>").length - 1, 2, 'App und Gast-Pforte');
  assert.doesNotMatch(CODE, /delayedAutoStart/i);
});

// setupdu: the setup uses the informal address throughout. The Inno standard texts (German.isl) use the formal one ("auf Ihrem Computer"), so the
// script overrides them in [Messages] with the language code de. The language file itself stays unchanged. Checked: the block covers all pages and
// questions that appear in the flow, contains no formal "Sie" form and no em dash and keeps the placeholders.
// Control check: on d798786c there was no [Messages] block, the setup showed the formal German standard texts: red.
/** The [Messages] block as lines and as a table name → text */
function duMessages() {
  const start = CODE.indexOf('\n[Messages]');
  assert.ok(start > 0, '[Messages] fehlt'); // source guard: reader of the block that the guards over texts below use
  const block = CODE.slice(start + 1, CODE.indexOf('\n[', start + 2));
  const lines = block.split('\n').slice(1).filter((z) => z.trim());
  return { block, lines, msgs: Object.fromEntries(lines.map((z) => [z.slice(0, z.indexOf('=')), z.slice(z.indexOf('=') + 1)])) };
}
const FLOW_KEYS = ['SetupLdrStartupMessage', 'AdminPrivilegesRequired', 'ExitSetupMessage', 'WelcomeLabel1', 'WelcomeLabel2', 'LicenseLabel', 'LicenseLabel3',
  'SelectDirLabel3', 'SelectDirBrowseLabel', 'DirExists', 'DiskSpaceWarning', 'InvalidPath', 'SelectTasksLabel2', 'ReadyLabel1', 'ReadyLabel2a', 'ReadyLabel2b',
  'InstallingLabel', 'FinishedHeadingLabel', 'FinishedLabel', 'FinishedLabelNoIcons', 'ClickFinish', 'FinishedRestartLabel', 'SetupAborted',
  'ConfirmUninstall', 'UninstallStatusLabel', 'UninstalledAll', 'UninstalledMost', 'UninstalledAndNeedsRestart', 'SetupAppRunningError', 'UninstallAppRunningError'];

// source guard: texts. Every page and question of the setup needs the informal wording
test('Setup duzt: [Messages] deckt alle Seiten und Rückfragen ab, ohne Sie-Form und Gedankenstrich', () => {
  const { block, lines, msgs } = duMessages();
  assert.ok(lines.every((z) => /^de\.[A-Za-z0-9]+=/.test(z)), 'jede Zeile mit Sprachkürzel de.');
  for (const k of FLOW_KEYS) assert.ok(('de.' + k) in msgs, k + ' fehlt');
  const sie = lines.filter((z) => /\b(Sie|Ihr\w*|Ihnen)\b|(?:en|et|t) Sie\b/.test(z));
  assert.deepEqual(sie, [], 'Sie-Form in: ' + sie.join(' | ').slice(0, 300));
  assert.deepEqual(lines.filter((z) => /[–—]| - /.test(z)), [], 'keine Gedankenstriche');
  // own texts in the script use the informal address too (the word for "she" stays allowed)
  assert.doesNotMatch(CODE.replace(block, ''), /\b(Ihr\w*|Ihnen)\b|\b\w+en Sie\b|\bSie (können|müssen|sollten|möchten|haben|sind|wollen|werden)\b/);
});

// source guard: texts. An overridden standard text must keep the placeholders Inno fills
test('Setup duzt: Platzhalter der Standardtexte bleiben erhalten', () => {
  const { msgs } = duMessages();
  assert.match(msgs['de.WelcomeLabel2'], /\[name\/ver\]/);
  assert.match(msgs['de.WelcomeLabel2'], /deinem Computer/);
  assert.match(msgs['de.ReadyLabel1'], /\[name\]/);
  for (const k of ['ConfirmUninstall', 'UninstalledAll', 'DirExists']) assert.match(msgs['de.' + k], /%1/, k);
  assert.match(msgs['de.DiskSpaceWarning'], /%1.*%2/);
});

// source guard: forbidden pattern. A check on a delete line would leave firewall rules behind
test('Erreichbarkeit: Deinstallation entfernt die Regeln weiterhin (kein Check an den delete-Zeilen)', () => {
  const dels = CODE.split('\n').filter((z) => /advfirewall firewall delete rule/.test(z));
  assert.ok(dels.length >= 2);
  for (const z of dels) assert.doesNotMatch(z, /Check: ScopeNetwork/);
});

// source guard: the file name is the contract with the app (BIND_RESET_FLAG in lib/http/listen-scope.js). That a choice on purpose writes it and a
// plain update does not, setup-check.ps1 sees in the setup log ('local only: a choice on purpose resets ...', 'a plain update does not reset ...')
test('Erreichbarkeit: das Setup legt die Marke an, die die App liest', () => {
  assert.ok(ISS.includes(`'\\${BIND_RESET_FLAG}'`), BIND_RESET_FLAG);
});

// source guard: text. The page has to say that the guest gateway stays reachable in both cases
test('Erreichbarkeit: Hinweis zur Gast-Pforte auf der Setup-Seite', () => {
  assert.match(CODE, /Der Gast-Zugang \(Port 3100\) bleibt in beiden Fällen im Heimnetz erreichbar/);
});

// ---------- windows setup scripts ----------
// The Windows setup runs small PowerShell scripts: after an update it waits for /health (HealthCheckOn), and on the finish page it asks the app
// whether an account exists before it shows the set-up code (AppAccountState). The Inno part around them cannot run here, the scripts can: they
// are taken from tools/windows/layerholm.iss line by line and run against a real server. Windows only.

const ISS_SCRIPTS = fs.readFileSync(new URL('../../tools/windows/layerholm.iss', import.meta.url), 'utf8');

/** The script a function of the setup writes; `values` replaces the Pascal expressions inside the lines.
 * @param {string} name
 * @param {Record<string, string>} values
 * @returns {string} */
function setupScript(name, values) {
  const start = ISS_SCRIPTS.indexOf(`function ${name}`);
  const fn = ISS_SCRIPTS.slice(start, ISS_SCRIPTS.indexOf('if not SaveStringsToFile(FileName, Script', start));
  const lines = [...fn.matchAll(/Script\[\d+\] := (.*);\r?$/gm)].map((m) => m[1]);
  // source guard: reader of a script. The lines are taken from the setup and run; this only fails when they are no longer found
  assert.ok(lines.length > 5, `script of ${name} not found`);
  return lines.map((line) => {
    const filled = Object.entries(values).reduce((text, [expression, value]) => text.replace(`' + ${expression} + '`, value), line);
    return filled.slice(1, -1).replaceAll("''", "'");
  }).join('\r\n');
}

/** Run a script as the setup does, without blocking this process (it may serve the request itself). @param {string} script @returns {Promise<number|null>} */
function exitCode(script) {
  const file = path.join(tempDir('lh-setup-script-'), 'script.ps1');
  fs.writeFileSync(file, script);
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { stdio: 'ignore', timeout: 90000 });
  return new Promise((done) => child.on('exit', done));
}

/** @param {number} port @returns {Promise<number|null>} */
const accountState = (port) => exitCode(setupScript('AppAccountState', { "GetPort('')": String(port) }).replace('-lt 10', '-lt 2')); // two tries are enough without an app
/** @param {string} url @returns {Promise<number|null>} */
const health = (url) => exitCode(setupScript('HealthCheckOn', { Url: url }).replace('-lt 40', '-lt 3')); // three tries are enough to see the failure
const windows = { skip: process.platform !== 'win32' };

test('setup finish page: 11 while no account exists (code pending), 12 with the code switched off, 10 once there is one, 0 without an app', windows, async () => {
  const s = await startServer({ env: { LAYERHOLM_SETUP_CODE: '1' } });
  const port = Number(new URL(s.H).port);
  try {
    assert.equal(await accountState(port), 11);
    const code = fs.readFileSync(path.join(s.data, 'setup-code.txt'), 'utf8').match(/[A-Z0-9]{4}(?:-[A-Z0-9]{4})+/)?.[0];
    const made = await fetch(`${s.B}auth/setup`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.H, 'x-setup-code': String(code) },
      body: JSON.stringify({ name: 'chef', password: crypto.randomBytes(9).toString('hex') }) });
    assert.equal(made.status, 200);
    assert.equal(await accountState(port), 10);
  } finally {
    await s.stop();
  }
  assert.equal(await accountState(port), 0);
  const open = await startServer();
  try {
    assert.equal(await accountState(Number(new URL(open.H).port)), 12);
  } finally {
    await open.stop();
  }
});

test('setup after an update: the health check passes on the running app and fails on an error answer and without an app', windows, async () => {
  const s = await startServer();
  try {
    assert.equal(await health(`${s.H}/health`), 0);
  } finally {
    await s.stop();
  }
  const broken = http.createServer((_req, res) => { res.statusCode = 503; res.end(); });
  await new Promise((done) => broken.listen(0, '127.0.0.1', () => done(undefined)));
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (broken.address()).port}/health`;
  assert.equal(await health(url), 1, 'error answer');
  await new Promise((done) => broken.close(() => done(undefined)));
  assert.equal(await health(url), 1, 'nothing listening');
});

// The key of the guest gateway: the setup used to write a batch file for this call. The file is written in the ANSI code page and cmd.exe reads it
// in the OEM code page, so a program folder with an umlaut was not found and the gateway never started (Windows test machine, 23.12.2026).
// The command line is taken from the setup and run by cmd.exe as Exec does, with a stand-in that writes down what it got.
test('setup gateway key: the call reaches program and data folder also with umlaut, space and ampersand in the path', windows, () => {
  const expression = ISS_SCRIPTS.match(/Command := ('\/S \/C[\s\S]*?);\r?\n/)?.[1];
  const root = path.join(tempDir('lh-setup-key-'), 'Prüf & Ärger');
  const data = path.join(root, 'Gast Daten');
  const app = path.join(root, 'app', 'gateway');
  fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
  fs.mkdirSync(app, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.copyFileSync(process.execPath, path.join(root, 'runtime', 'node.exe'));
  fs.writeFileSync(path.join(app, 'server.js'), "require('node:fs').writeFileSync(require('node:path').join(process.env.GATEWAY_DATA_DIR, 'got'), process.argv[2]);");
  const values = { "GetGatewayDir('')": data, "ExpandConstant('{app}\\runtime\\node.exe')": path.join(root, 'runtime', 'node.exe'),
    "ExpandConstant('{app}\\app\\gateway\\server.js')": path.join(app, 'server.js') };
  const filled = Object.entries(values).reduce((text, [name, value]) => text.split(`' + ${name} + '`).join(value).split(`' +\n      ${name} + '`).join(value),
    String(expression).replaceAll('\r\n', '\n'));
  const r = spawnSync('cmd.exe', [filled.slice(1, -1).replaceAll("''", "'")], { windowsVerbatimArguments: true, encoding: 'utf8', timeout: 90000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(data, 'got'), 'utf8'), '--create-key');
});

// source guard: the same error for every script file of the setup. They are written in the ANSI code page, so none of them may carry a folder
test('setup: no script file that the setup writes contains a path', () => {
  const lines = [...ISS_SCRIPTS.matchAll(/Script\[\d+\] := (.*);\r?$/gm)].map((m) => m[1]);
  assert.ok(lines.length > 10);
  assert.deepEqual(lines.filter((line) => /ExpandConstant|Get\w*Dir\(/.test(line)), []);
});

// icacls /T goes into junctions and resets the files behind them, /L or not (Windows test machine, 24.12.2026): library users or the gateway
// account could aim the setup, which runs as administrator, at any folder of the PC
const FOLDER_RIGHTS = fileURLToPath(new URL('../../tools/windows/folder-rights.ps1', import.meta.url));

// source guard: forbidden pattern, for every file of the setup
test('setup: no icacls call walks a tree itself (/T)', () => {
  const lines = [ISS_SCRIPTS, fs.readFileSync(FOLDER_RIGHTS, 'utf8')].join('\n').split('\n')
    .filter((z) => z.includes('icacls') && !/^\s*(;|#|\/\/)/.test(z));
  assert.ok(lines.length > 20);
  assert.deepEqual(lines.filter((z) => /\s\/T(\s|"|$)/.test(z)), []);
});

/** Entries that an account got on the file itself (not inherited) for "Everyone". @param {string} file @returns {boolean} */
function openForEveryone(file) {
  const script = `(Get-Acl -LiteralPath '${file}').GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 90000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split(/\r?\n/).includes('S-1-1-0');
}

test('setup folder rights: files deep inside lose their own entries, files behind a junction keep them', windows, () => {
  const root = tempDir('lh-setup-reset-');
  const inside = path.join(root, 'data', 'sub', 'deep', 'planted.db');
  const behind = path.join(root, 'beside', 'sub', 'keep.txt');
  for (const file of [inside, behind]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
    assert.equal(spawnSync('icacls.exe', [file, '/grant', '*S-1-1-0:F'], { timeout: 90000 }).status, 0);
  }
  const link = path.join(root, 'data', 'sub', 'inner link');
  fs.symlinkSync(path.join(root, 'beside'), link, 'junction');
  try {
    // without administrator rights the owner cannot be set, so the exit code is not checked here (setup-check.ps1 does, in the VM)
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', FOLDER_RIGHTS, '-Mode', 'reset', '-Path', path.join(root, 'data')],
      { timeout: 90000 });
    assert.equal(openForEveryone(inside), false, 'deep inside the data folder');
    assert.equal(openForEveryone(behind), true, 'behind the junction');
  } finally {
    fs.rmdirSync(link);
  }
});

// a folder that cannot be listed (on the test machine: a path longer than Windows PowerShell reads) used to end the walk
test('setup folder rights: a folder that cannot be read does not keep the folders after it from being closed', windows, () => {
  const root = tempDir('lh-setup-unreadable-');
  const later = path.join(root, 'zz', 'planted.db');
  fs.mkdirSync(path.join(root, 'aa'));
  fs.mkdirSync(path.dirname(later));
  fs.writeFileSync(later, 'x');
  assert.equal(spawnSync('icacls.exe', [later, '/grant', '*S-1-1-0:F'], { timeout: 90000 }).status, 0);
  // the functions of the script, with a stand-in that fails for the folder "aa"
  const script = `$ErrorActionPreference = 'Stop'; $Administrators = 'S-1-5-32-544'
$ast = [Management.Automation.Language.Parser]::ParseFile('${FOLDER_RIGHTS}', [ref]$null, [ref]$null)
$ast.FindAll({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] }, $false) | ForEach-Object { Invoke-Expression $_.Extent.Text }
function Test-Empty($folder) { if ($folder -like '*\\aa') { throw 'unreadable' }; return $false }
exit (Reset-Inside '${root}')`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 90000 });
  assert.match(r.stdout, /not reset: .*aa/, r.stderr);
  assert.notEqual(r.status, 0, 'the setup log has to show it');
  assert.equal(openForEveryone(later), false);
});

// 26.12.2026, on the test machine: a new installation right after the uninstall. Windows was still deleting the program folder, every look at it
// failed, and the setup refused with "files that other users may change". The stand-in fails for the first looks, or always in the folder "never"
// source guard: the text only shows where the stand-in goes in; the script with it is run
test('setup program folder: a folder that is just being deleted is looked at again, a folder that stays closed is no "3"', windows, () => {
  const root = tempDir('lh-setup-settled-');
  const text = fs.readFileSync(FOLDER_RIGHTS, 'utf8');
  const start = text.indexOf('switch ($Mode)');
  assert.ok(start > 0);
  const closed = `$script:looks = 0
function Test-Empty($folder) { $script:looks++; if ($script:looks -le 3 -or $folder -like '*never') { throw 'access denied' }; return $true }
`;
  const script = path.join(root, 'folder-rights.ps1');
  fs.writeFileSync(script, text.slice(0, start) + closed + text.slice(start));
  /** Exit code for a program folder with this name. @param {string} name */
  const answer = (name) => {
    fs.mkdirSync(path.join(root, name));
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Mode', 'program', '-Path', path.join(root, name)],
      { timeout: 90000 }).status;
  };
  assert.equal(answer('soon'), 0, 'gone after a moment: usable');
  assert.equal(answer('never'), 1, 'cannot be looked at: not "others may change it"');
});

test('setup folder rights: a folder above that others may rename is found, entries only for what lies inside do not count', windows, () => {
  const root = tempDir('lh-setup-parents-');
  let app = path.join(root, 'Tools', 'Layerholm');
  fs.mkdirSync(app, { recursive: true });
  /** Everything from the folder up to the root of the check. @param {string} grant entry for all users @returns {string} output of the check */
  const answer = (grant) => {
    const tools = path.join(root, 'Tools');
    // /grant:r leaves an entry that is inherited in another way
    spawnSync('icacls.exe', [tools, '/remove:g', '*S-1-5-32-545'], { timeout: 90000 });
    assert.equal(spawnSync('icacls.exe', [tools, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', grant], { timeout: 90000 }).status, 0);
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', FOLDER_RIGHTS, '-Mode', 'parents', '-Path', app],
      { encoding: 'utf8', timeout: 90000 }).stdout;
  };
  const named = /others may replace: .*Tools\s*$/m;
  assert.match(answer('*S-1-5-32-545:(OI)(CI)M'), named, 'change = also delete and rename');
  assert.doesNotMatch(answer('*S-1-5-32-545:(OI)(CI)RX'), named);
  assert.doesNotMatch(answer('*S-1-5-32-545:(OI)(CI)(IO)M'), named, 'counts only inside');
  // the setup creates the folder in between, it gets exactly these rights
  fs.rmdirSync(app);
  app = path.join(root, 'Tools', 'new', 'Layerholm');
  assert.match(answer('*S-1-5-32-545:(OI)(CI)(IO)M'), named, 'folder in between still missing');
  assert.doesNotMatch(answer('*S-1-5-32-545:(OI)(IO)M'), named, 'files only');
});

test('setup folder rights: a program folder behind a link is told apart, the helper is not set up there', windows, () => {
  const root = tempDir('lh-setup-behind-');
  const real = path.join(root, 'real');
  const link = path.join(root, 'link');
  fs.mkdirSync(path.join(real, 'Layerholm'), { recursive: true });
  fs.symlinkSync(real, link, 'junction');
  try {
    for (const folder of [link, path.join(link, 'Layerholm'), path.join(link, 'new', 'Layerholm')]) {
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', FOLDER_RIGHTS, '-Mode', 'parents', '-Path', folder],
        { encoding: 'utf8', timeout: 90000 });
      assert.equal(r.status, 4, `${folder} ${r.stdout}${r.stderr}`);
    }
  } finally {
    fs.rmdirSync(link);
  }
});

// source guard: which entries the setup changes without following a link (checked for real in the test machine by setup-check.ps1)
test('setup: rights of library, print folder and key are set on the entry itself (/L)', () => {
  const inside = CODE.split('\n').filter((z) => /icacls\.exe/.test(z) && /GetDataDir\}\\(gateway-key|library|printfiles)/.test(z));
  assert.ok(inside.length > 10);
  assert.deepEqual(inside.filter((z) => !/ \/L"; Flags/.test(z)), []);
});

// source guard: order of the [Run] lines, run for real by setup-check.ps1 ('library writable by users'). The reset inside the data folder takes
// away every own entry, so it has to come after the rights of the folder itself and before the rules of the library and the print folder
test('setup: the data folder is reset inside between its own rights and the rules of library and print folder', () => {
  const lines = ISS_SCRIPTS.split(/\r?\n/).filter((z) => z.startsWith('Filename:') && z.includes('GetDataDir'));
  const reset = lines.findIndex((z) => z.includes('-Mode reset'));
  const root = lines.findLastIndex((z) => /GetDataDir\}"" \/inheritance:r \/grant:r/.test(z));
  const open = lines.findIndex((z) => /GetDataDir\}\\(library|printfiles)/.test(z));
  assert.ok(root >= 0 && reset > root && open > reset, `order ${root}/${reset}/${open}`);
});

// source guard: setup-check-build.ps1 breaks its copy of the app at this line; without it the VM run fails only after the first setup is built
test('setup-check-build finds the line where the server opens its port, exactly once', () => {
  /** Text of a file of the repository. @param {string} name @returns {string} */
  const file = (name) => fs.readFileSync(fileURLToPath(new URL(`../../${name}`, import.meta.url)), 'utf8');
  const mark = /\$mark = '([^']+)'/.exec(file('tools/windows/setup-check-build.ps1'))?.[1] ?? '';
  assert.ok(mark);
  assert.equal(file('layerholm/lib/http/server-start.js').split(mark).length - 1, 1, mark);
});

// ---------- set-up code: browser link and start menu entry ----------
// source guard: the finish page and the start menu are declarations of the setup; the real run is setup-check.ps1 (block 'gui')
test('Einrichtungscode: „im Browser öffnen“ trägt ihn mit, Verknüpfungen und Layerholm.url nie; neuer Startmenü-Eintrag', () => {
  const open = CODE.split('\n').find((z) => z.includes('Description: "Layerholm jetzt im Browser öffnen"')) ?? '';
  assert.match(open, /^Filename: "\{code:BrowserTarget\}";/);
  assert.match(open, /postinstall shellexec/, 'postinstall starts it as the normal user');
  assert.doesNotMatch(open, /runascurrentuser/);
  assert.match(CODE, /function BrowserTarget[\s\S]*?'\/#setup-code=' \+ SetupCodeCached\s+else Result := ExpandConstant\('\{app\}\\Layerholm\.url'\);/);
  const links = CODE.split('\n').filter((z) => /^(Name: "\{auto|Filename: "\{app\}\\Layerholm\.url"; Section)/.test(z));
  assert.ok(links.length >= 5 && links.every((z) => !/setup-code=|SetupCode|BrowserTarget/.test(z)), 'no link carries the code');
  assert.match(CODE, /^Source: "setup-code-windows\.ps1"; DestDir: "\{app\}"; Flags: ignoreversion$/m);
  assert.ok(links.some((z) => z.includes('{autoprograms}\\Layerholm Einrichtungscode"') && z.includes('-File ""{app}\\setup-code-windows.ps1""')));
});

const CODE_SCRIPT = fileURLToPath(new URL('../../tools/windows/setup-code-windows.ps1', import.meta.url));
const SAMPLE = 'ABCD-EFGH-JKMN';

/** An install folder with its service file and a data folder. @param {number} port @param {string} [code] content of setup-code.txt */
function codeFolders(port, code) {
  const root = tempDir('lh-code-win-'), data = path.join(root, 'data & more');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(root, 'layerholm-service.xml'),
    `<service><env name="PORT" value="${port}"/><env name="DATA_DIR" value="${data.replaceAll('&', '&amp;')}"/></service>`);
  if (code) fs.writeFileSync(path.join(data, 'setup-code.txt'), `${code}\n`);
  return root;
}

/** Run the script; the clipboard of this computer stays untouched (a function stands in for Set-Clipboard). @param {string} root install folder */
function codeScript(root) {
  const copied = path.join(root, 'clipboard.txt');
  const command = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; '
    + `function Set-Clipboard { param($Value) [IO.File]::WriteAllText('${copied}', $Value) }; & '${CODE_SCRIPT}' -Program '${root}'; exit $LASTEXITCODE`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { timeout: 300000 });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  return new Promise((done) => child.on('close', (status) => done({ status, out,
    copied: fs.existsSync(copied) ? fs.readFileSync(copied, 'utf8') : '' })));
}

/** Dummy of the running app: answers /api/auth/state. @param {object} state @param {(port: number) => Promise<void>} body */
async function fakeApp(state, body) {
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === '/api/auth/state' ? 200 : 404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(state));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  try { await body(/** @type {import('node:net').AddressInfo} */ (server.address()).port); } finally { server.close(); }
}

/** A port nobody listens on. @returns {Promise<number>} */
async function deadPort() {
  let free = 0;
  await fakeApp({}, async (port) => { free = port; });
  return free;
}

const winOnly = { skip: process.platform !== 'win32' && 'Windows' };

test('setup-code-windows.ps1: Datei hat BOM und CRLF', () => {
  const raw = fs.readFileSync(CODE_SCRIPT);
  // source guard: PowerShell on Windows needs BOM and CRLF, and only the text shows that no browser starts with administrator rights
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  // source guard: PowerShell on Windows needs BOM and CRLF, and only the text shows that no browser starts with administrator rights
  assert.ok(!/(^|[^\r])\n/.test(raw.toString('utf8')), 'CRLF');
  // source guard: PowerShell on Windows needs BOM and CRLF, and only the text shows that no browser starts with administrator rights
  assert.doesNotMatch(raw.toString('utf8'), /Start-Process\s+["']?http|Invoke-Item|explorer\.exe/i, 'no browser from the administrator process');
});

test('an elevated PowerShell is started by its full path, never by name through the search path', () => {
  for (const rel of ['tools/windows/setup-code-windows.ps1', 'tools/windows/rollback-windows.ps1', 'layerholm/start-windows.ps1', 'layerholm/uninstall-windows.ps1']) {
    const text = fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
    const lines = text.split('\n').filter((l) => /-Verb\s+RunAs/.test(l));
    // source guard: the elevation prompt cannot be run in a test, only the text shows which program it names
    assert.equal(lines.length, 1, rel);
    // source guard: the elevation prompt cannot be run in a test, only the text shows which program it names
    assert.match(lines[0], /Start-Process "\$\(\[Environment\]::SystemDirectory\)\\WindowsPowerShell\\v1\.0\\powershell\.exe" -Verb RunAs/, rel);
  }
});

test('setup-code-windows.ps1: ohne Konto zeigt und kopiert es den Code', winOnly, async () => {
  await fakeApp({ setup: true, setup_code: true }, async (port) => {
    const r = await codeScript(codeFolders(port, SAMPLE));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, new RegExp(`Einrichtungscode: +${SAMPLE}`));
    assert.match(r.out, /Der Code ist kopiert\. Füge ihn im Browser mit Strg\+V ein\./);
    assert.equal(r.copied, SAMPLE);
  });
});

test('setup-code-windows.ps1: mit Konto sagt es das und kopiert nichts, auch wenn noch eine Datei liegt', winOnly, async () => {
  await fakeApp({ setup: false }, async (port) => {
    const r = await codeScript(codeFolders(port, SAMPLE));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /Es gibt schon ein Konto/);
    assert.doesNotMatch(r.out, new RegExp(SAMPLE));
    assert.equal(r.copied, '');
  });
});

test('setup-code-windows.ps1: läuft nicht, verlangt keinen Code, kein Datenordner', winOnly, async () => {
  const port = await deadPort();
  const off = await codeScript(codeFolders(port));
  assert.equal(off.status, 1, off.out);
  assert.match(off.out, /Layerholm läuft nicht\. Starte den PC neu/);
  const file = await codeScript(codeFolders(port, SAMPLE));
  assert.equal(file.copied, SAMPLE, file.out);
  assert.match(file.out, /Layerholm antwortet gerade nicht/);
  await fakeApp({ setup: true, setup_code: false }, async (live) => {
    assert.match((await codeScript(codeFolders(live))).out, /verlangt keinen Einrichtungscode/);
  });
  const none = await codeScript(tempDir('lh-code-none-'));
  assert.equal(none.status, 1, none.out);
  assert.match(none.out, /Den Datenordner kenne ich nicht/);
});
