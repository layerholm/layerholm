// german-all: allow legacy names (a draft stored by a tab from before the English names: old session storage key and old field names)
// A browser tab that stayed open over the update keeps its draft under the old key gp_entwurf with German field names; the new page must take it over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { draftTools } from './l11-integration.helpers.mjs';

test('Entwurf eines Tabs aus der Zeit vor dem Update (Schlüssel gp_entwurf, deutsche Namen) wird übernommen', () => {
  const { f, storage } = draftTools(true);
  const a = f.empty();
  storage.gp_entwurf = JSON.stringify({ ...a, 'titel': 'Vase', 'farben': [{ name: 'Rot', hex: null }], 'anzahl': 3, 'schritt': 2, 'anfrage_id': a.request_id, 'direkt': false,
    'datei': { id: 'x', name: 'a.stl', 'groesse': 5, 'grund': null }, 'vorschlag': { 'rueckfrage': false, 'vorschlag': 'PLA', 'alternativen': [], 'begruendung': 'weil' } });
  const old = f.read();
  assert.equal(old.title, 'Vase');
  assert.equal(old.quantity, 3);
  assert.equal(old.step, 2);
  assert.equal(old.request_id, a.request_id);
  assert.equal(old.file.size, 5);
  assert.equal(old.suggestion.suggestion, 'PLA');
  assert.equal(old['titel'], undefined, 'Gegenprobe: kein deutscher Name bleibt im Entwurf');
});
