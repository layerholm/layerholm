// Model of the scale firmware for tests against the real server: WHEN it sends a measurement or asks for a job, and WHAT it sends.
// The decisions are not rebuilt here: the block TESTABLE-BEGIN … END of scale/firmware/scale_logic.h is translated to JavaScript and run, the same way
// as scale/firmware/test-send-decision.mjs does it, so a change of the firmware is tested along. The rest mirrors layerholm-scale.yaml: 200 ms loop,
// poll_pending (every 20 s on the empty scale, 2.8: with a steady roll), send_measurement and picking a roll on the scale.
// Version '2.7' is the same scale without the job: it never reads "rest" and never asks with a roll lying on it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HEADER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scale', 'firmware', 'scale_logic.h');
/** step of the main loop; a roll is "steady" this long after it was placed; empty scale asks this often; rest after an error answer */
const TICK_MS = 200, SETTLE_MS = 1000, SLOW_POLL_MS = 20000, PAUSE_DENIED_MS = 300000, PAUSE_ERROR_MS = 120000;

/**
 * The decisions of the firmware, translated from the header (plain int/bool C++).
 * @returns {Record<string, any>} its functions and constants
 */
export function firmwareLogic() {
  const block = fs.readFileSync(HEADER, 'utf8').match(/\/\/ TESTABLE-BEGIN[^\n]*\n([\s\S]*?)\/\/ TESTABLE-END/);
  if (!block) throw new Error('TESTABLE block missing in scale_logic.h');
  /** @type {string[]} */
  const names = [];
  /** Remember a name of the block and give back its JavaScript. @param {string} name @param {string} code @returns {string} */
  const keep = (name, code) => { names.push(name); return code; };
  const js = block[1].replace(/\/\/[^\n]*/g, '')
    .replace(/^const\s+int\s+(\w+)\s*=/gm, (_, n) => keep(n, `const ${n} =`))
    .replace(/^inline\s+(?:bool|int)\s+(\w+)\s*\(([^)]*)\)\s*\{/gm,
      (_, n, params) => keep(n, `function ${n}(${params.split(',').map((p) => p.trim().split(/\s+/).pop()).join(', ')}) {`))
    .replace(/\bconst\s+(?:bool|int)\s+/g, 'const ');
  return new Function(`${js}\nreturn { ${names.join(', ')} };`)();
}

