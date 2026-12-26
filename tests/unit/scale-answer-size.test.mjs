// source guard (file): the buffer sizes exist only in the firmware file (no C++ toolchain here); the app side is run for real
// The scale reads at most its response buffer (scale/firmware/layerholm-scale.yaml): a longer answer arrives cut off and the display says
// "Antwort der App unlesbar". App and firmware are tested together here: longest names the app accepts, buffer size taken from the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createScaleAnswer } from '../../layerholm/lib/scale/scale-answer.js';
import { ANSWER_MAX_BYTE } from '../../layerholm/lib/scale/scale-text.js';
import { createScaleWait } from '../../layerholm/lib/scale/scale-wait.js';

const firmware = fs.readFileSync(new URL('../../scale/firmware/layerholm-scale.yaml', import.meta.url), 'utf8');
/** Buffer of the measurement request: the first of the file. */
const BUFFER = Number(/max_response_buffer_size: (\d+)/.exec(firmware)[1]);
const LONG = 'Ü'.repeat(200);
/** Answers without level 2 (the longest, level 2 cuts anyway). */
const answers = () => createScaleAnswer({ db: /** @type {any} */ ({ prepare: () => ({ run: () => {} }) }), getSettings: () => ({}), updateRecord: () => {},
  spoolLabel: () => `${LONG} ${LONG} · ${LONG}`, w2: { enabled: () => false }, tareOf: (s) => s.tare_g });
/** Size of an answer in bytes. */
const size = (a) => Buffer.byteLength(JSON.stringify(a));

test('known roll with the longest names fits and keeps "nicht gebucht" at the end', () => {
  const a = /** @type {any} */ (answers().knownSpoolReading({ id: 1, tare_g: 200, weight_g: 1000 }, 5000, () => 1));
  assert.ok(size(a) <= ANSWER_MAX_BYTE && ANSWER_MAX_BYTE < BUFFER, `${size(a)} bytes`);
  assert.match(a.line2, /, nicht gebucht$/);
  const b = /** @type {any} */ (answers().knownSpoolReading({ id: 1, tare_g: null, weight_g: 1000 }, 900, () => 1));
  assert.match(b.line2, /, Leerspule unbekannt$/);
});

test('unknown chip with a very long label fits', () => {
  const a = /** @type {any} */ (answers().unknownSpoolReading({ log: () => 1, tag: { label: LONG.repeat(10) }, uid: '04A1', grams: 900 }));
  assert.ok(size(a) <= ANSWER_MAX_BYTE && ANSWER_MAX_BYTE < BUFFER, `${size(a)} bytes`);
});

test('waiting job (poll of the scale) with the longest names fits its smaller buffer', () => {
  const poll = Number(/\/api\/scale\/pending[\s\S]*?max_response_buffer_size: (\d+)/.exec(firmware)[1]);
  const wait = createScaleWait({ getRow: () => ({ id: 999999, manufacturer: LONG, material: '💥'.repeat(200), color: LONG, color_hex: '#ffffff', status: 'opened' }) });
  wait.set({ spool_id: 999999, place: '💥'.repeat(200) });
  const bytes = size({ ...wait.display(), rest: { nr: 999999999 } });
  assert.ok(bytes <= poll, `${bytes} of ${poll} bytes`);
});
