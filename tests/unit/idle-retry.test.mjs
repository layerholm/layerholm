// Idle switch-off after a failure (the socket does not answer): tried again later with every protection rule checked anew, said
// once per idle period; the idle hint of a hot printer no longer contradicts itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { idleOf } from './idle.helpers.mjs';

const MINUTE = 60000;
/** A printer that is surely idle. @returns {Record<string, any>} */
const idle = () => ({ status: 'connected', since: new Date(0).toISOString(), last_msg_at: new Date().toISOString(), print: { state: 'IDLE' },
  nozzles: [{ id: 0, temp: { cur: 25, tgt: 0 } }], bed: { cur: 25, tgt: 0 }, ams: [] });

/** Run minutely checks. @param {import('node:test').TestContext} t @param {number} minutes @param {() => void} [each] */
async function minutes(t, minutes, each = () => {}) {
  for (let i = 0; i < minutes; i++) {
    each();
    t.mock.timers.tick(MINUTE);
    for (let j = 0; j < 5; j++) await null;
  }
}

/** The module with a socket that fails until plug.dead is false. @param {import('node:test').TestContext} t */
function world(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1000 * MINUTE });
  t.mock.method(performance, 'now', () => Date.now()); // the app counts the time that really passed: it goes on with the clock here
  t.mock.method(console, 'error', () => {});
  const plug = { dead: true, silent: false, tries: 0 }, live = idle();
  const m = idleOf(live, { fresh: () => (plug.silent ? null : { w: 5, on: true }),
    powerSwitch: async () => { plug.tries++; if (plug.dead) throw new Error('Tasmota x: nicht erreichbar'); } });
  /** Keep the report current. */
  const report = () => { live.last_msg_at = new Date().toISOString(); };
  /** Messages with that key prefix. @param {string} prefix @returns {any[]} */
  const notes = (prefix) => m.notes.filter((n) => n[1].startsWith(`${prefix}:`));
  return { plug, live, report, notes };
}

test('a failed switch-off is tried again with a pause, and reported once', async (t) => {
  const w = world(t);
  await minutes(t, 4, w.report);
  assert.equal(w.plug.tries, 1, 'no new try within 5 minutes');
  w.plug.silent = true; // after a minute without answer there is no reading at all
  await minutes(t, 17, w.report);
  assert.equal(w.plug.tries, 5);
  assert.equal(w.notes('idlefail').length, 1);
  w.plug.dead = false;
  await minutes(t, 6, w.report);
  assert.equal(w.notes('idleoff').length, 1, 'reported as off only after it worked');
  const tries = w.plug.tries;
  await minutes(t, 10, w.report);
  assert.equal(w.plug.tries, tries, 'done: no further commands');
});

test('the rules are checked again before every try: a print or a hot nozzle stops the retry', async (t) => {
  const w = world(t);
  await minutes(t, 1, w.report);
  for (const change of [() => { w.live.print.state = 'RUNNING'; }, () => { w.live.print.state = 'IDLE'; w.live.nozzles[0].temp.cur = 200; },
    () => { w.live.nozzles = []; }]) {
    change();
    w.plug.silent = !w.plug.silent;
    await minutes(t, 12, w.report);
    assert.equal(w.plug.tries, 1);
  }
});

test('hint of a hot printer: no "stays on" next to "switches off automatically"', async (t) => {
  const w = world(t);
  w.live.nozzles[0].temp.cur = 240;
  await minutes(t, 1, w.report);
  const text = w.notes('idle')[0][2].text;
  assert.match(text, /Darum bleibt er vorerst an\./);
  assert.doesNotMatch(text, /Automatisch aus nach/);
  assert.match(text, /Spricht nichts mehr dagegen, schaltet die App ihn ab 60 min Leerlauf aus\./);
});
