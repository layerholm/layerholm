// Checks the send decision of the scale firmware for "Mit Waage wiegen" (weigh with scale, also without a chip).
// The functions between TESTABLE-BEGIN and TESTABLE-END in scale_logic.h are translated to JavaScript and run here,
// so the test always uses the code that goes onto the scale. A small model of the 200 ms loop and of the job poll
// in layerholm-scale.yaml drives them through whole placements.
// Counter-check: the same scenarios run against deliberately broken copies of the header; each one must fail.
// Run: node scale/firmware/test-send-decision.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const HEADER = fs.readFileSync(path.join(DIR, 'scale_logic.h'), 'utf8');
const YAML = fs.readFileSync(path.join(DIR, 'layerholm-scale.yaml'), 'utf8');

/**
 * Translate the TESTABLE block (plain int/bool C++) to JavaScript.
 * @param {string} source header text
 * @returns {Record<string, any>} the functions and constants
 */
function load(source) {
  const m = source.match(/\/\/ TESTABLE-BEGIN[^\n]*\n([\s\S]*?)\/\/ TESTABLE-END/);
  if (!m) throw new Error('TESTABLE block missing in scale_logic.h');
  const names = [];
  const js = m[1]
    .replace(/\/\/[^\n]*/g, '')
    .replace(/^const\s+int\s+(\w+)\s*=/gm, (_, n) => { names.push(n); return `const ${n} =`; })
    .replace(/^inline\s+(?:bool|int)\s+(\w+)\s*\(([^)]*)\)\s*\{/gm, (_, n, params) => {
      names.push(n);
      const args = params.split(',').map((p) => p.trim().split(/\s+/).pop()).filter(Boolean);
      return `function ${n}(${args.join(', ')}) {`;
    })
    .replace(/\bconst\s+(?:bool|int)\s+/g, 'const ');
  if (/\b(?:std::|uint32_t|float|char)\b/.test(js)) throw new Error('TESTABLE block uses more than plain int/bool code');
  return new Function(`${js}\nreturn { ${names.join(', ')} };`)();
}

/**
 * Model of the firmware around one placement (mirrors the 200 ms loop, poll_pending and send_measurement in the YAML).
 * @param {Record<string, any>} L translated functions
 * @param {{ uid?: string, url?: string, picked?: boolean }} chip what lies on the scale
 * @returns {object} scale
 */
function makeScale(L, chip = {}) {
  const s = {
    now: 0, state: 2, sent: false, steadySince: 0, restNr: 0, restTime: -1e9, restSentNr: 0, lastPoll: -1e9,
    uid: chip.uid || '', url: chip.url || '', picked: !!chip.picked, sends: [], polls: 0, onPage: 'main', busyRequest: false,
  };
  /** 200 ms loop with a steady roll on the scale */
  s.tick = () => {
    if (!s.sent && s.steadySince === 0) s.steadySince = s.now || 1;
    const nr = L.rest_nr_fresh(s.restNr, s.now - s.restTime);
    const step = L.next_step(s.sent, s.state, s.picked, !!s.url, !!s.uid, s.sent ? 0 : s.now - s.steadySince, nr, s.restSentNr);
    if (step === L.STEP_SEND) {
      if ((s.sent || (!s.picked && !s.uid)) && (s.onPage !== 'main' || s.busyRequest)) return;
      s.restSentNr = L.sent_nr_on_send(s.restSentNr, nr);
      s.state = 4; s.sent = true;
      s.sends.push({ at: s.now, kind: L.body_kind(s.picked, !!s.uid, !!s.url), nr });
    } else if (step === L.STEP_NO_CHIP) s.state = 6;
    else if (step === L.STEP_LOOK) s.state = 3;
  };
  /** answer of the app to the last measurement */
  s.answer = (restWeigh, known = true) => {
    s.state = L.state_after_answer(known, !!s.uid, s.picked);
    s.restSentNr = L.sent_nr_after_answer(s.restSentNr, restWeigh);
  };
  /** poll result: nr > 0 job, 0 none (or old app without "rest") */
  s.poll = (nr) => { s.polls++; s.lastPoll = s.now; s.restNr = nr > 0 ? nr : 0; s.restTime = s.now; s.restSentNr = L.sent_nr_after_poll(s.restSentNr, s.restNr); };
  /** let time pass in 200 ms steps; app(s) is called whenever the fast poll is due and returns the job number */
  s.run = (ms, app) => {
    for (let t = 0; t < ms; t += 200) {
      s.now += 200;
      s.tick();
      if (s.state === 4) s.answer(app ? app.restWeigh(s) : false, app && app.known ? app.known(s) : true);
      if (app && L.fast_poll_due(s.state, true, s.onPage !== 'main', s.now - s.lastPoll)) s.poll(app.nr(s));
    }
  };
  /** take the roll off: the YAML forgets the job numbers */
  s.empty = () => { Object.assign(s, { state: 1, sent: false, steadySince: 0, restNr: 0, restSentNr: 0 }); };
  return s;
}

