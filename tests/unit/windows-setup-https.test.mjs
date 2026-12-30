// Windows setup, page "HTTPS" (tools/windows/https.iss) and a change of the program folder (tools/windows/folder-change.iss). The Inno parts
// cannot run here; what they call can: the certificate check, the question who may read a file and the generator of the test certificates.
// The setup itself is run in a virtual machine by setup-check.ps1 (blocks "https" and "folder").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { DATA, tempDir } from '../helpers.mjs';

const WINDOWS_TOOLS = new URL('../../tools/windows/', import.meta.url);
/** Text of a file in tools/windows. @param {string} name */
const source = (name) => fs.readFileSync(new URL(name, WINDOWS_TOOLS), 'utf8');
// one source for the app and the setup (the setup unpacks it alone)
const CHECK = fileURLToPath(new URL('../../layerholm/lib/http/tls-check.mjs', import.meta.url));
/** Path of a test certificate. */
const tlsFile = (/** @type {string} */ name) => path.join(DATA, 'tls', name);
const windows = { skip: process.platform !== 'win32' && 'Windows only' };

/** @param {string} cert @param {string} key @returns {{ status: number|null, said: string }} */
function checkPair(cert, key) {
  const r = spawnSync(process.execPath, [CHECK, '--check', cert, key], { encoding: 'utf8', timeout: 90000 });
  return { status: r.status, said: r.stdout + r.stderr };
}

test('certificate check: each case has its own exit code and prints nothing', () => {
  const root = tempDir('lh-tls-check-');
  /** Write a file into the practice folder. @param {string} name @param {string} text */
  const file = (name, text) => { fs.writeFileSync(path.join(root, name), text); return path.join(root, name); };
  const encrypted = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'x' });
  const good = tlsFile('c.pem'), key = tlsFile('k.pem');
  for (const [cert, secret, code] of [
    [good, key, 0],
    [path.join(root, 'none.pem'), key, 2],
    [good, path.join(root, 'none.pem'), 3],
    [key, key, 4],
    [good, good, 5],
    [good, file('locked.pem', String(encrypted)), 6],
    [good, tlsFile('k2.pem'), 7],
    [tlsFile('expired.pem'), tlsFile('expired-key.pem'), 8],
  ]) {
    const r = checkPair(String(cert), String(secret));
    assert.deepEqual([r.status, r.said], [code, ''], `${path.basename(String(cert))} + ${path.basename(String(secret))}`);
  }
});

// source guard: the Inno part cannot run here; every code the check can return needs its own text
test('every exit code of the certificate check has a message in the setup', () => {
  const codes = [...fs.readFileSync(CHECK, 'utf8').match(/const CODES = \{([^}]*)\}/)?.[1].matchAll(/\w+: (\d+)/g) ?? []].map((m) => m[1]);
  assert.ok(codes.length > 8);
  const texts = source('https.iss').slice(source('https.iss').indexOf('function HttpsPairText'), source('https.iss').indexOf('function HttpsPairProblem'));
  assert.deepEqual(codes.filter((c) => !new RegExp(`^\\s*${c}: Result :=`, 'm').test(texts)), []);
});

/** Exit code of folder-rights.ps1 -Mode readable. @param {string} file */
const readable = (file) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
  fileURLToPath(new URL('folder-rights.ps1', WINDOWS_TOOLS)), '-Mode', 'readable', '-Path', file], { timeout: 90000 }).status;

test('who may read the key: only what the account of the service is part of counts, a deny entry wins', windows, () => {
  const file = path.join(tempDir('lh-readable-'), 'key.pem');
  fs.writeFileSync(file, 'x');
  /** Change the rights of the file. @param {...string} args */
  const rights = (...args) => assert.equal(spawnSync('icacls.exe', [file, ...args], { timeout: 90000 }).status, 0, args.join(' '));
  const own = `${process.env.USERNAME}:F`;
  rights('/inheritance:r', '/grant:r', own, '*S-1-5-32-544:F');
  assert.equal(readable(file), 3, 'administrators only');
  rights('/grant', '*S-1-5-19:R');
  assert.equal(readable(file), 0, 'LocalService may read');
  rights('/remove:g', '*S-1-5-19');
  rights('/grant', '*S-1-5-32-545:R');
  assert.equal(readable(file), 0, 'users may read, the service is one of them');
  rights('/deny', '*S-1-5-19:R');
  assert.equal(readable(file), 3, 'denied');
  rights('/remove:d', '*S-1-5-19');
});

