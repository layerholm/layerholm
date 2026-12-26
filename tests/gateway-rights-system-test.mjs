// M0 proof: The permission system of Node 24 (--permission) is compatible with what the gateway needs - node:sqlite with WAL,
// file upload by stream with rename, TCP listen/connect (room for clamd) - and blocks reading and writing outside the
// grant as well as child processes and workers. Counter-check: the same script without --permission may do everything. Everything on 127.0.0.1.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir, TESTS } from './helpers.mjs';

const CHECK_SCRIPT = `
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
const [dataDir, foreign] = process.argv.slice(2);
const result = {};
const db = new DatabaseSync(path.join(dataDir, 'p.db'));
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE t(x)');
db.prepare('INSERT INTO t VALUES (?)').run('a');
result.sqlite = db.prepare('SELECT COUNT(*) c FROM t').get().c === 1 && fs.existsSync(path.join(dataDir, 'p.db-wal'));
db.close();
/** Try an action and record whether it was allowed or which error code it failed with. */
const attempt = async (name, f) => { try { await f(); result[name] = 'allowed'; } catch (e) { result[name] = e.code || e.message; } };
await attempt('read_foreign', () => fs.readFileSync(foreign));
await attempt('write_foreign', () => fs.writeFileSync(path.join(path.dirname(dataDir), 'foreign-write.txt'), 'x'));
await attempt('child_process', async () => (await import('node:child_process')).execSync('echo hi', { timeout: 300000 }));
await attempt('worker', async () => new (await import('node:worker_threads')).Worker('1', { eval: true }));
const upload = await new Promise((done) => {
  const srv = http.createServer((q, s) => {
    const tmp = path.join(dataDir, 'up.tmp'); const w = fs.createWriteStream(tmp);
    q.pipe(w); w.on('close', () => { fs.renameSync(tmp, path.join(dataDir, 'up.bin')); s.end('done'); });
  });
  srv.listen(0, '127.0.0.1', async () => {
    const r = await fetch('http://127.0.0.1:' + srv.address().port, { method: 'POST', body: Buffer.alloc(5_000_000, 1) });
    await r.text(); srv.close(); done(fs.statSync(path.join(dataDir, 'up.bin')).size);
  });
});
result.upload = upload;
// clamd stub: INSTREAM protocol over TCP - this is how the gateway later talks to the virus scanner
const NUL = String.fromCharCode(0);
const clam = net.createServer((s) => {
  let b = Buffer.alloc(0);
  s.on('data', (d) => {
    b = Buffer.concat([b, d]);
    if (b.subarray(-4).equals(Buffer.alloc(4))) s.end((b.includes('EICAR') ? 'stream: Eicar FOUND' : 'stream: OK') + NUL);
  });
});
result.clamd = await new Promise((done) => clam.listen(0, '127.0.0.1', () => {
  const c = net.connect(clam.address().port, '127.0.0.1');
  const l = Buffer.alloc(4);
  l.writeUInt32BE(9);
  c.write(Buffer.concat([Buffer.from('zINSTREAM' + NUL), l, Buffer.from('xEICARxxx'), Buffer.alloc(4)]));
  let o = '';
  c.on('data', (d) => { o += d; });
  c.on('close', () => { clam.close(); done(o.split(NUL).join('')); });
}));
console.log('RESULT ' + JSON.stringify(result));
`;

/** Run the check script; with "lock" under --permission, only with a grant for script, tests/ and the data folder. */
function run(lock) {
  const root = tempDir('lh-gateway-m0-');
  const data = path.join(root, 'data');
  const scripts = path.join(root, 'scripts');
  fs.mkdirSync(data); fs.mkdirSync(scripts);
  const script = path.join(scripts, 'check.mjs');
  fs.writeFileSync(script, CHECK_SCRIPT);
  const foreign = path.join(root, 'foreign.txt');
  fs.writeFileSync(foreign, 'secret');
  const args = ['--disable-warning=ExperimentalWarning', ...(lock ? ['--permission', `--allow-fs-read=${scripts}`, `--allow-fs-read=${TESTS}`,
    `--allow-fs-read=${data}`, `--allow-fs-write=${data}`] : []), script, data, foreign];
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 300000 });
  fs.rmSync(root, { recursive: true, force: true });
  const line = `${r.stdout}`.split('\n').find((z) => z.startsWith('RESULT '));
  return line ? JSON.parse(line.slice('RESULT '.length)) : { error: `${r.stdout}${r.stderr}`.slice(0, 600) };
}

const withValue = run(true);
ok(withValue.error === undefined, `Prüfskript läuft unter --permission${withValue.error ? `: ${withValue.error}` : ''}`);
ok(withValue.sqlite === true, 'node:sqlite arbeitet unter --permission, auch mit WAL-Dateien im freigegebenen Ordner (Annahme A2 bestätigt)');
ok(withValue.upload === 5000000, 'Datei-Upload (5 MB) als Datenstrom in Temp-Datei und rename im freigegebenen Ordner');
ok(withValue.clamd === 'stream: Eicar FOUND', 'TCP-Zuhören und -Verbinden gehen (INSTREAM-Aufbau gegen eine clamd-Attrappe)');
ok(withValue.read_foreign === 'ERR_ACCESS_DENIED', 'Lesen außerhalb der Freigabe ist gesperrt');
ok(withValue.write_foreign === 'ERR_ACCESS_DENIED', 'Schreiben außerhalb der Freigabe ist gesperrt');
ok(withValue.child_process === 'ERR_ACCESS_DENIED', 'Kindprozesse sind gesperrt (darum Virenscan nur über clamd-Socket)');
ok(withValue.worker === 'ERR_ACCESS_DENIED', 'Worker sind gesperrt');

const without = run(false);
ok(without.read_foreign === 'allowed' && without.write_foreign === 'allowed' && without.child_process === 'allowed' && without.worker === 'allowed',
  'Gegenprobe: ohne --permission ist dasselbe alles erlaubt (der Test kann also rot werden)');
