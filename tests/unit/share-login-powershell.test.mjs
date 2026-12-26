// Sign-in to a Windows share: the password goes to PowerShell on standard input only, never on the command line; the script reads it from
// there and the call has a time limit. execFileSync is replaced, so nothing is started and no share is contacted.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const calls = [];
let answer = '0\r\n';
mock.method(childProcess, 'execFileSync', (file, args, options) => { calls.push({ file, args, options }); return answer; });
syncBuiltinESMExports();
const { shareLogin, releasesForgotten } = await import('../../layerholm/lib/backup/windows-share.js');

const account = { target: '\\\\server.invalid\\sicherung', user: 'workshop', domain: 'HAUS', pass: 'Geheim "mit" $Zeichen' };
const windows = { platform: 'win32' };

test('password only on standard input, script without it, time limit set', () => {
  releasesForgotten();
  shareLogin(account, windows);
  assert.equal(calls.length, 1);
  const { file, args, options } = calls[0];
  assert.match(file, /WindowsPowerShell\\v1\.0\\powershell\.exe$/);
  assert.ok(!args.join(' ').includes('Geheim'), 'not on the command line');
  const script = Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  assert.ok(script.includes('[Console]::In.ReadToEnd()') && !script.includes('Geheim'), 'the script reads standard input');
  assert.deepEqual(JSON.parse(options.input), { remote: '\\\\server.invalid\\sicherung', user: 'HAUS\\workshop', pass: account.pass });
  assert.ok(options.timeout > 0 && options.timeout <= 60000, `time limit ${options.timeout}`);
  shareLogin(account, windows);
  assert.equal(calls.length, 1, 'signed in once, not again');
});

test('a Windows error code becomes a message without the password, and the next try signs in again', () => {
  releasesForgotten();
  calls.length = 0;
  answer = '1326\r\n';
  assert.throws(() => shareLogin(account, windows), (e) => /Benutzer oder Passwort stimmt nicht/.test(e.message) && !e.message.includes('Geheim'));
  answer = '4711';
  assert.throws(() => shareLogin(account, windows), /Windows-Fehler 4711/);
  assert.equal(calls.length, 2);
});
