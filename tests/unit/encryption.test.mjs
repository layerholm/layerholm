// Unit tests: encryption of the backup packages (lib/auth/encryption.js). Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { keyCreate, encryptPower, decrypt, isEncrypted, checkWithKey, layoutCheck, passwordCheck,
  passwordChange, passwordProblem, EncryptionError, MAGIC,
  codeCreate, isCode, codeNormalize, passwordWithCodeSet, codeRenew } from '../../layerholm/lib/auth/encryption.js';
import { tempDir } from '../../tools/temp-run.mjs';

const dir = tempDir('vs-');
const PW = 'Ein sicheres Passwort 1';
const S = await keyCreate(PW);

/** Write plaintext encrypted into a file. */
async function write(clear, name, key = S) {
  const file = path.join(dir, name), power = encryptPower(key);
  await pipeline(Readable.from([clear]), power, fs.createWriteStream(file));
  return { file, stream: power };
}
/** Error code of a rejected call (null = no error). @param {Promise<any>} p @returns {Promise<string|null>} */
const code = async (p) => { try { await p; } catch (e) { return e.code; /* the error code is the result */ } return null; };

test('Round trip: small, empty, several blocks', async () => {
  for (const [n, clear] of [['small', Buffer.from('Hallo Layerholm ÄÖÜ')], ['empty', Buffer.alloc(0)], ['large', crypto.randomBytes(2.5 * 1024 * 1024 + 7)],
    ['exact', crypto.randomBytes(1024 * 1024)]]) {
    const { file } = await write(clear, `${n}.enc`);
    assert.ok(isEncrypted(file));
    assert.ok(!clear.length || !fs.readFileSync(file).includes(clear.subarray(0, 16)), 'plaintext must not appear in the package');
    await decrypt(file, `${file}.klar`, PW);
    assert.ok(fs.readFileSync(`${file}.klar`).equals(clear), n);
  }
});

test('Password missing or wrong: clear errors, no plaintext file', async () => {
  const { file } = await write(Buffer.from('geheim'), 'pw.enc');
  assert.equal(await code(decrypt(file, `${file}.k`, '')), 'password_needed');
  assert.equal(await code(decrypt(file, `${file}.k`, 'falsches Passwort!')), 'password_wrong');
  assert.ok(!fs.existsSync(`${file}.k`));
});

test('Negative check: damaged, truncated and rearranged package is rejected', async () => {
  const clear = crypto.randomBytes(3 * 1024 * 1024);
  const { file, stream: power } = await write(clear, 'broken.enc');
  const raw = fs.readFileSync(file);
  /** Write a modified package. @param {string} name @param {(b: Buffer) => Buffer} f @returns {string} path */
  const mut = (name, f) => { const d = path.join(dir, name); fs.writeFileSync(d, f(Buffer.from(raw))); return d; };
  const tilted = mut('tilted.enc', (b) => { b[b.length - 100000] ^= 1; return b; });
  assert.equal(await code(decrypt(tilted, `${tilted}.k`, PW)), 'damaged');
  assert.ok(!fs.existsSync(`${tilted}.k`));
  const short = mut('short.enc', (b) => b.subarray(0, b.length - 5));
  assert.equal(await code(decrypt(short, `${short}.k`, PW)), 'damaged');
  // truncated exactly at a block end (last block missing): detected via the "last block" marker
  const firstBlockEnd = power.headLength + 4 + 1024 * 1024 + 16;
  const atBlock = mut('atblock.enc', (b) => b.subarray(0, firstBlockEnd));
  assert.equal(await code(decrypt(atBlock, `${atBlock}.k`, PW)), 'damaged');
  assert.equal((await layoutCheck(short)).ok, false);
  assert.equal((await layoutCheck(file)).ok, true);
  assert.equal(await checkWithKey(file, power.fileKey, power.headLength), clear.length);
  await assert.rejects(checkWithKey(tilted, power.fileKey, power.headLength));
});

test('Every package has its own key; the same password opens all', async () => {
  const a = await write(Buffer.from('x'), 'a.enc'), b = await write(Buffer.from('x'), 'b.enc');
  assert.ok(!a.stream.fileKey.equals(b.stream.fileKey));
  assert.ok(!fs.readFileSync(a.file).equals(fs.readFileSync(b.file)));
});

test('Check and change password: old package needs the old, new package the new password', async () => {
  await passwordCheck(S, PW);
  assert.equal(await code(passwordCheck(S, 'not the right one')), 'password_wrong');
  const old = await write(Buffer.from('old'), 'old.enc');
  const S2 = await passwordChange(S, PW, 'Ganz neues Passwort 2');
  const fresh = await write(Buffer.from('new'), 'fresh.enc', S2);
  await decrypt(fresh.file, `${fresh.file}.k`, 'Ganz neues Passwort 2');
  assert.equal(fs.readFileSync(`${fresh.file}.k`, 'utf8'), 'new');
  assert.equal(await code(decrypt(fresh.file, `${fresh.file}.k2`, PW)), 'password_wrong');
  await decrypt(old.file, `${old.file}.k`, PW);
  assert.equal(await code(passwordChange(S, 'wrong wrong', 'Ganz neues Passwort 2')), 'password_wrong');
});

