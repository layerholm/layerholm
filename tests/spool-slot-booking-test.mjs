// Which spool pays for a print: a Bambu stand-in with an AMS through the real adapter, the real server,
// and every spool worked out by hand.
// Findings B1 to B4 of check run 14 (two equal spools, two filaments of one colour, a change of slot, a spool swapped in the slot), plus
// aborted prints, unknown remainder, "ran out", restart in the middle of a change, correction and deletion.
import { ok, waitUntil } from './helpers.mjs';
import { slotWorld, must, rows, load, add, clear, rest, start, go, pause, finish, items, history, holder, noted, silence, lose, restart, close, job, create,
  RED, BLACK } from './spool-slot-world.mjs';

const w = await slotWorld();
let no = 0;
/** One scenario: a failure is reported and the next one runs. @param {string} title @param {(name: string) => Promise<number[]>} run returns the spools */
async function scenario(title, run) {
  const name = `part-${no += 1}`;
  let used = [];
  try { used = await run(name); } catch (e) { ok(false, `${title}: ${e.message}`); }
  Object.assign(w.printer, { state: 'IDLE', tray: 255, nozzles: null, stage: 0 });
  await clear(w, rows(w, "SELECT id FROM spools WHERE status <> 'empty'").map((s) => s.id));
  return used;
}
/** Compare the remainders. @param {string} title @param {number[]} ids @param {Array<number|null>} want */
function left(title, ids, want) {
  const got = rest(w, ids);
  ok(JSON.stringify(got) === JSON.stringify(want), `${title}: Rest ${JSON.stringify(got)}, erwartet ${JSON.stringify(want)}`);
}
/** Emptied spool stock: nothing may be booked there for a spool that is not used up. */
const reels = () => rows(w, 'SELECT COUNT(*) AS n FROM empty_spool_log')[0].n;

const FOUR_ONE = { slots: [{ rest: 800 }, { rest: 900 }] };
const PAIR = { slots: [{ rest: 900 }, { rest: 300 }] };
/**
 * Fill the slots and run one print from start to end.
 * @param {string} name
 * @param {any} spec slots or units, file, tray at the start, steps [percent, change], end state
 * @returns {Promise<number[]>} the spools in the slots
 */
async function print(name, { slots = [], units = null, file = [{ g: 100 }], tray = 255, mapping = null, steps = [], state = 'FINISH' }) {
  const ids = await load(w, units || [slots]);
  await start(w, { name, file, tray, mapping });
  for (const [percent, change] of steps) await go(w, percent, change);
  await finish(w, state);
  return ids;
}
/** A scenario that only compares the remainders after the print. @param {string} title @param {any} spec @param {Array<number|null>} want */
const simple = (title, spec, want) => scenario(title, async (name) => {
  const ids = await print(name, spec);
  left(title, ids, want);
  return ids;
});
/** Delete the print of the current job and take its filament back. */
const remove = () => must(w, 'DELETE', `prints/${job(w).print_id}?restore=1`);
/** Is there a line with this title in the job history? @param {string} title */
const said = (title) => history(w).some((h) => h.startsWith(title));
/**
 * Another spool into slot 1 during the print, after a pause at the printer or just in the app (stage null).
 * @param {number} old
 * @param {'empty'|'stock'} action what happens to the old one
 * @param {number|null} [stage]
 * @param {object} [extra] fields of the new spool
 */
async function swap(old, action, stage = 16, extra = {}) {
  const unit = rows(w, 'SELECT ams_unit_id AS u FROM spools WHERE id = ?', old)[0].u;
  const fresh = await create(w, { rest: 1000, extra });
  if (stage !== null) await pause(w, stage);
  await must(w, 'POST', 'ams/load', { unit_id: unit, slot: 1, spool_id: fresh, old_action: action });
  if (stage !== null) await go(w, w.printer.percent);
  await noted(w, fresh);
  return fresh;
}

