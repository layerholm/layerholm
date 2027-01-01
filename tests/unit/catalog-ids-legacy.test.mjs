// german-all: allow legacy names (old German purposes and ids of the question catalog: wire 9 and 10, stored gateway data, guest pages from before the update)
// The purposes of a wish ('deko', 'draussen', ...) and the ids of the question catalog ('ort', 'drinnen', ...) are English now. The old words live only as data
// (shared/legacy/wire9.tsv for the wire, gateway/legacy/aliases-p2.tsv for requests of guest pages from before the update).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { valuesFromWire9, valuesFromWire10, valuesToWire9, valuesToWire10 } from '../../layerholm/shared/sync-names.js';
import { guestBody } from '../../layerholm/gateway/lib/guest-names.js';
import { CATALOG_DEFAULT, catalogCheck } from '../../layerholm/gateway/lib/material-choice.js';
import { PURPOSES, purposeField } from '../../layerholm/gateway/lib/wish-input.js';
import { tempDir } from '../../tools/temp-run.mjs';

test('request of a guest page from before the update: old purpose and old ids are read, the new words pass unchanged', () => {
  assert.deepEqual(guestBody({ zweck: 'deko', antworten: { ort: 'drinnen' } }), { purpose: 'decor', answers: { place: 'indoor' } });
  assert.deepEqual(guestBody({ purpose: 'decor', answers: { place: 'indoor' } }), { purpose: 'decor', answers: { place: 'indoor' } }, 'new page');
});