test('Minimum length and detection of normal files', () => {
  assert.ok(passwordProblem('short'));
  assert.equal(passwordProblem('lang genug hier'), null);
  const t = path.join(dir, 'normal.tar'); fs.writeFileSync(t, Buffer.concat([Buffer.from('layerholm-migration.json'), Buffer.alloc(600)]));
  assert.equal(isEncrypted(t), false);
  assert.equal(isEncrypted(path.join(dir, 'does-not-exist')), false);
  assert.equal(MAGIC.toString('hex'), '4453545542452d454e43310a', 'the bytes existing files start with');
  assert.ok(new EncryptionError('x', 'y') instanceof Error);
});

/** Write plaintext 'x' with key s and read it with the secret; returns the error code or the plaintext. */
async function read(s, secret) {
  const w = await write(Buffer.from('x'), `l${crypto.randomBytes(3).toString('hex')}.enc`, s);
  const error = await code(decrypt(w.file, `${w.file}.k`, secret));
  return { failure: error, file: w.file, plain: error ? null : fs.readFileSync(`${w.file}.k`, 'utf8') };
}

test('Code: shape, randomness, tolerant input', () => {
  const c = codeCreate();
  assert.match(c, /^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{2}$/);
  assert.ok(isCode(c) && isCode(c.toLowerCase().replace(/-/g, ' ')));
  assert.notEqual(codeCreate(), c);
  assert.equal(codeNormalize(' ab-cd '), 'ABCD');
  assert.ok(!isCode('too short') && !isCode(PW) && !isCode(`${c}X`));
});

test('Code opens packages like the password; wrong code and password without code wrap fail', async () => {
  const c = codeCreate(), SC = await keyCreate(PW, c);
  const withCode = await read(SC, c);
  assert.equal(withCode.plain, 'x');
  assert.equal((await read(SC, PW)).plain, 'x');
  assert.equal((await read(SC, c.toLowerCase().replace(/-/g, ''))).plain, 'x');
  assert.equal((await read(SC, codeCreate())).failure, 'password_wrong', 'wrong code');
  assert.equal((await read(S, c)).failure, 'password_wrong', 'key without code: the code opens nothing');
  assert.ok(!fs.readFileSync(withCode.file).includes(c), 'the code appears nowhere in the package');
  assert.ok(!JSON.stringify(SC).includes(codeNormalize(c)), 'the code is not in the key');
});

test('Password forgotten: new password via code; old code only applies to old packages', async () => {
  const c1 = codeCreate(), S1 = await keyCreate(PW, c1), old = await read(S1, PW);
  const { keyRecord: S2, code: c2 } = await passwordWithCodeSet(S1, c1, 'Neues Passwort nach Code 3');
  assert.notEqual(c2, c1);
  const fresh = await read(S2, 'Neues Passwort nach Code 3');
  assert.equal(fresh.plain, 'x');
  assert.equal((await read(S2, c2)).plain, 'x', 'new code opens new packages');
  assert.equal((await read(S2, c1)).failure, 'password_wrong', 'old code does not open new packages');
  assert.equal((await read(S2, PW)).failure, 'password_wrong', 'old password does not open new packages');
  // old packages carry the old header
  assert.equal(await code(decrypt(old.file, `${old.file}.k2`, c1)), null, 'old code opens old packages');
  assert.equal(await code(decrypt(old.file, `${old.file}.k3`, PW)), null, 'old password opens old packages');
  assert.equal(await code(passwordWithCodeSet(S1, codeCreate(), 'Neues Passwort nach Code 3')), 'password_wrong', 'wrong code sets nothing');
  assert.equal(await code(passwordWithCodeSet(S1, 'too short', 'Neues Passwort nach Code 3')), 'password_wrong');
  assert.equal(await code(passwordWithCodeSet(S, c1, 'Neues Passwort nach Code 3')), 'no_code', 'key without code');
});

test('Password change keeps the code valid; new code needs the password and invalidates the old one for new packages', async () => {
  const c1 = codeCreate(), S1 = await keyCreate(PW, c1);
  const S2 = await passwordChange(S1, PW, 'Anderes Passwort 77');
  assert.equal((await read(S2, c1)).plain, 'x', 'code stays valid after password change');
  assert.equal(await code(codeRenew(S2, 'wrong password 1')), 'password_wrong');
  const { keyRecord: S3, code: c2 } = await codeRenew(S2, 'Anderes Passwort 77');
  assert.equal((await read(S3, c2)).plain, 'x');
  assert.equal((await read(S3, c1)).failure, 'password_wrong', 'old code invalid for new packages');
  assert.equal((await read(S3, 'Anderes Passwort 77')).plain, 'x');
});

test('Header with scrypt values above the memory limit: "damaged" instead of a raw RangeError (f2d2-6)', async () => {
  /** Key with different scrypt values in the header. @param {number} N @param {number} r @returns {any} */
  function withValue(N, r) { return { ...S, wrapped: { ...S.wrapped, N, r } }; }
  // N = 131072 (r = 8) is below the old upper bound 2^20, but needs 128 MiB and exceeds scrypt's maxmem
  assert.equal(await code(passwordCheck(withValue(131072, 8), PW)), 'damaged');
  assert.equal(await code(passwordCheck(withValue(65536, 16), PW)), 'damaged');
  // 64 MiB fit: the key does not match because of the changed values, but that is "wrong password", not a crash
  assert.equal(await code(passwordCheck(withValue(65536, 8), PW)), 'password_wrong');
});