await scenario('B1 Drucker meldet Fach 1', async (name) => {
  const ids = await print(name, { ...PAIR, tray: 0 });
  left('B1: Drucker druckt aus Fach 1 mit 900 g', ids, [800, 300]);
  ok(!said('Rolle geraten'), 'B1: nichts geraten, wenn der Drucker das Fach meldet');
  return ids;
});
await simple('B1: Drucker druckt aus Fach 2 mit 900 g', { slots: [{ rest: 150 }, { rest: 900 }], tray: 1 }, [150, 800]);
await scenario('B1 Fach erst im Druck', async (name) => {
  const ids = await load(w, [PAIR.slots]);
  await start(w, { name, file: [{ g: 100 }] });
  ok(history(w).some((h) => h.startsWith('Rolle geraten') && h.includes('Drucker › Verlauf')), 'B1: ohne Meldung sagt der Auftrag, dass geraten wurde, mit Weg zum Ändern');
  await go(w, 20, { tray: 0 });
  await finish(w);
  left('B1: Meldung erst im Druck, gebucht wird Fach 1', ids, [800, 300]);
  ok(!said('Rolle geraten') && said('Rolle umgebucht'), `B1: Verlauf sagt, was geschah: ${history(w).join(' | ')}`);
  return ids;
});
await scenario('B1 nie gemeldet', async (name) => {
  const ids = await print(name, PAIR);
  left('B1: nie gemeldet, gebucht wie vorgeschlagen', ids, [900, 200]);
  ok(said('Rolle geraten'), 'B1: der Hinweis bleibt am Auftrag');
  const events = await must(w, 'GET', `prints/${job(w).print_id}/events`);
  ok(events.some((e) => e.kind === 'warn' && e.title === 'Rolle geraten'), 'B1: der Hinweis ist beim Druck zu sehen (Warnung)');
  return ids;
});
await simple('B1: Fach 1 der zweiten AMS', { units: [[{ rest: 300 }], [{ rest: 900 }]], tray: 4 }, [300, 800]);
await scenario('B1 Wahl von Hand', async (name) => {
  const ids = await load(w, [[{ rest: 900 }, { rest: 900 }]]);
  await start(w, { name, file: [{ g: 100 }] });
  const item = rows(w, 'SELECT id, spool_id FROM print_items WHERE print_id = ?', job(w).print_id)[0];
  const other = ids.find((id) => id !== item.spool_id);
  await must(w, 'PUT', `prints/${job(w).print_id}`, { items: [{ id: item.id, spool_id: other, grams: 100 }] });
  await go(w, 20, { tray: ids.indexOf(item.spool_id) });
  await finish(w);
  left('B1: selbst gewählte Rolle bleibt', ids, ids.map((id) => (id === other ? 800 : 900)));
  return ids;
});

/** Main filament of the file and a trace of black, as a calibration print has it */
const TRACE = [{ g: 17.5 }, { g: 0.5, color: BLACK }], GREY = '#8E8E8E';
await scenario('Anderes Fach beim Senden', async (name) => {
  const ids = await print(name, { slots: [{ rest: 900 }, { rest: 800, color: BLACK }, { rest: 700, color: GREY }], file: TRACE, tray: 2 });
  left('Der Drucker nahm alles aus Fach 3: nur diese Rolle zahlt', ids, [900, 800, 682]);
  const booked = rows(w, 'SELECT spool_id AS s, grams AS g FROM print_items WHERE print_id = ?', job(w).print_id);
  ok(booked.length === 1 && booked[0].s === ids[2] && booked[0].g === 18, `eine Rolle steht im Druck: ${JSON.stringify(booked)}`);
  ok(said('Rolle umgebucht'), 'der Verlauf sagt es');
  await remove();
  left('Löschen gibt alles zurück', ids, [900, 800, 700]);
  return ids;
});
await simple('Zwei Filamente, der Drucker nahm beide: nichts wird zusammengelegt',
  { slots: [{ rest: 900 }, { rest: 800, color: BLACK }], file: TRACE, tray: 0, steps: [[50, { tray: 1 }], [55, { tray: 0 }]] }, [882.5, 799.5]);
