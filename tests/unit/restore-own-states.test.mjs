// A restore keeps the states of this installation: results of the last backups and checks, warnings about them (run 19, N2). A backup holds those of
// its own day, so an old NAS failure came back after a restore, and the note said there was no backup with photos although a complete one lay on the NAS.
// Counter-test: without OWN_SETTINGS in lib/db/trash.js the first test finds the old failure again; with photoNote() in place of photoNoteChecked()
// (lib/backup/backups.js) the note says there is no backup with photos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, client, waitUntil } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { photoViews } from '../../layerholm/lib/backup/photo-source.js';

test('restore: the NAS copy keeps its latest result, the note names the complete backup that is on the NAS', async () => {
  const share = tempDir('lh-own-nas-'), blocked = path.join(tempDir('lh-own-file-'), 'not-a-folder');
  fs.writeFileSync(blocked, 'x');
  const s = await startServer(), call = client(s.H, { strictMode: true });
  /** The overview of the backup page. */
  const overview = () => call('GET', 'backup-plan');
  try {
    await call('POST', 'auth/setup', { name: 'chef', password: 'x'.repeat(9) });
    await call('PUT', 'offsite', { enabled: true, target: path.join(blocked, 'sub') });
    await assert.rejects(call('POST', 'offsite/run', {}));
    await call('POST', 'backups', {});
    const [night] = await call('GET', 'backups');
    assert.equal((await overview()).nas.status.ok, false, 'the backup to be restored holds the failure');
    await call('PUT', 'offsite', { enabled: true, target: share });
    await call('POST', 'offsite/run', {});
    await call('POST', 'backup-plan/full', {});
    await waitUntil(async () => (await overview()).complete.status.ok === true, 30000);
    const restored = await call('POST', `backups/${night.name}/restore`, {});
    await call('POST', 'auth/login', { name: 'chef', password: 'x'.repeat(9) }); // a restore signs everybody out
    const after = await overview();
    assert.equal(after.nas.status.ok, true, 'the old failure does not come back');
    assert.equal(after.complete.status.ok, true);
    assert.match(restored.package_note, /in der Komplettsicherung vom \d\d\.\d\d\.\d{4}/);
  } finally { await s.stop(); }
});

test('the note looks at the NAS: a backup that is gone does not count, an unreachable NAS leaves the stored state', async () => {
  const stored = { plan: () => ({ enabled: true }), status: () => ({ ok: true, ok_at: '2026-12-19T02:00:00Z' }), broken: () => false,
    media: () => null, today: () => '2026-12-20' };
  /** The note with this listing of the NAS. @param {() => Promise<string[]|null>} completeDays */
  const note = (completeDays) => photoViews({ ...stored, completeDays }).photoNoteChecked();
  assert.match(await note(async () => ['2026-12-01', '2026-12-18']), /vom 18\.12\.2026/);
  assert.equal(await note(async () => []), 'Es gibt noch keine Sicherung mit Fotos und Clips.');
  assert.match(await note(async () => null), /vom 19\.12\.2026/);
  assert.match(await note(async () => { throw new Error('unreachable'); }), /vom 19\.12\.2026/);
});
