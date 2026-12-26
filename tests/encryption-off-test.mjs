// K1c: command `--encryption-off` of server.js (switch the backup encryption off on purpose, from the command line).
// - works only in the state "broken" (encryption on, key unusable); does what the "switch encryption off on purpose" button does (same setting, same log line)
// - with a good key it refuses and names the way through the settings; with the encryption off or never set up it changes nothing
// - the abort message of the start (key broken and the move to the English names needs a snapshot) names the command word for word, for the kind of installation
// - restoring and "reset everything" stay blocked while the key is broken; the message names both ways out
// Counter-check: without the command (code of 0d88cf96) the checks turn red.
// Run: node tests/encryption-off-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir, APP, TESTS } from './helpers.mjs';
import { isEncrypted } from '../layerholm/lib/auth/encryption.js';
import { encryptionOffCall, startAbortKeyText } from '../layerholm/lib/auth/encryption-off.js';
import { DB_NAME } from '../layerholm/lib/db/database-name.js';
import { OLD_ENC, ENC_OFF_LOG_LIKE } from './legacy/german-data.mjs';

const PASSWORD = 'Password for the backup 1';
const ACCOUNT = 'Account-password-for-test-9';
const SETTING = 'backup_encryption';
const FIXTURE = path.join(TESTS, 'fixtures', 'old-state', 'names-old.db');
const FLAG = '--encryption-off';

// ---------- the call, per kind of installation ----------
const where = { nodePath: '/usr/bin/node', appDir: '/opt/layerholm', dataDir: '/var/lib/layerholm' };
const linux = encryptionOffCall({ platform: 'Linux', ...where }).join('\n');
ok(/systemctl stop layerholm/.test(linux) && /\. \/etc\/default\/layerholm/.test(linux) && /runuser -u layerholm -- node \/opt\/layerholm\/server\.js --encryption-off/.test(linux)
  && /systemctl start layerholm/.test(linux), 'call on Linux: stop the service, read /etc/default/layerholm, runuser as the user layerholm, start it again');
const winWhere = { nodePath: 'C:\\Program Files\\Layerholm\\runtime\\node.exe', appDir: 'C:\\Program Files\\Layerholm\\app', dataDir: 'C:\\ProgramData\\Layerholm' };
const windows = encryptionOffCall({ platform: 'Windows', ...winWhere }).join('\n');
const winCommand = /runtime\\node\.exe' --disable-warning=ExperimentalWarning 'C:\\Program Files\\Layerholm\\app\\server\.js' --encryption-off/;
ok(/Stop-Service Layerholm/.test(windows) && /\$env:DATA_DIR = 'C:\\ProgramData\\Layerholm'/.test(windows)
  && winCommand.test(windows) && /Start-Service Layerholm/.test(windows),
  'call on Windows: stop the service, DATA_DIR of the service, runtime\\node.exe with app\\server.js, start the service');
const docker = encryptionOffCall({ platform: 'Docker', ...where }).join('\n');
ok(/docker compose run --rm -e GATEWAY_ENABLED=0 layerholm node server\.js --encryption-off/.test(docker), 'call on Docker');
const addon = encryptionOffCall({ platform: 'Home Assistant', ...where }).join('\n');
ok(addon.includes("docker exec -it $(docker ps -qf 'name=_layerholm$') node server.js --encryption-off"), 'call in the Home Assistant add-on, it finds the container itself');
ok(startAbortKeyText({ platform: 'Linux', ...where }).includes(linux.split('\n')[3]), 'the abort text of the start holds the call word for word');

/**
 * Run `node server.js --encryption-off` on a data folder (the service stays stopped).
 * @param {string} data data folder
 * @param {string[]} [extra] more arguments
 * @returns {{ code: number|null, out: string }}
 */