await scenario('Fach beim Senden gewählt', async (name) => {
  const ids = await load(w, [[{ rest: 900, color: BLACK }, { rest: 800 }]]);
  await start(w, { name, file: [{ g: 40, color: GREY }], tray: 0, mapping: [1] });
  const booked = rows(w, 'SELECT spool_id AS s FROM print_items WHERE print_id = ?', job(w).print_id);
  ok(booked.length === 1 && booked[0].s === ids[1], `gebucht wird sofort das gewählte Fach, nicht die noch geladene Rolle: ${JSON.stringify(booked)}`);
  await go(w, 6, { tray: 1 });
  await finish(w);
  left('Die Rolle vom Druck davor zahlt nichts, auch wenn der Drucker sie bis 6 % meldet', ids, [900, 760]);
  return ids;
});
await scenario('Gemeldete Wahl ist veraltet', async (name) => {
  const ids = await load(w, [FOUR_ONE.slots]);
  await start(w, { name, file: [{ g: 100 }], tray: 0, mapping: [1] });
  await go(w, 90);
  await finish(w);
  left('Gedruckt hat Fach 1, gemeldet war Fach 2: am Ende zahlt Fach 1', ids, [700, 900]);
  return ids;
});
await simple('Gewählt war Fach 2, Wechsel erst bei 50 %: beide zahlen', { ...FOUR_ONE, tray: 0, mapping: [1], steps: [[50, { tray: 1 }]] }, [750, 850]);
await simple('Hauptrolle stimmt, die Kleinstmenge kam nie dran', { slots: [{ rest: 900 }, { rest: 800, color: BLACK }], file: TRACE, tray: 0 }, [882, 800]);
await scenario('Position entfernen', async (name) => {
  const ids = await print(name, { slots: [{ rest: 900 }, { rest: 800, color: BLACK }], file: TRACE });
  const id = job(w).print_id, trace = rows(w, 'SELECT id FROM print_items WHERE print_id = ? AND spool_id = ?', id, ids[1])[0];
  await must(w, 'PUT', `prints/${id}`, { items: [{ id: trace.id, remove: true }] });
  left('Entfernt: das Filament ist zurück auf der Rolle', ids, [882.5, 800]);
  const now = rows(w, 'SELECT grams FROM prints WHERE id = ?', id)[0].grams;
  ok(now === 17.5, `der Druck zählt nur noch die andere Rolle (${now} g)`);
  return ids;
});

const black = { rest: 1000, color: BLACK }, small = { rest: 500, color: BLACK, extra: { weight_g: 500 } };
/** Two black filaments of the file with these grams. */
const twoBlack = (/** @type {number} */ a, /** @type {number} */ b) => [a, b].map((g) => ({ g, color: BLACK }));
await simple('B2: 200 g aus Fach 1, 50 g aus Fach 2', { slots: [black, black], file: twoBlack(200, 50), tray: 0, steps: [[40, { tray: 1 }], [60, { tray: 0 }]] },
  [800, 950]);
await simple('B2: 70 g und 30 g', { slots: [small, small], file: twoBlack(70, 30), tray: 0, steps: [[55, { tray: 1 }], [85, { tray: 0 }]] }, [430, 470]);

await scenario('B3 Wechsel mit Rest', async (name) => {
  const before = reels();
  const ids = await print(name, { ...FOUR_ONE, tray: 0, steps: [[50, { tray: 1 }]] });
  left('B3: Wechsel bei 50 %, nichts wird 0', ids, [750, 850]);
  ok(said('🔁 Rolle während des Drucks gewechselt') && !history(w).some((h) => h.includes('leer gelaufen')), 'B3: Verlauf nennt keinen Leerlauf');
  ok(reels() === before, 'B3: keine Leerspule gebucht');
  await remove();
  left('B3: Löschen gibt alles aufs Gramm zurück', ids, [800, 900]);
  return ids;
});
await simple('B3: 1→2→1, alle Abschnitte zählen', { ...FOUR_ONE, tray: 0, steps: [[25, { tray: 1 }], [75, { tray: 0 }]] }, [750, 850]);
await simple('Abbruch bei 80 % nach Wechsel bei 50 %', { ...FOUR_ONE, tray: 0, steps: [[50, { tray: 1 }], [80]], state: 'FAILED' }, [750, 870]);
await scenario('B3 Neustart mitten im Wechsel', async (name) => {
  const ids = await load(w, [FOUR_ONE.slots]);
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 50);
  await restart(w);
  await go(w, 50, { tray: 1 });
  await finish(w);
  left('Neustart der App beim Wechsel', ids, [750, 850]);
  return ids;
});

