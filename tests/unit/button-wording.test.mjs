// Each way names only what it can do: the plain text (ntfy, mail, webhooks) never points at buttons under the message,
// Telegram's text does. Real jobs module and booking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRINTER, booked, running, settle } from './reported-job.helpers.mjs';

test('the message about a booked print points at buttons only in the Telegram version', async () => {
  for (const state of ['FINISH', 'FAILED']) {
    const world = await booked('moonraker', { ...running, id: 1 });
    world.db.exec("INSERT INTO spools (id, manufacturer, material, color, weight_g) VALUES (1, 'X', 'PLA', 'Rot', 1000)");
    world.db.prepare('INSERT INTO print_items (print_id, spool_id, grams) VALUES (?, 1, 300)').run(world.prints()[0].id);
    world.start()(await PRINTER.moonraker({ ...running, id: 1, state, percent: 60, printed: 700 }));
    await settle();
    const done = world.sent.find((m) => /Schon gebucht/.test(m.text));
    assert.ok(done, `${state}: ${world.sent.map((m) => m.title)}`);
    assert.doesNotMatch(done.text, /unten/i, state);
    assert.match(done.text, /bewerten \(in der App unter Drucke\)/);
    assert.match(done.html, /bewerten \(unten oder in der App unter Drucke\)/);
    assert.ok(done.buttons.length, 'the buttons are there');
  }
});