/** Forget everything about the roll (the scale is empty again). @param {any} s scale @returns {void} */
function forget(s) {
  Object.assign(s, { state: 1, sent: false, steadySince: 0, restNr: 0, restSentNr: 0, uid: '', url: '', picked: 0, restShown: false });
}
/** Body of POST /api/scale. @param {any} s scale @returns {object} */
function measurementBody(s) {
  const L = s.logic, kind = L.body_kind(s.picked > 0, !!s.uid, !!s.url), body = { grams: Math.round(s.weight * 10) / 10 };
  if (s.picked > 0) body.spool_id = s.picked;
  if (kind !== L.BODY_GRAMS && kind !== L.BODY_SPOOL && s.uid !== null) body.uid = s.uid;
  if (kind === L.BODY_UID_URL || kind === L.BODY_SPOOL_UID_URL) body.url = s.url;
  return s.name ? { ...body, scale: s.name } : body;
}
/** Send the measurement and take over the answer. @param {any} s scale @returns {Promise<void>} */
async function send(s) {
  const body = measurementBody(s), r = await s.post('scale', body);
  s.sends.push({ at: s.now, body, status: r.status, answer: r.body });
  if (r.status !== 200) { s.state = 7; return; }
  const rest = s.version === '2.8' && !!r.body.rest_weigh; // the firmware also reads the field of older apps, this server sends only this one
  s.restShown = rest;
  if (s.version !== '2.8') { s.state = 5; return; }
  s.restSentNr = s.logic.sent_nr_after_answer(s.restSentNr, rest);
  s.state = s.logic.state_after_answer(!!r.body.known, !!s.uid, s.picked > 0);
}
/** poll_pending of the firmware. @param {any} s scale @returns {Promise<void>} */
async function poll(s) {
  s.lastPoll = s.now;
  const r = await s.post('scale/pending', s.name ? { scale: s.name } : {});
  s.polls.push({ at: s.now, status: r.status, body: r.body, bytes: r.bytes });
  if (r.status !== 200) {
    s.restNr = 0;
    s.pausedUntil = s.now + (r.status === 401 || r.status === 403 ? PAUSE_DENIED_MS : PAUSE_ERROR_MS);
    return;
  }
  s.wait = r.body.wait || null;
  if (s.version !== '2.8') return;
  s.restNr = r.body.rest && r.body.rest.nr > 0 ? r.body.rest.nr | 0 : 0; // the firmware reads it into a 32-bit int
  s.restTime = s.now;
  s.restSentNr = s.logic.sent_nr_after_poll(s.restSentNr, s.restNr);
}
/** 200 ms loop with a roll on the scale. @param {any} s scale @returns {Promise<void>} */
async function decide(s) {
  const L = s.logic;
  if (s.now - s.placedAt < SETTLE_MS) { if (!s.sent) s.state = 2; return; }
  if (!s.sent && !s.steadySince) s.steadySince = s.now;
  const nr = s.version === '2.8' ? L.rest_nr_fresh(s.restNr, s.now - s.restTime) : 0;
  const step = L.next_step(s.sent, s.state, s.picked > 0, !!s.url, !!s.uid, s.sent ? 0 : s.now - s.steadySince, nr, s.restSentNr);
  if (step === L.STEP_SEND) {
    s.restSentNr = L.sent_nr_on_send(s.restSentNr, nr);
    s.sent = true;
    await send(s);
  } else if (step === L.STEP_NO_CHIP) s.state = 6;
  else if (step === L.STEP_LOOK) s.state = 3;
}
/** One step of the main loop. @param {any} s scale @returns {Promise<void>} */
async function tick(s) {
  if (s.weight > 0) await decide(s); else if (s.state !== 1) forget(s);
  if (s.now < s.pausedUntil) return;
  const slow = s.state === 1 && s.now - s.lastSlow >= SLOW_POLL_MS;
  if (slow) s.lastSlow = s.now;
  const fast = s.version === '2.8' && s.logic.fast_poll_due(s.state, s.weight > 0, false, s.now - s.lastPoll);
  if (slow || fast) await poll(s);
}

/**
 * One scale.
 * @param {{ logic: Record<string, any>, post: (route: string, body: object) => Promise<any>, version?: string, name?: string }} x
 *   post sends a request with the device key; name is what a scale with a name sends as "scale" (the firmware sends none)
 * @returns {any} scale: place(grams, chip), lift(), pick(spoolId), sends, polls, state
 */
export function createScale({ logic, post, version = '2.8', name = '' }) {
  const s = { logic, post, version, name, now: 0, weight: 0, placedAt: 0, sends: [], polls: [], wait: null,
    pausedUntil: 0, lastPoll: -SLOW_POLL_MS, lastSlow: -SLOW_POLL_MS, restTime: -SLOW_POLL_MS };
  forget(s);
  /** Put a roll on the scale. @param {number} grams @param {{ uid?: string, url?: string }} [chip] @returns {void} */
  s.place = (grams, chip = {}) => { Object.assign(s, { weight: grams, placedAt: s.now, state: 2, uid: chip.uid || '', url: chip.url || '' }); };
  /** Take the roll off. @returns {void} */
  s.lift = () => { s.weight = 0; };
  /** "Choose roll" on the scale: sends at once with spool_id. @param {number} id @returns {Promise<void>} */
  s.pick = async (id) => { s.picked = id; s.sent = true; await send(s); };
  s.tick = () => tick(s);
  return s;
}
/**
 * Let time pass for one or more scales; advance() moves the clock of the server.
 * @param {any[]} scales
 * @param {number} ms
 * @param {(step: number) => void} advance
 * @returns {Promise<void>}
 */
export async function runScales(scales, ms, advance) {
  for (let t = 0; t < ms; t += TICK_MS) {
    advance(TICK_MS);
    for (const s of scales) { s.now += TICK_MS; await s.tick(); }
  }
}