await scenario('Rest reicht nicht', async (name) => {
  const ids = await print(name, { slots: [{ rest: 40 }, { rest: 900 }], tray: 0, steps: [[55, { tray: 1 }]] });
  left('Erste Rolle leer (40 g), Rest aus Fach 2', ids, [0, 840]);
  ok(history(w).some((h) => h.startsWith('🔁 Ersatzrolle übernommen') && h.includes('leer gelaufen')), 'Verlauf nennt den Leerlauf');
  ok(rows(w, 'SELECT status FROM spools WHERE id = ?', ids[0])[0].status !== 'empty', 'Rolle wird nicht ohne Frage ausgebucht');
  await remove();
  left('Löschen nach Leerlauf gibt alles zurück', ids, [40, 900]);
  return ids;
});
await scenario('Drucker meldet leer', async (name) => {
  const ids = await load(w, [[{ rest: 500 }, { rest: 900 }]]);
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 40);
  await pause(w, 6);
  await go(w, 40, { tray: 1 });
  await finish(w);
  left('Drucker meldet „Filament ausgegangen“: erste Rolle 0', ids, [0, 840]);
  await remove();
  left('Löschen nach gemeldetem Leerlauf gibt alles zurück', ids, [500, 900]);
  return ids;
});
await scenario('Rest unbekannt', async (name) => {
  const ids = await print(name, { slots: [{ rest: null }, { rest: 900 }], tray: 0, steps: [[50, { tray: 1 }]] });
  left('Rest unbekannt: aufteilen, nichts nullen', ids, [null, 850]);
  ok(history(w).some((h) => h.includes('jetzt leer?')), 'Rest unbekannt: der Verlauf fragt, ob die Rolle leer ist');
  return ids;
});
await scenario('Korrektur nach Aufteilung', async (name) => {
  const ids = await print(name, { ...FOUR_ONE, tray: 0, steps: [[50, { tray: 1 }]] });
  const list = rows(w, 'SELECT id, spool_id FROM print_items WHERE print_id = ?', job(w).print_id);
  await must(w, 'PUT', `prints/${job(w).print_id}`, { items: list.map((i) => ({ id: i.id, spool_id: i.spool_id, grams: 30 })) });
  left('Korrektur auf 30 + 30 g', ids, [770, 870]);
  return ids;
});
await scenario('B4 Tausch im Fach', async (name) => {
  const ids = await load(w, [[{ rest: 60 }]]);
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 30);
  const fresh = await swap(ids[0], 'empty');
  await go(w, 55);
  await finish(w);
  left('B4: alte 60 g, neue 40 g', [ids[0], fresh], [0, 960]);
  ok(JSON.stringify(items(w)) === JSON.stringify([[ids[0], 60], [fresh, 40]]), `B4: Positionen ${JSON.stringify(items(w))}`);
  ok(rows(w, 'SELECT status FROM spools WHERE id = ?', ids[0])[0].status === 'empty', 'B4: die verbrauchte Rolle bleibt verbraucht');
  return [...ids, fresh];
});
await scenario('B4 Tausch bei genug Rest', async (name) => {
  const ids = await load(w, [[{ rest: 500 }]]);
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 30);
  const fresh = await swap(ids[0], 'stock');
  await go(w, 60);
  await finish(w);
  left('B4: Tausch bei 30 %, nach Fortschritt', [ids[0], fresh], [470, 930]);
  return [...ids, fresh];
});
/**
 * Start on slot 1, run to 30 %, do something, end; compare the old and the new spool.
 * @param {string} name
 * @param {number[]} ids spools in the slots
 * @param {() => Promise<number>} change returns the new spool
 */