/** App stand-in: a job with number nr (0 = none) that answers rest_weigh for measurements while it is open */
const app = (nr) => ({ job: nr, nr() { return this.job; }, restWeigh() { return this.job > 0; } });
/** App without "rest" in scale/pending (older version) */
const oldApp = () => ({ nr: () => 0, restWeigh: () => false });

/**
 * All scenarios; returns the list of failed checks.
 * @param {Record<string, any>} L
 * @returns {string[]}
 */
function scenarios(L) {
  const fails = [];
  const ok = (b, t) => { if (!b) fails.push(t); };

  // 1. Without chip and without job: the weight stays on the scale, nothing is sent, "choose roll"
  let s = makeScale(L);
  s.run(60000, app(0));
  ok(s.sends.length === 0 && s.state === 6, `ohne Chip, ohne Auftrag: nichts senden (gesendet ${s.sends.length}, Zustand ${s.state})`);

  // 2. Without chip, job already open: one measurement with grams only, after the chip wait time
  s = makeScale(L);
  s.run(20000, app(7));
  ok(s.sends.length === 1 && s.sends[0].kind === L.BODY_GRAMS && s.sends[0].nr === 7, `ohne Chip, Auftrag 7: genau einmal nur grams (${JSON.stringify(s.sends)})`);
  ok(s.sends.length === 0 || s.sends[0].at > 3000, 'ohne Chip: erst nach der Wartezeit auf den Chip senden');

  // 3. Without chip, job started after placing (scale waits in state 6, then the poll brings the job)
  s = makeScale(L);
  const late = app(0);
  s.run(10000, late);
  ok(s.sends.length === 0, 'Auftrag kommt später: vorher nichts gesendet');
  late.job = 8;
  s.run(10000, late);
  ok(s.sends.length === 1 && s.sends[0].kind === L.BODY_GRAMS && s.sends[0].nr === 8, `Auftrag nach dem Auflegen: einmal senden (${JSON.stringify(s.sends)})`);

  // 4. Chip with link already sent, job starts afterwards: one more measurement for the job, then never again
  s = makeScale(L, { uid: '04a1', url: 'https://x/R/3' });
  const after = app(0);
  s.run(5000, after);
  ok(s.sends.length === 1 && s.sends[0].kind === L.BODY_UID_URL, 'Chip mit Link: sofort gesendet');
  after.job = 9;
  s.run(30000, after);
  ok(s.sends.length === 2 && s.sends[1].kind === L.BODY_UID_URL && s.sends[1].nr === 9, `Chip schon gesendet, Auftrag danach: einmal neu senden (${s.sends.length})`);

  // 5. Same job number: never twice for one placement
  s.run(60000, after);
  ok(s.sends.length === 2, `gleiche nr nicht doppelt (${s.sends.length})`);

  // 6. Chip sent while the job was already known: no second measurement for the same job
  s = makeScale(L, { uid: '04a1', url: 'https://x/R/3' });
  s.poll(11);
  s.run(30000, app(11));
  ok(s.sends.length === 1 && s.sends[0].nr === 11, `Chip bei bekanntem Auftrag: nur einmal (${s.sends.length})`);

  // 7. Chip sent before the scale knew the job, the app answered rest_weigh: the next poll adopts the number
  s = makeScale(L, { uid: '04a1', url: 'https://x/R/3' });
  const unknown = app(12);
  s.run(30000, unknown);
  ok(s.sends.length === 1, `Antwort rest_weigh vor der ersten Abfrage: nicht doppelt (${s.sends.length})`);
  unknown.job = 13;
  s.run(30000, unknown);
  ok(s.sends.length === 2 && s.sends[1].nr === 13, `danach neuer Auftrag 13: einmal senden (${s.sends.length})`);

  // 8. Taken off and placed again while the job is still open: a new measurement
  s = makeScale(L);
  const again = app(14);
  s.run(20000, again);
  s.empty();
  s.state = 2; s.lastPoll = s.now;
  s.run(20000, again);
  ok(s.sends.length === 2 && s.sends[1].nr === 14, `neu aufgelegt: neue Messung (${s.sends.length})`);

  // 9. Older app without "rest": never without chip
  s = makeScale(L);
  s.run(120000, oldApp());
  ok(s.sends.length === 0 && s.state === 6, `alte App ohne rest: nie ohne Chip senden (${s.sends.length})`);

  // 10. Job number from an old poll (job may be closed since): not used
  s = makeScale(L);
  s.restNr = 15; s.restTime = -10000;
  s.run(20000);
  ok(s.sends.length === 0, 'veraltete Auftragsnummer: nicht ohne Chip senden');

  // 11. A later job while the selection page or a request is open: wait, then send once
  s = makeScale(L, { uid: '04a1', url: 'https://x/R/3' });
  const page = app(0);
  s.run(5000, page);
  s.onPage = 'picker';
  page.job = 16; s.poll(16);
  s.run(10000);
  ok(s.sends.length === 1, 'Auswahlseite offen: nicht nachsenden');
  s.onPage = 'main';
  s.run(10000, page);
  ok(s.sends.length === 2 && s.sends[1].nr === 16, `zurück auf dem Hauptbild: einmal nachsenden (${s.sends.length})`);

  // 11b. Without chip: while the selection page is open no grams-only measurement, even with a fresh job number
  s = makeScale(L);
  s.run(4000, app(0));
  s.onPage = 'picker'; s.poll(17);
  s.run(2000);
  ok(s.sends.length === 0, 'ohne Chip bei offener Auswahlseite: nichts senden');

  // 11c. Job ends between poll and measurement: the app answers known: false. Without chip back to state 6
  // ("no chip, choose roll", not "chip unknown"), keep asking, send again only for a new job number
  s = makeScale(L);
  const ended = { job: 18, open: false, nr() { return this.job; }, restWeigh() { return this.open; }, known() { return this.open; } };
  s.run(20000, ended);
  ok(s.sends.length === 1 && s.state === 6, `Auftrag beendet: zurück in Zustand 6 (Zustand ${s.state}, gesendet ${s.sends.length})`);
  s.run(30000, ended);
  ok(s.sends.length === 1, `Auftrag beendet: gleiche nr nicht noch einmal (${s.sends.length})`);
  const polled = s.polls;
  s.run(10000, ended);
  ok(s.polls > polled, 'Auftrag beendet: fragt weiter nach');
  ended.job = 19; ended.open = true;
  s.run(10000, ended);
  ok(s.sends.length === 2 && s.sends[1].nr === 19 && s.state === 5, `danach neue nr 19: einmal senden (${s.sends.length}, Zustand ${s.state})`);
  // with a chip an unknown answer stays "chip unknown" (state 5)
  ok(L.state_after_answer(false, true, false) === 5 && L.state_after_answer(false, false, true) === 5 && L.state_after_answer(true, false, false) === 5,
    'unbekannte Antwort mit Chip oder gewählter Rolle bleibt Zustand 5');

  // 12. Roll chosen at the scale and foreign chip keep their old behaviour
  s = makeScale(L, { picked: true });
  s.run(1000);
  ok(s.sends.length === 1 && s.sends[0].kind === L.BODY_SPOOL, 'gewählte Rolle: sofort mit spool_id');
  s = makeScale(L, { uid: '04a1' });
  s.run(2400);
  ok(s.sends.length === 0, 'fremder Chip: noch nicht vor 2,5 s');
  s.run(600);
  ok(s.sends.length === 1 && s.sends[0].kind === L.BODY_UID, 'fremder Chip: nach 2,5 s mit uid');

  // 13. Fast poll only with a steady roll in state 5 or 6, every 2.5 s, never while busy
  for (const st of [0, 1, 2, 3, 4, 7]) ok(!L.fast_poll_due(st, true, false, 99999), `schnelle Abfrage nie in Zustand ${st}`);
  ok(L.fast_poll_due(5, true, false, 2500) && L.fast_poll_due(6, true, false, 2600), 'schnelle Abfrage in Zustand 5 und 6');
  ok(!L.fast_poll_due(6, true, false, 2400), 'schnelle Abfrage nicht öfter als alle 2,5 s');
  ok(!L.fast_poll_due(6, false, false, 99999) && !L.fast_poll_due(6, true, true, 99999), 'schnelle Abfrage nicht ohne ruhiges Gewicht und nicht bei laufender Arbeit');

  // 14. Body: every combination
  const kinds = [];
  for (const p of [false, true]) for (const u of [false, true]) for (const l of [false, true]) kinds.push(L.body_kind(p, u, l));
  ok(JSON.stringify(kinds) === JSON.stringify([L.BODY_GRAMS, L.BODY_UID_URL, L.BODY_UID, L.BODY_UID_URL, L.BODY_SPOOL, L.BODY_SPOOL, L.BODY_SPOOL_UID, L.BODY_SPOOL_UID_URL]),
    `Feldauswahl der Messung (${kinds})`);
  return fails;
}

