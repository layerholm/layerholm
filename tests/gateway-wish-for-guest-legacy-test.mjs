// german-all: allow legacy names (the real old gateway de46a934 speaks protocol 9: German paths, command words and key file field)
// Counter-check for gateway-wish-for-guest-test.mjs: the real old gateway de46a934 does not know the command wish_for_guest and the path for the image
// and creates nothing. Usage: node tests/gateway-wish-for-guest-legacy-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { run, sync, start } from './gateway-helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { png } from './gateway-images.mjs';

process.env.GATEWAY_IMAGE_SCAN = '0';
const PNG = png(4, 3);
/** New ID of a form. */
const rid = () => crypto.randomBytes(8).toString('hex');
/** Signed request to the old gateway (protocol 9). */
const oldSync = (I, key, route, opt = {}) => sync(I, key, route, { ...opt, dialect: 9 });

const oldDir = extractCommit('de46a934', ['layerholm', 'gateway', 'server.js']);
if (!oldDir) ok(false, 'alte Pforte de46a934 nicht zu holen');
else {
  const od = tempDir('lh-gateway-wf-alt-');
  run(od, {}, '--create-key');
  const oldKey = Buffer.from(JSON.parse(fs.readFileSync(path.join(od, 'sync-key.json'), 'utf8')).key, 'hex');
  const old = await start(od, {}, path.join(oldDir, 'layerholm', 'gateway'));
  try {
    const payload = JSON.stringify({ befehl_id: `b1-${rid()}`, art: 'wish_for_guest', ext_id: 2, request_id: rid(), created_by: 'chef' });
    const r = await oldSync(old.I, oldKey, '/sync/befehl', { httpMethod: 'POST', payload });
    ok(r.status === 400 && /Unbekannter Befehl/.test(r.text), `Alte Pforte: Unbekannter Befehl (${r.status})`);
    const i = await oldSync(old.I, oldKey, '/sync/wunsch-bild?ext_id=2', { httpMethod: 'PUT', payload: PNG });
    ok(i.status === 404, `Alte Pforte: der Pfad für das Bild ist 404 (${i.status})`);
    const d = new DatabaseSync(`${od}/gateway.db`, { readOnly: true });
    ok(d.prepare('SELECT COUNT(*) AS n FROM wishes').get().n === 0, 'Alte Pforte: nichts angelegt');
    d.close();
  } finally {
    await old.stop();
  }
}
