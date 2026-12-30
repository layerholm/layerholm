// A number of the settings that is damaged in the database (text, a comma, a negative number): a print is still booked, the
// default counts, and the preview, the cost rates, the settings and the status page say which value it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { client, startServer } from '../helpers.mjs';

const BROKEN = { power_price: 'broken', consumables_default_per_h: '"0,10"', failure_markup_pct: '{}', default_margin_pct: '-5' };

test('unreadable stored numbers: booking works with the defaults and the app says so', async () => {
  const s = await startServer();
  try {
    const call = client(s.H);
    await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
    await call('POST', 'printers', { name: 'P', power_w: 1000, active: true });
    const print = { name: 'Teil', duration_s: 3600, items: [] };
    const sound = (await call('POST', 'prints/preview', print)).body;
    assert.equal(sound.settings_note, undefined);
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    for (const [key, value] of Object.entries(BROKEN)) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
    db.close();
    await call('PUT', 'settings', { auto_book: 1 }); // the app reads the settings again after its next own write
    const preview = (await call('POST', 'prints/preview', print)).body;
    assert.deepEqual([preview.power, preview.consumables, preview.markup, preview.total], [sound.power, sound.consumables, sound.markup, sound.total]);
    const names = ['Strompreis', 'Verschleiß je Druckstunde', 'Aufschlag für Fehldrucke (%)', 'Aufschlag (%)'];
    for (const name of names) assert.ok(preview.settings_note.includes(`„${name}“`), name);
    const booked = await call('POST', 'prints', print);
    assert.equal(booked.status, 201, JSON.stringify(booked.body));
    assert.equal((await call('GET', 'settings')).body.power_price, 0.35);
    const line = (await call('GET', 'status')).body.items.find((/** @type {any} */ i) => i.name === 'Gespeicherte Werte');
    assert.deepEqual([line.state, line.text], ['warn', preview.settings_note]);
    assert.ok((await call('GET', 'costrates')).body.power_note.includes('„Strompreis“'));
  } finally { await s.stop(); }
});
