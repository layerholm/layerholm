// „Nur für mich“: the board names its columns without words of selling; the stored keys stay, with selling all is as before.

import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, stagesShown } from '../../layerholm/lib/billing/sales.js';
import { loadScripts } from './browser-source.mjs';

test('server: same keys, neutral names only for „Nur für mich“', () => {
  const personal = stagesShown({ usage_type: 'personal' });
  assert.deepEqual(personal.map(([k]) => k), STAGES.map(([k]) => k));
  assert.deepEqual(personal.map(([, l]) => l), ['Idee', 'Geplant', 'In Druck', 'Fertig', 'Erledigt']);
  for (const usage_type of ['friends', 'selling']) assert.equal(stagesShown({ usage_type }), STAGES);
});

test('page: the selection and the sentence below the bar use the same names', () => {
  for (const [kind, first, last] of [['personal', 'Idee', 'Erledigt'], ['selling', 'Anfrage', 'Abgeholt / verschickt']]) {
    const page = loadScripts(['sales.js'], { ROUTES: {}, featUsageKind: () => kind, feat: () => true });
    assert.ok(page.salesStageSelectHtml({}).includes(`<option value="request" selected>${first}</option>`));
    assert.ok(page.salesBoardLegendHtml().includes(`<b>${last}</b>`));
  }
});