async function from30(name, ids, change) {
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 30);
  const fresh = await change();
  await finish(w);
  return [...ids, fresh];
}
/** Lines about a change of spool in the job history. */
const changes = () => history(w).filter((h) => h.startsWith('🔁'));

await scenario('Zuordnung korrigiert', async (name) => {
  const ids = await from30(name, await load(w, [[{ rest: 500 }]]), async () => {
    const fresh = await swap(w.printer.spools[0], 'stock', null);
    await go(w, 60);
    return fresh;
  });
  left('Ohne Pause ist es eine Korrektur: der ganze Druck auf die neue Rolle', ids, [500, 900]);
  ok(JSON.stringify(items(w)) === JSON.stringify([[ids[1], 100]]), `Korrektur: Positionen ${JSON.stringify(items(w))}`);
  ok(said('Rolle korrigiert') && !changes().length, `Korrektur: Verlauf ${history(w).join(' | ')}`);
  return ids;
});
await scenario('Korrektur auf anderes Material', async (name) => {
  const ids = await from30(name, await load(w, [[{ rest: 500 }]]), () => swap(w.printer.spools[0], 'stock', null, { material: 'PETG' }));
  left('Korrektur auf PETG: auch dann der ganze Druck', ids, [500, 900]);
  return ids;
});
await scenario('Korrektur nach 1→2→1', async (name) => {
  const ids = await load(w, [[{ rest: 500 }, { rest: 900 }]]);
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 30, { tray: 1 });
  await go(w, 60, { tray: 0 });
  ids.push(await swap(ids[0], 'stock', null));
  await finish(w);
  left('Korrektur gilt für alle Abschnitte des Fachs: 30 + 40 g neu, 30 g Fach 2', ids, [500, 870, 930]);
  return ids;
});
await scenario('Pause, Rolle erst später eingetragen', async (name) => {
  const ids = await from30(name, await load(w, [[{ rest: 500 }]]), async () => {
    await pause(w, 16);
    await go(w, 30);
    await go(w, 50);
    const fresh = await swap(w.printer.spools[0], 'stock', null);
    await go(w, 60);
    return fresh;
  });
  left('Tausch ab dem Stand der Pause (30 %), nicht ab dem Eintragen', ids, [470, 930]);
  return ids;
});
await scenario('App war aus', async (name) => {
  const ids = await from30(name, await load(w, [[{ rest: 500 }]]), async () => {
    await restart(w);
    await go(w, 50);
    return swap(w.printer.spools[0], 'stock', null);
  });
  left('App war aus: weiter teilen (bei 50 %)', ids, [450, 950]);
  return ids;
});
await scenario('Verbindung weg', async (name) => {
  const ids = await from30(name, await load(w, [[{ rest: 500 }]]), async () => {
    await silence(w, 33000);
    await go(w, 50);
    return swap(w.printer.spools[0], 'stock', null);
  });
  left('Ohne Verbindung: weiter teilen (bei 50 %)', ids, [450, 950]);
  return ids;
});
await scenario('Externer Halter ohne Pause', async (name) => {
  const ids = [await holder(w, 900)];
  await start(w, { name, file: [{ g: 100 }], tray: 254 });
  await go(w, 30);
  ids.push(await swap(ids[0], 'stock', null));
  await finish(w);
  left('Externer Halter: immer Tausch', ids, [870, 930]);
  return ids;
});
await scenario('Ende nicht gesehen, läuft weiter, wechselt noch einmal', async (name) => {
  const ids = await load(w, [[{ rest: 800 }, { rest: 900 }]]);
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 30, { tray: 1 });
  await lose(w);
  left('Unbekannter Ausgang: voll gebucht und geteilt', ids, [770, 830]);
  await go(w, 60, { tray: 0 });
  await finish(w);
  left('Danach 1→2→1: 30 + 40 g Fach 1, 30 g Fach 2', ids, [730, 870]);
  ok(changes().length === 1, `nur eine Zeile zum Wechsel: ${changes().join(' | ')}`);
  return ids;
});