function run(data, extra = []) {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js', FLAG, ...extra], { cwd: APP, encoding: 'utf8', timeout: 300000,
    env: { ...process.env, DATA_DIR: data, NO_BOT: '1', LAYERHOLM_NO_NETWORK_PROFILE: '1', LAYERHOLM_SETUP_CODE: '0' } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
/** Read one setting of a stopped data folder. @param {string} data @param {string} key @returns {any} parsed value, undefined without the row */
function settingRead(data, key = SETTING) {
  const d = new DatabaseSync(path.join(data, DB_NAME));
  try { const row = /** @type {any} */ (d.prepare('SELECT value FROM settings WHERE key = ?').get(key)); return row ? JSON.parse(row.value) : undefined; } finally { d.close(); }
}
/** Write one setting. @param {string} data @param {string} key @param {unknown} value @returns {void} */
function settingWrite(data, key, value) {
  const d = new DatabaseSync(path.join(data, DB_NAME));
  d.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  d.close();
}
/** Log lines of the area "Sicherung" about the switch-off. @param {string} data @returns {{ level: string, area: string, text: string }[]} */
function logRows(data) {
  const d = new DatabaseSync(path.join(data, DB_NAME), { readOnly: true });
  const query = `SELECT level, area, text FROM app_log WHERE text LIKE '${ENC_OFF_LOG_LIKE}'`;
  try { return /** @type {any} */ (d.prepare(query).all()).map((/** @type {any} */ r) => ({ ...r })); } finally { d.close(); }
}
/** Files of a folder with size and time, to see that nothing changed. @param {string} dir @returns {string} */
function snapshot(dir) {
  if (!fs.existsSync(dir)) return '';
  return fs.readdirSync(dir).sort().map((f) => { const st = fs.statSync(path.join(dir, f)); return `${f}:${st.size}:${st.mtimeMs}`; }).join('|');
}

// ---------- set up a data folder with a good key, one package ----------
const data = tempDir('lh-k1c-off-');
const first = await startServer({ data, 'keepData': true });
const call1 = client(first.H);
await call1('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
await call1('POST', 'backup-plan/encryption-setup', { 'password': PASSWORD, 'confirmed': true });
const made = await call1('POST', 'backups', {});
const packageName = (made.body[0] || {}).name;
await first.stop();
const backups = path.join(data, 'backups');
const goodStored = settingRead(data);
ok(goodStored && goodStored.enabled === true && packageName && isEncrypted(path.join(backups, packageName)), 'setup: encryption on, encrypted package');
const material = [goodStored.key.pub, goodStored.key.kid, goodStored.key.wrapped.ct, goodStored.key.wrapped.salt, goodStored.key.wrapped.tag];

// ---------- good key: refuses ----------
{
  const before = snapshot(backups), stored = JSON.stringify(settingRead(data));
  const r = run(data);
  ok(r.code === 1 && /in Ordnung/.test(r.out) && /Einstellungen › Datensicherung & Export › Sicherungspakete verschlüsseln › Ausschalten/.test(r.out) && /Passwort/.test(r.out),
    `good key: refuses (exit ${r.code}) and names the way through the settings with the password`);
  ok(JSON.stringify(settingRead(data)) === stored && snapshot(backups) === before && logRows(data).length === 0, 'good key: setting, backup folder and log are unchanged');
  ok(!material.some((m) => r.out.includes(m)), 'good key: the output holds no key material');
}

// ---------- broken key: switches off; all variants ----------
const key = goodStored.key;
const variants = /** @type {Record<string, any>} */ ({
  'key cut off': { enabled: true, key: { ...key, pub: key.pub.slice(0, 20) }, [OLD_ENC.on]: true, [OLD_ENC.key]: { ...key, pub: key.pub.slice(0, 20) } },
  'key missing': { enabled: true, [OLD_ENC.on]: true },
  'damaged text': 'this is not json {',
});
for (const [name, bad] of Object.entries(variants)) {
  const d = new DatabaseSync(path.join(data, DB_NAME));
  const upsert = d.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  upsert.run(SETTING, typeof bad === 'string' ? bad : JSON.stringify(bad));
  d.close();
  const before = snapshot(backups);
  const r = run(data);
  const after = settingRead(data);
  const off = after && after.enabled === false && after[OLD_ENC.on] === false && !after.key && !after[OLD_ENC.key];
  ok(r.code === 0 && /ist ausgeschaltet/.test(r.out) && off, `broken (${name}): switched off, setting is { enabled: false } with the echo (exit ${r.code})`);
  const rows = logRows(data);
  ok(rows.length === 1 && rows[0].level === 'warn' && rows[0].area === 'Sicherung', `broken (${name}): one log line (warn, Sicherung)`);
  ok(snapshot(backups) === before, `broken (${name}): no backup file touched or created`);
  ok(!material.some((m) => r.out.includes(m) || JSON.stringify(rows).includes(m)), `broken (${name}): output and log hold no key material`);
  const again = run(data);
  ok(again.code === 0 && /schon bewusst ausgeschaltet/.test(again.out) && logRows(data).length === 1, `broken (${name}): a second run changes nothing and adds no log line`);
  // clean the log line for the next variant
  const c = new DatabaseSync(path.join(data, DB_NAME)); c.exec(`DELETE FROM app_log WHERE text LIKE '${ENC_OFF_LOG_LIKE}'`); c.close();
}

// ---------- the app after the command: encryption is off, backups are plain, same log line as the button ----------
{
  const s = await startServer({ data, 'keepData': true });
  const api = client(s.H);
  await api('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
  const plan = (await api('GET', 'backup-plan')).body;
  ok(plan['encryption']['state'] === 'off', 'after the command: the state is "off"');
  const m = await api('POST', 'backups', {});
  ok(m.status < 300 && !isEncrypted(path.join(backups, (m.body[0] || {}).name)), 'after the command: a new backup is plain text (as with the button)');
  await s.stop();
}
{ // the button in another data folder gives the same log line
  const other = tempDir('lh-k1c-off-button-');
  const s = await startServer({ data: other, 'keepData': true });
  const api = client(s.H);
  await api('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
  await api('POST', 'backup-plan/encryption-setup', { 'password': PASSWORD, 'confirmed': true });
  await s.stop();
  const stored = settingRead(other);
  settingWrite(other, SETTING, { ...stored, key: { ...stored.key, pub: '%%%' }, [OLD_ENC.key]: { ...stored.key, pub: '%%%' } });
  const s2 = await startServer({ data: other, 'keepData': true });
  const api2 = client(s2.H);
  await api2('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
  const off = await api2('POST', 'backup-plan/encryption-off', { confirmed: true });
  await s2.stop();
  const buttonRows = logRows(other);
  ok(off.status === 200 && buttonRows.length === 1, 'the button in the app: switches off and writes one log line');
  const c = new DatabaseSync(path.join(data, DB_NAME)); c.exec("DELETE FROM settings WHERE key = 'backup_encryption'"); c.close();
  const sb = settingRead(other);
  settingWrite(data, SETTING, { ...stored, key: { ...stored.key, pub: '%%%' }, [OLD_ENC.key]: { ...stored.key, pub: '%%%' } });
  run(data);
  const commandRows = logRows(data);
  ok(JSON.stringify(commandRows) === JSON.stringify(buttonRows), `the command writes the same log line as the button (${JSON.stringify(commandRows)})`);
  ok(JSON.stringify(settingRead(data)) === JSON.stringify(sb), 'the command stores the same setting as the button');
  fs.rmSync(other, { recursive: true, force: true });
}

// ---------- never set up: nothing to do ----------
{
  const fresh = tempDir('lh-k1c-off-fresh-');
  const s = await startServer({ data: fresh, 'keepData': true });
  await s.stop();
  const r = run(fresh);
  ok(r.code === 0 && /nicht eingeschaltet/.test(r.out) && settingRead(fresh) === undefined && logRows(fresh).length === 0, 'never set up: nothing changed, no setting created');
  fs.rmSync(fresh, { recursive: true, force: true });
}

// ---------- help ----------
{
  const empty = tempDir('lh-k1c-off-help-');
  const r = run(empty, ['--help']);
  const german = /Notfall/.test(r.out) && /nur, wenn|Greift nur/.test(r.out);
  ok(r.code === 0 && german && fs.readdirSync(empty).length === 0, 'help: German text, exit 0, the data folder is not touched');
  fs.rmSync(empty, { recursive: true, force: true });
}

// ---------- restoring and "reset everything" stay blocked while the key is broken; the message names both ways out ----------
{
  const folder = tempDir('lh-k1c-off-block-');
  const s = await startServer({ data: folder, 'keepData': true });
  const api = client(s.H);
  await api('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
  await api('POST', 'backup-plan/encryption-setup', { 'password': PASSWORD, 'confirmed': true });
  const m = await api('POST', 'backups', {});
  const name = (m.body[0] || {}).name;
  await s.stop();
  const stored = settingRead(folder);
  settingWrite(folder, SETTING, { ...stored, key: { ...stored.key, pub: stored.key.pub.slice(0, 20) }, [OLD_ENC.key]: { ...stored.key, pub: stored.key.pub.slice(0, 20) } });
  const s2 = await startServer({ data: folder, 'keepData': true });
  try {
    const api2 = client(s2.H);
    await api2('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
    /**
     * Does the message name both ways out?
     * @param {string} text
     * @returns {boolean}
     */
    const bothWays = (text) => /neu ein/.test(text) && /bewusst aus/.test(text);
    const restore = await api2('POST', `backups/${encodeURIComponent(name)}/restore`, { 'password': PASSWORD });
    ok(restore.status === 409 && bothWays(String(restore.body.error)), `broken key: restoring stays blocked, the message names both ways out (${restore.status})`);
    const reset = await api2('POST', 'demo/reset', { password: ACCOUNT, confirm: 'ZURÜCKSETZEN' });
    ok(reset.status === 409 && bothWays(String(reset.body.error)), `broken key: "reset everything" stays blocked, the message names both ways out (${reset.status})`);
  } finally { await s2.stop(); }
  fs.rmSync(folder, { recursive: true, force: true });
}

// ---------- the start with old names and a broken key: aborts, names the command; the command helps ----------
{
  const folder = tempDir('lh-k1c-off-names-');
  fs.copyFileSync(FIXTURE, path.join(folder, DB_NAME));
  settingWrite(folder, OLD_ENC.setting, { [OLD_ENC.on]: true, [OLD_ENC.key]: { ...key, pub: key.pub.slice(0, 20) }, [OLD_ENC.since]: goodStored.since });
  /**
   * Names of all tables, to see that the database stays as it was.
   * @returns {string}
   */
  const names = () => {
    const x = new DatabaseSync(path.join(folder, DB_NAME));
    try { return x.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r['name']).join(); } finally { x.close(); }
  };
  const tablesBefore = names();
  const failing = await startServer({ data: folder, 'keepData': true, 'awaitState': false });
  if (failing.srv.exitCode === null) await new Promise((resolve) => { failing.srv.once('exit', resolve); setTimeout(resolve, 60000); }); // upper limit only: the exit ends the wait
  const log = failing.log();
  // The message names the call of the platform the app runs on, detected like server.js (PLATFORM): Windows, Docker/Home Assistant, else systemd.
  // The Linux chain runs inside a Docker container, so there the Docker call is the right one.
  const inContainer = fs.existsSync('/.dockerenv');
  const callOfThisPlatform = process.platform === 'win32'
    ? /Stop-Service Layerholm/.test(log) && /\$env:DATA_DIR/.test(log)
    : inContainer
      ? (process.env.SUPERVISOR_TOKEN ? /docker exec -it \$\(docker ps/ : /docker compose run --rm/).test(log)
      : /systemctl stop layerholm/.test(log) && /runuser -u layerholm -- node /.test(log);
  const namesCommand = log.includes('--encryption-off') && callOfThisPlatform;
  ok(failing.srv.exitCode === 1 && namesCommand && /ändert nichts an der Datenbank/.test(log),
    `old names, broken key: the app stops (exit ${failing.srv.exitCode}) and the message names the command with the call of this platform`);
  ok(!material.some((m) => log.includes(m)), 'old names, broken key: the message holds no key material');
  const backupsDir = path.join(folder, 'backups');
  const noSnapshot = !fs.existsSync(backupsDir) || fs.readdirSync(backupsDir).length === 0;
  ok(names() === tablesBefore && noSnapshot,
    'old names, broken key: the database is unchanged and there is no snapshot, no plain copy');
  const r = run(folder);
  const row = settingRead(folder, OLD_ENC.setting);
  const rowOff = row && row.enabled === false && row[OLD_ENC.on] === false && !row[OLD_ENC.key];
  ok(r.code === 0 && rowOff, `old names, broken key: the command works on the old setting name (exit ${r.code})`);
  const again = await startServer({ data: folder, 'keepData': true });
  try {
    ok(again['isReady'], 'old names, broken key: after the command the app starts and moves to the English names');
  } finally { await again.stop(); }
  const moved = settingRead(folder);
  const movedOff = moved && moved.enabled === false && settingRead(folder, OLD_ENC.setting) === undefined;
  ok(movedOff, 'old names, broken key: the setting moved to the English name and stays off (plain backups, as the owner decided)');
  fs.rmSync(folder, { recursive: true, force: true });
}
fs.rmSync(data, { recursive: true, force: true });
