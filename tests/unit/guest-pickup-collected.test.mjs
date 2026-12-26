// Guest page: after "Abgeholt" the old pickup notice and date are gone, the photo of the print stays (inspection run 17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('../../layerholm/gateway/public/guest-pickup.js', import.meta.url), 'utf8');
const page = vm.runInNewContext(`${SOURCE}\n;({ guestHasPickup, guestPickupTexts })`,
  { guestEl: (tag, text = '') => ({ tag, text }), guestDayText: String });
const NOTE = { state: 'ready_for_pickup', pickup_note: 'Bitte klingeln', ready_day: '2026-12-20' };

test('ready for pickup shows the notice, collected shows none', () => {
  assert.ok(page.guestPickupTexts(NOTE).some((e) => e.text.includes('Bitte klingeln')));
  assert.equal(page.guestPickupTexts({ ...NOTE, state: 'collected' }).length, 0);
  assert.equal(page.guestHasPickup({ ...NOTE, state: 'collected' }), false, 'no card without a photo');
  assert.equal(page.guestHasPickup({ ...NOTE, state: 'collected', photo: true }), true, 'the photo stays');
});