let passed = 0, failed = 0;
const check = (b, t) => { if (b) passed++; else { failed++; console.log('FEHLER:', t); } };

// Scenarios against the real header
const real = scenarios(load(HEADER));
for (const f of real) check(false, f);
passed += real.length === 0 ? 1 : 0;

// Counter-check: broken copies must fail
const mutants = [
  ['ohne Auftrag ohne Chip senden', 'if (job) return STEP_SEND;\n    return STEP_NO_CHIP;', 'return STEP_SEND;'],
  ['nie ohne Chip senden', 'if (job) return STEP_SEND;\n    return STEP_NO_CHIP;', 'return STEP_NO_CHIP;'],
  ['gleiche nr doppelt', 'rest_nr != rest_sent_nr', 'true'],
  ['kein Nachsenden nach dem Chip', 'if ((state == 5 || state == 6) && job) return STEP_SEND;', ''],
  ['kein Nachsenden in Zustand 6', 'if ((state == 5 || state == 6) && job)', 'if (state == 5 && job)'],
  ['beendeter Auftrag zeigt Chip unbekannt', 'if (!known && !has_uid && !picked) return 6;', ''],
  ['alte Nummer gilt ewig', 'if (age_ms < 0 || age_ms > REST_FRESH_MS) return 0;', ''],
  ['rest_weigh vergessen', 'if (rest_weigh && rest_sent_nr == 0) return REST_ANSWERED;', ''],
  ['Abfrage auch leer', 'if (state != 5 && state != 6) return false;', 'if (state != 1 && state != 5 && state != 6) return false;'],
  ['leere Messung mit uid', 'if (!has_uid && !has_url) return BODY_GRAMS;', ''],
];
for (const [name, from, to] of mutants) {
  if (!HEADER.includes(from)) { check(false, `Gegenprobe „${name}“: Stelle im Header nicht gefunden`); continue; }
  const broken = scenarios(load(HEADER.replace(from, to)));
  check(broken.length > 0, `Gegenprobe „${name}“ müsste rot sein`);
}

