// Virus scan: freshclam log, states and Defender answers

import test from 'node:test';
import assert from 'node:assert/strict';
import { freshclamRunOk, defenderVerdict, createVirusScan } from '../../layerholm/lib/backup/virus-scan.js';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import fs from 'node:fs';

// ---------- virus scan ----------
// Unit test: evaluation of the freshclam log (lib/backup/virus-scan.js) – did the last run confirm the latest state?
// The log lines are reproduced (structure like freshclam 1.4), not real logs.

const run = (lines) => `Sat Nov 28 18:51:49 2026 -> ClamAV update process started at Sat Nov 28 18:51:49 2026\n${lines.join('\n')}\n`;

test('freshclam: last run "up to date" or "updated" counts as confirmed', () => {
  assert.equal(freshclamRunOk(run(['-> daily.cld database is up-to-date (version: 28194)', '-> main.cvd database is up-to-date (version: 63)'])), true);
  assert.equal(freshclamRunOk(run(['-> daily.cld updated (version: 28195, sigs: 1)'])), true);
  assert.equal(freshclamRunOk(run(['-> WARNING: Your ClamAV installation is OUTDATED!', '-> daily.cvd database is up-to-date (version: 28194)'])), true);
});

test('freshclam: error in the last run or no daily entry does not count', () => {
  assert.equal(freshclamRunOk(run(['-> ERROR: Can\'t download daily.cvd from https://database.clamav.net/daily.cvd'])), false);
  assert.equal(freshclamRunOk(run(['-> daily.cld database is up-to-date (version: 28194)', '-> ERROR: Update failed'])), false);
  assert.equal(freshclamRunOk(run(['-> Received signal: wake up'])), false);
  assert.equal(freshclamRunOk(''), false);
});

test('freshclam: only the last run counts', () => {
  const old = run(['-> daily.cld database is up-to-date (version: 28190)']);
  assert.equal(freshclamRunOk(old + run(['-> ERROR: Can\'t connect'])), false);
  assert.equal(freshclamRunOk(run(['-> ERROR: Can\'t connect']) + old), true);
});

test('ClamAV DNS: daily number from the TXT entry', async () => {
  const { clamDailyOutTxt: clamDailyOutTxt } = await import('../../layerholm/lib/backup/virus-scan.js');
  assert.equal(clamDailyOutTxt('1.4.7:63:28194:1795892400:1:90:49192:339'), 28194);
  assert.equal(clamDailyOutTxt('broken'), null);
  assert.equal(clamDailyOutTxt('1.4.7:63:-5:0'), null);
});

test('DNS confirms the state only for the same number – a smaller one (outdated/forged) counts as unknown (B4)', async () => {
  const { clamDnsConfirmed: clamDnsConfirmed } = await import('../../layerholm/lib/backup/virus-scan.js');
  assert.equal(clamDnsConfirmed(28194, 28194), true);
  assert.equal(clamDnsConfirmed(28194, 28000), false);
  assert.equal(clamDnsConfirmed(28194, 28200), false);
  assert.equal(clamDnsConfirmed(null, 28194), false);
  assert.equal(clamDnsConfirmed(28194, null), false);
});

// ---------- virus scan states ----------
// Unit test: the scan states of lib/backup/virus-scan.js are the English words the wish file code compares (clean, found, error, unchecked).

const source = fs.readFileSync(new URL('../../layerholm/lib/backup/virus-scan.js', import.meta.url), 'utf8');
const states = [...source.matchAll(/state: '(\w+)'/g)].map((m) => m[1]);

// source guard: contract of words between scanner and file code; the states are collected from the scanner so a new one cannot be missed
test('scan states: every state the scanner returns is one of the four English words', () => {
  assert.ok(states.length >= 6, 'the scanner returns states');
  assert.deepEqual([...new Set(states)].sort(), ['clean', 'error', 'found', 'unchecked']);
});

// source guard: contract of words; the file code has to compare exactly the collected states
test('scan states: the wish file code compares the same words (counter-check: a German state would not match)', () => {
  const files = fs.readFileSync(new URL('../../layerholm/lib/guests/wish-files.js', import.meta.url), 'utf8');
  assert.ok(files.includes("result.state !== 'found'") && files.includes("file_state !== 'clean'"));
  assert.ok(!states.some((s) => !files.includes(`'${s}'`) && s !== 'error'), 'every returned state appears in the wish file code');
});

// ---------- defender verdict ----------
// MpCmdRun answers exit code 2 both for a detection and for a scanning error (Microsoft documentation). Only a named detection may
// count as infected, because the app deletes an infected file. The sample outputs are reconstructed, NOT recorded on a real Windows.

test('Defender: exit code 2 counts as a virus only when the output names one', () => {
  const found = 'Scan starting...\nScan finished.\nScanning C:\\q\\a.stl found 1 threats.\n\nThreat                  : Virus:DOS/EICAR_Test_File\n';
  assert.deepEqual(defenderVerdict(2, found), { state: 'found', detail: 'Microsoft Defender: Virus:DOS/EICAR_Test_File' });
  assert.equal(defenderVerdict(2, 'Scanning C:\\q\\a.stl found 2 threats.').state, 'found');
  for (const out of ['', 'CmdTool: Failed with hr = 0x80508023. Check the log file', 'Scanning C:\\q\\a.stl found no threats.', 'found 0 threats']) {
    assert.equal(defenderVerdict(2, out).state, 'error', out);
  }
});

test('Defender: 0 is clean, any other code is an error', () => {
  assert.equal(defenderVerdict(0, '').state, 'clean');
  for (const code of [1, -1, null]) assert.equal(defenderVerdict(code, 'Threat : x').state, 'error', String(code));
});

// ---------- state after an update ----------
// An update of the signatures has to be asked for again at once. monoMs() counts from the start of the process, so "0" as the time of
// the last query meant "asked at the start" and the old state stayed for up to 30 minutes (p16h N2). No program runs here.

/** A started program that answers with the state of Defender or ClamAV. @param {string[]} args */
function fakeProgram(args) {
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
  setImmediate(() => {
    child.stdout.emit('data', args.includes('--version') ? 'ClamAV 1.0.7/27500/Mon Jan 5 09:30:00 2026' : '{"AntivirusEnabled":true,"sig":"2026-01-05T09:30:00Z"}');
    child.emit('close', 0);
  });
  return child;
}

test('after an update of the signatures the state is queried again, also shortly after the start', async (t) => {
  let queries = 0;
  t.mock.method(childProcess, 'spawn', (cmd, args) => { queries += Number(args.includes('-Command') || args.includes('--version')); return fakeProgram(args); });
  // Defender (Windows) or the system service (Linux) is there; the signature files make ClamAV ready
  t.mock.method(fs, 'existsSync', () => true);
  t.mock.method(fs, 'readdirSync', () => ['daily.cvd']);
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const scanner = createVirusScan({ DATA_DIR: 'unused' });
  /** Ask for the state and let a started query finish. */
  const ask = async () => { scanner.info(); for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  await ask();
  await ask();
  assert.equal(queries, 1, 'the state is kept');
  await scanner.update(true);
  await ask();
  assert.equal(queries, 2, 'asked again after the update');
});
