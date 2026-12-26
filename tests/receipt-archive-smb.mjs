// Dummy for smbclient (receipt archive test): //server/share → folder FAKE_SMB_ROOT/server/share; the password must be "nas-test".
// Can do: mkdir, cd (also ..), ls, put, get, del, rename, rmdir - output like smbclient (NT_STATUS_…).
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
const share = a[0].replace(/^\/\//, '');
const auth = fs.readFileSync(a[a.indexOf('-A') + 1], 'utf8');
const cmds = a[a.indexOf('-c') + 1];
fs.appendFileSync(path.join(process.env.FAKE_SMB_ROOT, 'calls.log'), `${share} | ${cmds}\n`);
if (!/password = nas-test/.test(auth)) { console.error('session setup failed: NT_STATUS_LOGON_FAILURE'); process.exit(1); }
const root = path.join(process.env.FAKE_SMB_ROOT, ...share.split('/'));
if (!fs.existsSync(root)) { console.error('tree connect failed: NT_STATUS_BAD_NETWORK_NAME'); process.exit(1); }
// FAKE_SMB_DELAY_MS: every call takes this long (imitate a slow share, e.g. for the progress in the UI)
if (process.env.FAKE_SMB_DELAY_MS) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_SMB_DELAY_MS));
// FAKE_SMB_STATUS=<NT_STATUS_…>: every call ends with this status, as a server with a locked account or a removed share would
if (process.env.FAKE_SMB_STATUS) { console.log(`${process.env.FAKE_SMB_STATUS} listing \\*`); process.exit(1); }
let cwd = root;
const unq = (s) => s.trim().replace(/^"(.*)"$/, '$1');
const fail = (msg) => { console.log(msg); process.exit(1); };
for (const c of cmds.split(';').map((x) => x.trim()).filter(Boolean)) {
  const [op, ...rest] = c.match(/"[^"]*"|\S+/g);
  const args = rest.map(unq);
  const p = (x) => path.join(cwd, x);
  // Test aids: FAKE_SMB_RACE=<name> creates the file "from elsewhere" shortly before the rename (collision);
  // FAKE_SMB_FAIL_PUT=<name> makes the upload of this file fail (share full) - abort like smbclient
  if (op === 'rename' && process.env.FAKE_SMB_RACE && args[1] === process.env.FAKE_SMB_RACE && !fs.existsSync(p(args[1]))) fs.writeFileSync(p(args[1]), 'foreign');
  // FAKE_SMB_FAIL_RENAME=<name>: the rename of an uploaded file to this name fails (connection gone between two calls)
  const once = path.join(process.env.FAKE_SMB_ROOT, 'renamed-once');
  if (op === 'rename' && args[1] === process.env.FAKE_SMB_FAIL_RENAME && args[0].endsWith('.part') && !fs.existsSync(once)) {
    fs.writeFileSync(once, '');
    fail('NT_STATUS_CONNECTION_DISCONNECTED renaming files');
  }
  if (op === 'put' && process.env.FAKE_SMB_FAIL_PUT && args[1].startsWith(`.${process.env.FAKE_SMB_FAIL_PUT}.`)) fail(`NT_STATUS_DISK_FULL putting file ${args[1]}`);
  // FAKE_SMB_FAIL_DEL=<text>: deleting a file with this text in its name fails (connection gone before the last step)
  if (op === 'del' && process.env.FAKE_SMB_FAIL_DEL && args[0].includes(process.env.FAKE_SMB_FAIL_DEL)) fail('NT_STATUS_CONNECTION_DISCONNECTED deleting remote file');
  if (op === 'mkdir') { if (fs.existsSync(p(args[0]))) console.log(`NT_STATUS_OBJECT_NAME_COLLISION making remote directory \\${args[0]}`); else fs.mkdirSync(p(args[0])); }
  else if (op === 'cd') { if (!fs.existsSync(p(args[0]))) fail(`cd \\${args[0]}: NT_STATUS_OBJECT_PATH_NOT_FOUND`); cwd = p(args[0]); }
  // "put - name": content from standard input (large backups without an intermediate file, lib/backup/network-target.js putStream)
  else if (op === 'put' && args[0] === '-') { fs.writeFileSync(p(args[1]), fs.readFileSync(0)); console.log(`putting file - as \\${args[1]}`); }
  else if (op === 'put') { fs.copyFileSync(args[0], p(args[1])); console.log(`putting file ${args[0]} as \\${args[1]}`); }
  else if (op === 'get') { if (!fs.existsSync(p(args[0]))) fail('NT_STATUS_OBJECT_NAME_NOT_FOUND opening remote file'); fs.copyFileSync(p(args[0]), args[1]); }
  else if (op === 'del') { if (!fs.existsSync(p(args[0]))) fail('NT_STATUS_NO_SUCH_FILE listing'); fs.unlinkSync(p(args[0])); }
  else if (op === 'rename') { if (fs.existsSync(p(args[1]))) fail(`NT_STATUS_OBJECT_NAME_COLLISION renaming files \\${args[0]} -> \\${args[1]}`); fs.renameSync(p(args[0]), p(args[1])); }
  else if (op === 'rmdir') { if (fs.readdirSync(p(args[0])).length) fail('NT_STATUS_DIRECTORY_NOT_EMPTY removing remote directory'); fs.rmdirSync(p(args[0])); }
  else if (op === 'ls') {
    for (const n of ['.', '..', ...fs.readdirSync(cwd)]) {
      const s = fs.statSync(path.join(cwd, n));
      // like smbclient: "  %-30s%7.7s %8.0f  %s" - attribute right-aligned in 7 characters, so a space even after long names
      console.log(`  ${n.padEnd(30)}${(s.isDirectory() ? 'D' : 'A').padStart(7)} ${String(s.isDirectory() ? 0 : s.size).padStart(8)}  Sun Nov 22 10:00:00 2026`);
    }
    console.log('\n\t\t123456 blocks of size 1024. 99999 blocks available');
  }
}
