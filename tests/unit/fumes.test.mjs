// Which print materials get the reminder to air the room (lib/printing/fumes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fumeHint, fumeMaterials } from '../../layerholm/lib/printing/fumes.js';

test('ABS, ASA, HIPS, PC and PA with their mixes get the reminder, PLA, PETG, PCTG and TPU do not', () => {
  /** Filaments of these types. @param {...string} names */
  const types = (...names) => names.map((type) => ({ type }));
  assert.deepEqual(fumeMaterials(types('ABS', 'abs-gf', 'ASA CF', 'HIPS', 'PC', 'PC-ABS', 'PA6', 'PA-CF', 'PAHT-CF')), ['ABS', 'ASA', 'HIPS', 'PC', 'PA']);
  assert.deepEqual(fumeMaterials([...types('PLA', 'PETG', 'PCTG', 'TPU', 'PET-CF', 'PVA', 'ASAP', ''), {}]), []);
  assert.equal(fumeHint(types('PLA', 'ABS')), 'Dämpfe (ABS): Raum lüften oder Filter einschalten');
  assert.equal(fumeHint(types('PLA')), null);
});