/** Exit code of a script of tools/windows. @param {string} name @param {...string} args */
const script = (name, ...args) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
  fileURLToPath(new URL(name, WINDOWS_TOOLS)), ...args], { timeout: 90000 }).status;

test('who may read the key: a right of everybody is noticed, one of single accounts is not', windows, () => {
  const file = path.join(tempDir('lh-shared-'), 'key.pem');
  fs.writeFileSync(file, 'x');
  /** Change the rights of the file. @param {...string} args */
  const rights = (...args) => assert.equal(spawnSync('icacls.exe', [file, ...args], { timeout: 90000 }).status, 0, args.join(' '));
  /** Exit code of the question whether everybody may read it. */
  const shared = () => script('folder-rights.ps1', '-Mode', 'shared', '-Path', file);
  rights('/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`, '*S-1-5-32-544:F', '*S-1-5-19:R');
  assert.equal(shared(), 0);
  for (const group of ['*S-1-5-32-545', '*S-1-1-0', '*S-1-5-11']) {
    rights('/grant', `${group}:R`);
    assert.equal(shared(), 3, group);
    rights('/remove:g', group);
  }
});

test('port check of the setup: another program is noticed, the running service is not', windows, async () => {
  const listener = spawn(process.execPath, ['-e', "require('net').createServer().listen(0, '127.0.0.1', function () { console.log(this.address().port); })"]);
  try {
    const port = await new Promise((done) => listener.stdout.once('data', (d) => done(String(d).trim())));
    /** Exit code of the check with this service process. */
    const check = (/** @type {number} */ servicePid) => script('port-check.ps1', '-Port', String(port), '-ServicePid', String(servicePid));
    assert.equal(check(0), 3, 'no service');
    assert.equal(check(1), 3, 'another service');
    assert.equal(check(Number(listener.pid)), 0, 'the service itself');
    assert.equal(check(process.pid), 0, 'a child of the service, as with the service shell');
  } finally { listener.kill(); }
  const free = net.createServer();
  const port = await new Promise((done) => free.listen(0, '127.0.0.1', () => done(/** @type {net.AddressInfo} */ (free.address()).port)));
  await new Promise((done) => free.close(done));
  assert.equal(script('port-check.ps1', '-Port', String(port), '-ServicePid', '0'), 0, 'free');
});

test('the generator of the test certificates of setup-check makes pairs the certificate check accepts', windows, () => {
  const root = tempDir('lh-tls-made-');
  const script = `$ErrorActionPreference = 'Stop'; . '${fileURLToPath(new URL('setup-check-https.ps1', WINDOWS_TOOLS))}'
New-TestPem '${root}' 'good' | Out-Null; New-TestPem '${root}' 'old' -40 -1 | Out-Null`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$env:SystemDrive = 'C:'; ${script}`],
    { encoding: 'utf8', timeout: 90000 });
  assert.equal(r.status, 0, r.stderr);
  /** Result of the check for a made pair. */
  const pair = (/** @type {string} */ n) => checkPair(path.join(root, `${n}.pem`), path.join(root, `${n}-key.pem`)).status;
  assert.deepEqual([pair('good'), pair('old')], [0, 8]);
});

// source guard: the Inno part cannot run here (setup-check.ps1 block "https" does). The contract: off by default, the four values are kept for the
// next setup and the silent switches, the service gets the paths only when on, the firewall only in the home network, removed again
test('setup: HTTPS is off by default, kept at an update, only in the home network and removed by the uninstall', () => {
  const iss = source('layerholm.iss'), https = source('https.iss');
  for (const [param, name, fallback] of [['HTTPSPORT', 'HttpsPort', '8443'], ['TLSCERT', 'TlsCert', ''], ['TLSKEY', 'TlsKey', '']]) {
    assert.ok(https.includes(`HttpsValue('${param}', '${name}', '${fallback}')`), param);
    assert.ok(https.includes(`SetPreviousData(Key, '${name}',`), `${name} is stored`);
  }
  assert.match(https, /HttpsValue\('HTTPS', 'Https', '0'\)/);
  assert.match(iss, /RegisterHttpsData\(PreviousDataKey\);/);
  assert.match(iss, /BindEnv\(\) \+\r?\n\s*HttpsEnv\(\) \+/);
  assert.match(https, /Result := HttpsOn\(\) and \(ScopePage\.SelectedValueIndex = SCOPE_NETWORK\);/);
  const rule = iss.split('\n').filter((z) => z.includes('Layerholm (HTTPS Heimnetz)'));
  const added = /add rule .*protocol=TCP localport=\{code:GetHttpsPort\} profile=private remoteip=localsubnet"; Flags: runhidden; Check: HttpsRuleMissing/;
  assert.equal(rule.filter((z) => added.test(z)).length, 1);
  // the app may have added a rule of this name with its command: a plain update leaves it, the uninstall takes it
  assert.deepEqual(rule.filter((z) => /delete rule/.test(z)).map((z) => /Check: (\w+)/.exec(z)?.[1] || ''), ['HttpsRuleStale', '']);
});

// source guard: the Inno part cannot run here (setup-check.ps1 block "https" does). The app's choice stands until the setup is told otherwise
test('setup: only a choice made on purpose drops the choice of the app', () => {
  const iss = source('layerholm.iss'), https = source('https.iss'), change = source('folder-change.iss');
  assert.match(https, /if GetPreviousData\('Https', '0'\) = '1' then Result := not HttpsKept\(\) else Result := HttpsOn\(\);/);
  for (const param of ['HTTPS', 'HTTPSPORT', 'TLSCERT', 'TLSKEY']) assert.ok(https.includes(`(ExpandConstant('{param:${param}|}') <> '')`), param);
  assert.ok(iss.indexOf('HttpsNewChoice := HttpsChosenOnPurpose();') < iss.indexOf('Result := HttpsInstallProblem();'), 'before the values are stored');
  assert.match(iss, /if HttpsNewChoice then begin\r?\n\s*ForceDirectories\(GetDataDir\(''\)\);\r?\n\s*SaveStringToFile\(GetDataDir\(''\) \+ '\\https-reset\.flag'/);
  assert.match(change, /DeleteFile\(GetDataDir\(''\) \+ '\\https-reset\.flag'\);/);
  assert.match(https, /Result := HttpsNewChoice or \(ScopePage\.SelectedValueIndex = SCOPE_LOCAL\);/);
  assert.match(change, /if HttpsRuleTouched then FirewallRun\('delete rule name="Layerholm \(HTTPS Heimnetz\)"'\);/);
  assert.match(source('https.iss'), /ExtractTemporaryFile\('tls-check\.mjs'\);/);
  assert.match(https, /Quoted\(ExpandConstant\('\{tmp\}\\tls-check\.mjs'\)\) \+ ' --check '/);
  assert.ok(iss.includes('Source: "{#Stage}\\app\\lib\\http\\tls-check.mjs"; Flags: dontcopy'), 'the file of the app');
  const start = fs.readFileSync(new URL('../../layerholm/start-windows.ps1', import.meta.url), 'utf8');
  assert.match(start, /\$httpsChosen = .*-ne .*\r?\n/);
  assert.ok(start.includes("(Join-Path $cfg.data 'https-reset.flag')"), 'start-windows -Setup drops the choice of the app too');
});

// source guard: a kept choice must not stop the silent update of the update helper, a new one must stop before anything is changed
test('setup: a certificate is checked before anything is changed, a kept choice never stops the silent update', () => {
  const iss = source('layerholm.iss'), https = source('https.iss');
  const prepare = iss.slice(iss.indexOf('function PrepareToInstall'), iss.indexOf('procedure WriteServiceXml'));
  const call = prepare.indexOf('HttpsInstallProblem()');
  assert.ok(call > 0 && call < prepare.indexOf('ServiceRemove('), 'before the service is removed');
  assert.match(https, /if \(Result <> ''\) and HttpsKept\(\) then begin/);
  assert.match(iss, /\(CurPageID = HttpsPage\.ID\) and not WizardSilent/);
});

// source guard: the Inno part cannot run here (setup-check.ps1 block "https" does). 443 besides 1024 to 65535, a taken port is
// refused, a key that everybody can read is only a hint
test('setup: port 443 is allowed, a taken port is refused, a readable key is a hint and a log line', () => {
  const https = source('https.iss');
  assert.match(https, /if \(P <> 443\) and \(\(P < 1024\) or \(P > 65535\)\) then/);
  assert.match(https, /if Result = '' then Result := HttpsPortTaken\(\);/);
  assert.match(https, /if Hint <> '' then SuppressibleMsgBox\('Hinweis: ' \+ Hint, mbInformation, MB_OK, IDOK\);/);
  assert.match(https, /if HttpsKeyShared\(\) <> '' then Log\('HTTPS-Hinweis: ' \+ HttpsKeyShared\(\)\);/);
});

// source guard: a rollback without a change of the folder puts the settings of before back; the run itself is in setup-check.ps1 (block "https")
test('setup rollback: service description, entries, firewall and links go back to the values from before the run', () => {
  const iss = source('layerholm.iss'), change = source('folder-change.iss');
  assert.match(iss, /Restored := ServiceXmlBack\(\);\r?\n\s*Exec\(Service, 'start'/);
  assert.match(iss, /if Restored then SettingsBack\(ExpandConstant\('\{app\}'\)\);/);
  assert.match(change, /LoadStringFromFile\(ExpandConstant\('\{app\}\\layerholm-service\.xml'\), BeforeXml\)/);
  const back = change.slice(change.indexOf('procedure SettingsBack'));
  for (const step of ['RegistryBack()', 'FirewallBack(Folder)', 'HelperBack(Folder)', 'ShortcutsBack(Folder)']) assert.ok(back.includes(step), step);
  // every start menu entry of [Icons] is put back
  for (const [, name] of iss.matchAll(/^Name: "\{autoprograms\}\\([^"]+)"/gm)) assert.ok(change.includes(`'${name}.lnk'`), name);
});

// source guard: texts of the setup include files follow the rules of the main file: no dashes, "du"
test('setup include files: visible texts without dashes and formal address', () => {
  for (const name of ['https.iss', 'folder-change.iss']) {
    const code = source(name).split(/\r?\n/).filter((z) => !/^\s*\/\//.test(z)).map((z) => z.replace(/\s\/\/\s.*$/, ''));
    assert.deepEqual(code.filter((z) => /[–—]|\b(Ihr\w*|Ihnen)\b|\w+en Sie\b/.test(z)), [], name);
  }
});

// source guard: order and calls of the Inno code for a change of the program folder, run for real by setup-check.ps1 (block "folder")
test('setup folder change: the folder of the running service counts, a junction is no change, a rollback restores what Windows remembers', () => {
  const iss = source('layerholm.iss'), change = source('folder-change.iss');
  assert.match(iss, /Old := RunningFolder\(\);\r?\n\s*if Old = '' then Old := PreviousProgramFolder\(\);\r?\n\s*StateRemember\(\);/);
  assert.match(iss, /not SameFolder\(Old, RemoveBackslashUnlessRoot\(ExpandConstant\('\{app\}'\)\)\)/);
  assert.match(iss, /ServiceRestore\(ChangedFrom\);\r?\n\s*SettingsBack\(ChangedFrom\);/);
  // the same rules as [Run], otherwise a rollback would leave other rules than a setup
  for (const name of ['Layerholm (Heimnetz)', 'Layerholm (Druckersuche)', 'Layerholm (HTTPS Heimnetz)']) {
    assert.ok(change.includes(`delete rule name="${name}"`) && change.includes(`FirewallAdd('${name}'`) && iss.includes(`name=""${name}""`), name);
  }
});
