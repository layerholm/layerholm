// Where photos and clips are (lib/backup/photo-source.js): the sentence for restoring and the state of the media package in the overview; every
// update way in the window "Update verfügbar" says to back up first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { photoState, photoSentence, mediaState, PHOTOS_UNKNOWN } from '../../layerholm/lib/backup/photo-source.js';
import { packageNote } from '../../layerholm/lib/core/package-names.js';
import { source, cut } from './browser-source.mjs';

const TODAY = '2026-12-20';
/** A media package as the server describes it. @param {object} [more] @returns {any} */
const media = (more = {}) => ({ file: 'layerholm-media-2026-12-18.tar', date: '2026-12-18', size: 1, photos: 3, clips: 2, ...more });
const off = { plan: { enabled: false }, status: {}, broken: false };
const full = { plan: { enabled: true }, status: { ok: true, ok_at: '2026-12-19T02:00:00Z', at: '2026-12-19T02:00:00Z' }, broken: false };

test('Running complete backup: named with its date, the media package counts as replaced', () => {
  const s = photoState({ ...full, media: media() });
  assert.match(photoSentence(s), /in der Komplettsicherung vom 19\.12\.2026/);
  assert.equal(mediaState(s, TODAY), 'replaced');
});

test('Media package: date and content; none and empty say so', () => {
  assert.match(photoSentence(photoState({ ...off, media: media() })), /im Medienpaket vom 18\.12\.2026 \(Fotos: 3, Clips: 2\)/);
  assert.equal(photoSentence(photoState({ ...off, media: null })), 'Es gibt noch keine Sicherung mit Fotos und Clips.');
  const empty = photoState({ ...off, media: media({ photos: 0, clips: 0 }) });
  assert.match(photoSentence(empty), /keine Sicherung mit Fotos und Clips.*enthält keine/);
  assert.equal(mediaState(empty, TODAY), 'empty');
});

test('An old media package is not shown as current', () => {
  assert.equal(mediaState(photoState({ ...off, media: media() }), TODAY), 'current');
  assert.equal(mediaState(photoState({ ...off, media: media({ date: '2026-12-01' }) }), TODAY), 'old');
});

test('Complete backup that keeps failing does not count', () => {
  const s = photoState({ ...full, broken: true, media: null });
  assert.equal(photoSentence(s), 'Es gibt noch keine Sicherung mit Fotos und Clips.');
});

test('Restoring a database names what was not in it; without the old installation no media package is promised', () => {
  assert.ok(packageNote('database').includes(PHOTOS_UNKNOWN));
  assert.ok(packageNote('night', 'Es gibt noch keine Sicherung mit Fotos und Clips.').includes('Es gibt noch keine Sicherung mit Fotos und Clips.'));
  assert.match(packageNote('night'), /Papierkorb und Änderungsprotokoll übernimmt Layerholm aus dem Paket nicht\.$/);
});

test('Every update way says to back up first', () => {
  const window_ = source('update-prompt.js');
  const ctx = vm.createContext({ esc: (/** @type {any} */ s) => String(s ?? '') });
  vm.runInContext(`${window_}\nthis.ways = UPD_STEPS;`, ctx);
  const data = { tag: 'v2026.12.24', url: '', install: { command: 'x', checksum: true, host: 'lxc', setup_url: '' } };
  const ways = /** @type {any} */ (ctx).ways;
  assert.deepEqual(Object.keys(ways).sort(), ['docker', 'ha', 'linux', 'linux-manual', 'windows', 'windows-folder']);
  for (const [kind, html] of Object.entries(ways)) assert.match(html(data), /Sichere zuerst|zuerst eine Sicherung/, kind);
});

test('The overview marks an empty, old or replaced media package as not fine', () => {
  const ctx = vm.createContext({ esc: (/** @type {any} */ s) => String(s), backupDate: (/** @type {string} */ d) => d, fmtBytes: () => '2 KB' });
  vm.runInContext(cut(source('backup.js'), 'function backupMediaState'), ctx);
  /** Traffic light of the overview row for a package state. @param {string} state @returns {string} */
  const row = (state) => vm.runInContext(`backupMediaState({ media: ${JSON.stringify({ ...media(), state })} })`, ctx)[0];
  assert.deepEqual(['current', 'empty', 'old', 'replaced'].map(row), ['ok', 'warn', 'warn', 'off']);
});
