// Round 11, G3: whether a backup is a media package is decided by the server (flag "media" of the list, MEDIA_RE), not by a name pattern
// in the browser. The old pattern '/^[a-z]+-medien-/' matched every name of this form, foreign ones too. Negative check: against the old state the tests are red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packageNote } from '../../layerholm/lib/core/package-names.js';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { MEDIA_PACKAGE } from '../legacy/german-data.mjs';

const setting = source('settings.js');
const events = source('settings-events.js');

/**
 * Environment with row HTML of the backups and the confirmation before restoring.
 * @param {(text: string) => boolean} question Stand-in for confirm()
 * @returns {vm.Context}
 */
function environment(question) {
  const ctx = vm.createContext({ esc: (/** @type {any} */ s) => String(s), fmtDate: (/** @type {string} */ d) => d, fmtNum: (/** @type {number} */ n) => String(n),
    pagesTimeHhmm: () => '03:00', confirm: question, SETTINGS_EV_NEW_LOGIN_MS: 1, api: () => Promise.resolve(null) });
  const basics = source('basics.js');
  const busy = basics.slice(basics.indexOf('async function withBusy'), basics.indexOf('/**\n * Click handler for a button that creates'));
  const date = setting.split('\n').find((z) => z.startsWith('const settingsBackupDateOf')); // arrow function with regex: cannot be cut by brackets
  /** The constants of basics.js that the size of a row needs. */
  const sizes = ['BYTES_PER_GB', 'BYTES_MB_COMMA_UNDER'].map((n) => basics.split('\n').find((z) => z.startsWith(`const ${n} `)));
  const fromSettings = [date, 'const SETTINGS_DE_DATE_TIME = {};', ...sizes, cut(basics, 'const fmtBytes'), cut(setting, 'function settingsBackupRowHtml')];
  const fromEvents = ['function settingsEvRestoreQuestion', 'async function settingsEvPhotoNote', 'async function settingsEvRestoreBackup']
    .map((start) => cut(events, start));
  const parts = [...fromSettings, cut(source('legacy/old-names.js'), 'function legacyIsBeforeName'), busy, ...fromEvents];
  vm.runInContext(parts.join('\n'), ctx);
  return ctx;
}

test('Server flag media: button carries data-backupmedia, even with a prefix the UI does not know', () => {
  const ctx = environment(() => false);
  for (const name of [MEDIA_PACKAGE.own, MEDIA_PACKAGE.other]) {
    const html = vm.runInContext(`settingsBackupRowHtml(${JSON.stringify({ name, size: 1, mtime: '2026-12-01T03:00:00Z', media: true })})`, ctx);
    assert.match(html, /data-backupmedia="1"/, name);
    assert.match(html, /Medienpaket/, name);
  }
});

test('Negative check: a name the server does not report as a media package stays a backup (no pattern in the browser)', async () => {
  /** @type {string[]} */
  const questions = [];
  const ctx = environment((t) => { questions.push(t); return false; });
  const html = vm.runInContext(`settingsBackupRowHtml(${JSON.stringify({ name: MEDIA_PACKAGE.foreign, size: 1, mtime: '2026-12-01T03:00:00Z' })})`, ctx);
  assert.doesNotMatch(html, /data-backupmedia/);
  await vm.runInContext(`settingsEvRestoreBackup({ dataset: { backuprestore: 'foreign-medien-2026-12-01.tar' } })`, ctx);
  assert.match(questions[0], /die Sicherung vom 2026-12-01/);
  assert.doesNotMatch(questions[0], /Es legt nur Fotos und Clips zurück/);
  await vm.runInContext(`settingsEvRestoreBackup({ dataset: { backuprestore: 'layerholm-medien-2026-12-01.tar', backupmedia: '1' } })`, ctx);
  assert.match(questions[1], /das Medienpaket vom 2026-12-01/);
});

test('Restoring a backup from the list says what was not in the package', async () => {
  /** @type {string[]} */
  const alerts = [];
  const ctx = environment(() => true);
  Object.assign(ctx, { alert: alerts.push.bind(alerts), toast: String, setTimeout: String, location: {},
    /** The lock itself has its own tests @param {any} _b @param {() => Promise<void>} run @returns {Promise<void>} */
    withBusy: (_b, run) => run(),
    api: () => Promise.resolve({ ok: true, tables: 3, receipts_missing: 2, package_note: packageNote('night') }) });
  vm.runInContext(cut(source('backup.js'), 'function backupRestoreNotes'), ctx);
  await vm.runInContext("settingsEvRestoreBackup({ dataset: { backuprestore: 'layerholm-2026-12-01.tar' } })", ctx);
  assert.equal(alerts.length, 1, 'one window, not several in a row');
  assert.match(alerts[0], /2 Kaufbeleg.*Nicht im Paket: Modell-Bibliothek.*Medienpaket/);
});

test('The restore question names where photos and clips are; the button takes no second tap meanwhile', async () => {
  /** @type {string[]} */
  const questions = [];
  const ctx = environment((t) => { questions.push(t); return false; });
  const sentence = 'Es gibt noch keine Sicherung mit Fotos und Clips.';
  const button = { dataset: { backuprestore: 'layerholm-2026-12-01.tar' }, disabled: false };
  const taps = [];
  Object.assign(ctx, { button,
    /** Answer of the app; notes whether the button is locked while it is asked. @returns {Promise<object>} */
    api: () => { taps.push(button.disabled); return Promise.resolve({ photo_note: sentence }); } });
  await vm.runInContext('settingsEvRestoreBackup(button)', ctx);
  assert.ok(questions[0].includes(sentence), questions[0]);
  assert.doesNotMatch(questions[0], /Medienpaket/);
  assert.deepEqual([taps, button.disabled], [[true], false]);
});

test('Small files show as KB in the list, not as 0 MB', () => {
  const ctx = environment(() => false);
  const html = vm.runInContext(`settingsBackupRowHtml(${JSON.stringify({ name: 'layerholm-2026-12-01.db', size: 40_000, mtime: '2026-12-01T03:00:00Z' })})`, ctx);
  assert.match(html, /39\u00a0KB/);
  assert.doesNotMatch(html, /0 MB/);
});

test('Date comes from the name, without knowing a prefix; time suffix is dropped', () => {
  const ctx = environment(() => false);
  for (const [name, expected] of [['layerholm-2026-12-01.tar', '2026-12-01'], ['other-2026-12-01-0304.tar', '2026-12-01'], ['someother-2025-01-31.db', '2025-01-31'],
    [MEDIA_PACKAGE.second, '2026-11-30']]) assert.equal(vm.runInContext(`settingsBackupDateOf(${JSON.stringify(name)})`, ctx), expected, name);
});