// The YAML uses the functions and reads the fields the app writes (reader side)
for (const [what, needle] of [
  ['Sendeentscheidung', 'scale_logic::next_step('], ['Feldauswahl', 'scale_logic::body_kind('], ['schnelle Abfrage', 'scale_logic::fast_poll_due('],
  ['frische Nummer', 'scale_logic::rest_nr_fresh('], ['Nummer beim Senden', 'scale_logic::sent_nr_on_send('],
  ['Nummer nach Abfrage', 'scale_logic::sent_nr_after_poll('], ['Nummer nach Antwort', 'scale_logic::sent_nr_after_answer('],
  ['Feld rest', 'r["rest"]'], ['Zustand nach Antwort', 'scale_logic::state_after_answer('], ['alte App rest_wiegen', 'r["rest_wiegen"]'],
  ['keine Leerspulen-Auswahl im Auftrag', 'id(app_known) && !id(app_rest) && id(app_tare) < 0'], ['Feld nr', 'job["nr"]'], ['Feld rest_weigh', 'r["rest_weigh"]'],
  ['nur grams', 'case scale_logic::BODY_GRAMS:\n                n = snprintf(b, sizeof b, "{\\"grams\\":%.1f", id(grams)); break;'],
  ['Leeren vergisst die Nummern', 'id(rest_nr) = 0; id(rest_sent_nr) = 0; id(app_rest) = false;'],
]) check(YAML.includes(needle), `YAML: ${what} fehlt`);

// Writer side: the app's answer for a "weigh with scale" measurement carries the field the firmware reads
const target = path.join(DIR, '..', '..', 'layerholm', 'lib', 'scale', 'scale-rest-target.js');
const { answerToScale } = await import(`file://${target.replace(/\\/g, '/')}`);
const a = answerToScale({ grams: 812, tare: 212, net: 600, pct: 60, bookable: true }, { id: 3, color_hex: '#112233' }, 'PLA Rot');
check(a.rest_weigh === true && a.booked === false && a.known === true && typeof a.line2 === 'string' && a.line2.length > 0,
  `App-Antwort: rest_weigh/booked/known/line2 (${JSON.stringify(a)})`);

console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen`);
process.exit(failed ? 1 : 0);
