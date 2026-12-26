// Guard over the tests themselves: habits that made runs hang, leave traces or depend on the machine.
// Every finding names file and line. A new test that needs an exception states the reason in the list below.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const TESTS = path.join(import.meta.dirname, '..');
const FILES = fs.readdirSync(TESTS, { recursive: true }).map(String).filter((f) => f.endsWith('.mjs')).map((f) => f.replaceAll('\\', '/'));
/** This file names the patterns, so it is not scanned */
const SELF = 'unit/test-habits.test.mjs';

/**
 * Text of the call that starts at the opening bracket (brackets in strings are not special enough to matter for these calls).
 * @param {string} text source
 * @param {number} open index of "("
 * @returns {string}
 */
function callText(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    if (text[i] === ')' && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

/**
 * All places in the tests where the pattern matches and the check says it is a finding.
 * @param {RegExp} pattern global pattern
 * @param {(match: RegExpMatchArray, text: string) => boolean} [finding] default: every match
 * @returns {string[]} "file:line"
 */
function places(pattern, finding = () => true) {
  return FILES.filter((f) => f !== SELF).flatMap((f) => {
    const text = fs.readFileSync(path.join(TESTS, f), 'utf8');
    return [...text.matchAll(pattern)].filter((m) => finding(m, text)).map((m) => `${f}:${text.slice(0, m.index).split('\n').length}`);
  });
}

test('every synchronous child process has a time limit (a blocked event loop stops the time limit of node:test)', () => {
  const calls = /\b(?:spawnSync|execFileSync|execSync)\s*\(/g;
  assert.deepEqual(places(calls, (m, text) => !/\btimeout\b/.test(callText(text, Number(m.index) + m[0].length - 1))), []);
});

test('no test writes its practice folder into the sources (other tests read them at the same time)', () => {
  assert.deepEqual(places(/mkdtempSync\(path\.join\((?:ROOT|APP|APP_SRC|REPO|TESTS)\b/g), []);
});

test('temporary folders come from tempDir(), which removes them', () => {
  // temp-cleanup-test.mjs leaves a folder behind on purpose: it checks that the runner removes it
  assert.deepEqual(places(/mkdtempSync\(path\.join\(os\.tmpdir\(\)/g).filter((p) => !p.startsWith('temp-cleanup-test.mjs:')), []);
});

test('no test calls chromePath(), which ends the whole process when Chrome is missing', () => {
  assert.deepEqual(places(/(?<![\w.])chromePath\(\)(?!`| would)/g), []);
});

test('no test() is there only to clean up (it would run before the tests that follow it when the order changes): use test.after', () => {
  assert.deepEqual(places(/^test\(['"`](?:aufräumen|cleanup|clean up)['"`]/gim), []);
});

/** Calls that can wait a fixed time */
const WAIT_CALL = /\b(?:setTimeout|sleep|wait|pause|delay)\(/g;
/** A comment, not the "//" of an address */
const COMMENT = /(?<![:\\/])\/\//;

/**
 * Is this call a fixed wait of 100 ms or more (its last argument a number) with no comment on the line where it ends?
 * @param {RegExpMatchArray} m match of WAIT_CALL
 * @param {string} text source
 * @returns {boolean}
 */
function bareWait(m, text) {
  const open = Number(m.index) + m[0].length - 1, call = callText(text, open);
  const ms = /(?:\(|,)\s*(\d[\d_]*)\s*\)$/.exec(call);
  if (!ms || Number(ms[1].replaceAll('_', '')) < 100) return false;
  const end = text.indexOf('\n', open + call.length);
  return !COMMENT.test(text.slice(text.lastIndexOf('\n', open + call.length) + 1, end < 0 ? text.length : end));
}

test('no fixed wait without a reason: wait for the condition (waitUntil, settled, statePolls, syncRounds), or say on the line why the time itself matters', () => {
  assert.deepEqual(places(WAIT_CALL, bareWait), []);
});

test('counter-check: the patterns find what they are meant to find', () => {
  const sample = "spawnSync('a', ['b'])";
  assert.ok(!/\btimeout\b/.test(callText(sample, sample.indexOf('('))));
  assert.match("fs.mkdtempSync(path.join(ROOT, 'x'))", /mkdtempSync\(path\.join\((?:ROOT|APP)\b/);
  /** Would the guard report a wait in this line? @param {string} line @returns {boolean} */
  const reported = (line) => [...line.matchAll(WAIT_CALL)].some((m) => bareWait(m, line));
  for (const bare of ['await new Promise((r) => setTimeout(r, 300));', 'await sleep(1_500);', 'await s.wait(400);', 'await setTimeout(500);',
    "setTimeout(() => done(false), 2000); fetch('http://127.0.0.1/x');", 'setTimeout(() => { stop(); }, 300);']) assert.ok(reported(bare), bare);
  const fine = ['await sleep(300); // nothing may arrive', 'await sleep(20);', 'setTimeout(stop, ms);', 'await wait(() => ready, 5000, ms);'];
  for (const line of fine) assert.ok(!reported(line), line);
});