const sample = { rest: 50, extra: { weight_g: 50, is_sample: 1 } };
await simple('B6: ohne Meldung zahlt die Rolle, nicht die Probe', { slots: [sample, { rest: 900 }], file: [{ g: 30 }] }, [50, 870]);
await simple('B6: meldet der Drucker das Fach der Probe, zahlt die Probe', { slots: [sample, { rest: 900 }], file: [{ g: 30 }], tray: 0 }, [20, 900]);

await scenario('Externe Spule', async (name) => {
  const ids = await load(w, [[{ rest: 300 }]]);
  ids.push(await holder(w, 900));
  await start(w, { name, file: [{ g: 100 }], tray: 254 });
  await finish(w);
  left('Externe Spule: der Drucker meldet sie, sie zahlt', ids, [300, 800]);
  return ids;
});
await scenario('Wechsel auf die externe Spule', async (name) => {
  const ids = await load(w, [[{ rest: 800 }]]);
  ids.push(await holder(w, 900));
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  await go(w, 50, { tray: 254 });
  await finish(w);
  left('Wechsel AMS → externe Spule bei 50 %', ids, [750, 850]);
  return ids;
});

/** The sums of the print of the current job follow its positions (the price is 2 cent per gram). @param {string} title @param {number} grams */
function sums(title, grams) {
  const print = rows(w, 'SELECT * FROM prints WHERE id = ?', job(w).print_id)[0], material = Math.round(grams * 2) / 100;
  const total = ['cost_depreciation', 'cost_consumables', 'cost_power', 'cost_markup', 'cost_parts'].reduce((sum, key) => sum + (print[key] || 0), material);
  ok(print.grams === grams && print.cost_material === material && Math.abs(print.cost_total - total) < 0.011,
    `${title}: ${print.grams} g / ${print.cost_material} € (gesamt ${print.cost_total}), erwartet ${grams} g / ${material} €`);
}
/** The print is at 50 %; no slot is named here, so only the progress is awaited. */
async function halfway() {
  Object.assign(w.printer, { percent: 50 });
  if (!await waitUntil(() => Math.abs(job(w).percent - 50) < 1, 30000)) throw new Error('progress not noted');
}
/** Used up in the app while the print runs. @param {number} id */
const usedUp = (id) => must(w, 'PUT', `spools/${id}`, { status: 'empty', _empty_ask: 1 });

await scenario('M1 einzige Rolle leer, Abbruch', async (name) => {
  const ids = [await create(w, { rest: 800 })];
  await start(w, { name, file: [{ g: 100 }] });
  await halfway();
  await usedUp(ids[0]);
  await finish(w, 'FAILED');
  ok(JSON.stringify(items(w)) === JSON.stringify([[ids[0], 50]]), `M1: Position ${JSON.stringify(items(w))}`);
  sums('M1: keine Position übrig', 50);
  return ids;
});
await scenario('M1 eine von zwei Rollen leer, Abbruch', async (name) => {
  const ids = await load(w, [[{ rest: 800 }, { rest: 900, color: BLACK }]]);
  await start(w, { name, file: [{ g: 100 }, { g: 40, color: BLACK }] });
  await halfway();
  await usedUp(ids[0]);
  await finish(w, 'FAILED');
  sums('M1: eine von zwei Positionen', 70);
  return ids;
});

// the dual-nozzle report stays in the merged state of the app: last
await scenario('B2 zwei Düsen', async (name) => {
  const ids = await load(w, [[{ rest: 1000 }, { rest: 1000 }]]);
  await start(w, { name, file: [{ g: 200 }, { g: 50 }], nozzles: [0, 1] });
  await go(w, 50, { active: 1 });
  await go(w, 70, { active: 0 });
  await finish(w);
  left('B2: je Düse ein Filament, kein Ersatz', ids, [800, 950]);
  return ids;
});

await scenario('Filamentweiche', async (name) => {
  const ids = await load(w, [[{ rest: 1000 }, { rest: 1000 }]]);
  await start(w, { name, file: [{ g: 100 }], nozzles: [0, 0] });
  await go(w, 50, { active: 1 });
  await finish(w);
  left('Filamentweiche: eine Rolle an beiden Düsen zahlt alles', ids, [900, 1000]);
  return ids;
});

await close(w);
