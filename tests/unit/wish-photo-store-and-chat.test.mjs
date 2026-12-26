// A guest's photo is stored and handed out for that wish only; a crafted name reaches no other file. And "find my chat" takes the
// chat of the last message to the bot.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';
import { DatabaseSync } from 'node:sqlite';
import { photoSave, photoSend } from '../../layerholm/lib/guests/wish-photo.js';
import { telegramFindChat } from '../../layerholm/lib/mail/notify.js';
import { HttpError } from './http-fakes.mjs';

/** Response that keeps what was sent. */
const response = () => { const r = { status: 0, head: null, body: null };
  /** Keep status and headers. */
  return Object.assign(r, { writeHead: (s, h) => { r.status = s; r.head = h; }, end: (b) => { r.body = b; } }); };

test('the photo lands on its wish only and is sent with its type; other wishes and crafted names get nothing', () => {
  const dir = tempDir('photo-');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE wishes (id INTEGER PRIMARY KEY, photo TEXT); INSERT INTO wishes (id) VALUES (1), (2)');
    fs.writeFileSync(path.join(dir, 'layerholm.db'), 'secret');
    photoSave(db, dir, 1, { buf: Buffer.from('PNGDATA'), ext: 'png' });
    const [one, two] = db.prepare('SELECT * FROM wishes ORDER BY id').all();
    assert.equal(one.photo, '1.png');
    assert.equal(two.photo, null);
    const sent = response();
    photoSend(sent, dir, one, HttpError);
    assert.equal(String(sent.body), 'PNGDATA');
    assert.equal(sent.head['Content-Type'], 'image/png');
    for (const photo of [null, '../layerholm.db', '2.png']) {
      assert.throws(() => photoSend(response(), dir, { photo }, HttpError), (e) => e.status === 404, String(photo));
    }
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('find my chat: the last message decides; no message, a refusal and no token say why', async () => {
  let answer = { ok: true, result: [{ message: { chat: { id: 1, first_name: 'Alt' } } }, { edited_message: { chat: { id: 2, first_name: 'Neu', last_name: 'Chat' } } }] };
  const urls = [];
  mock.method(globalThis, 'fetch', async (url) => { urls.push(String(url)); return new Response(JSON.stringify(answer)); });
  try {
    assert.deepEqual(await telegramFindChat('123:abc'), { chat: '2', name: 'Neu Chat' });
    assert.ok(urls[0].startsWith('https://api.telegram.org/bot123%3Aabc/getUpdates'));
    answer = { ok: true, result: [] };
    await assert.rejects(telegramFindChat('123:abc'), /Noch keine Nachricht/);
    answer = { ok: false, description: 'Unauthorized' };
    await assert.rejects(telegramFindChat('123:abc'), /Unauthorized/);
    await assert.rejects(telegramFindChat(''), /Token fehlt/);
    assert.equal(urls.length, 3);
  } finally { mock.restoreAll(); }
});
