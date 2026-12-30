// install.sh: what an earlier run wrote follows the data folder, the port and the sockets (self test list, key path, share, Caddyfile,
// service file on the way back), and the warning on little memory. The script's own lines run in bash in a practice folder with stubs;
// the self test list is read back by the gateway's own settings reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, slash, bashText, environment, run, read, SKIP } from './install-gateway.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { checkSeparation } from '../../layerholm/gateway/lib/self-test.js';

/** From the first mark up to the second one (both must exist). @param {string} from @param {string} to @returns {string} */
function part(from, to) {
  const a = SCRIPT.indexOf(from), b = SCRIPT.indexOf(to, a);
  // source guard: precondition only: the lines must be found in install.sh to be cut out; the tests below run them in bash
  assert.ok(a >= 0 && b > a, `install.sh: „${from}“ … „${to}“ fehlt`);
  return SCRIPT.slice(a, b);
}

/** A practice machine with a set-up gateway, then the data folder moves to srv/new (the script's next run). @returns {any} */
function moved() {
  const u = environment();
  assert.equal(run(u, 'gateway_setup').status, 0);
  const data = path.join(u.w, 'srv', 'new');
  fs.mkdirSync(path.dirname(data), { recursive: true });
  fs.renameSync(u.data, data);
  return { ...u, data, former: u.data, gwEnv: path.join(u.pdir, 'gateway.env') };
}

/** The list the gateway reads from gateway.env. @param {{ pdir: string }} u @returns {string[]} */
const listed = (u) => loadConfig({ GATEWAY_DATA_DIR: u.pdir }).appDataDirs.map(slash);

test('new data folder: GATEWAY_APP_DATA names it, own entries stay, the former folder that is gone leaves', SKIP, () => {
  const u = moved();
  fs.writeFileSync(u.gwEnv, read(u.gwEnv).replace(/^GATEWAY_APP_DATA=(.*)$/m, 'GATEWAY_APP_DATA=$1; /mnt/own-copy'));
  const r = run(u, 'gateway_setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(listed(u), ['/mnt/own-copy', slash(u.data)]);
  assert.equal(read(u.gwEnv).match(/^GATEWAY_APP_DATA=/gm)?.length, 1);
  assert.equal(run(u, 'gateway_setup').status, 0);
  assert.deepEqual(listed(u), ['/mnt/own-copy', slash(u.data)], 'a further run changes nothing');
});

test('a former folder that is still there stays in the list, it is checked too', SKIP, () => {
  const u = moved();
  fs.mkdirSync(u.former, { recursive: true });
  assert.equal(run(u, 'gateway_setup').status, 0);
  assert.deepEqual(listed(u), [slash(u.former), slash(u.data)]);
});

test('new data folder: GATEWAY_KEY_FILE moves to the copy there, the old file is not deleted', SKIP, () => {
  const u = moved();
  fs.mkdirSync(u.former, { recursive: true });
  fs.copyFileSync(path.join(u.data, 'gateway-key.json'), path.join(u.former, 'gateway-key.json'));
  const r = run(u, 'gateway_setup');
  assert.match(read(u.env), new RegExp(`^GATEWAY_KEY_FILE=${slash(u.data)}/gateway-key\\.json$`, 'm'), r.stdout);
  assert.ok(fs.existsSync(path.join(u.former, 'gateway-key.json')));
});

test('an own key path stays and a warning names it and what to do', SKIP, () => {
  const u = moved();
  fs.writeFileSync(u.env, 'PORT=3000\nGATEWAY_KEY_FILE=/mnt/own/gateway-key.json\n');
  const r = run(u, 'gateway_setup');
  assert.match(read(u.env), /^GATEWAY_KEY_FILE=\/mnt\/own\/gateway-key\.json$/m);
  assert.match(r.stdout, /WARNUNG: GATEWAY_KEY_FILE zeigt auf \/mnt\/own\/gateway-key\.json/);
  assert.match(r.stdout, new RegExp(`GATEWAY_KEY_FILE=${slash(u.data)}/gateway-key\\.json ein`));
});

test('a former key path with a different key and a foreign gateway: it stays', SKIP, () => {
  const u = moved();
  fs.mkdirSync(u.former, { recursive: true });
  fs.writeFileSync(path.join(u.former, 'gateway-key.json'), '{"key":"of another gateway"}');
  fs.writeFileSync(u.env, `GATEWAY_URL=https://gate.example\nGATEWAY_KEY_FILE=${slash(u.former)}/gateway-key.json\n`);
  const r = run(u, 'gateway_setup');
  assert.match(read(u.env), new RegExp(`^GATEWAY_KEY_FILE=${slash(u.former)}/gateway-key\\.json$`, 'm'));
  assert.match(r.stdout, /WARNUNG: GATEWAY_KEY_FILE zeigt noch auf den früheren Ordner/);
});

test('internal port of the gateway changed: the default GATEWAY_URL follows, an own one stays with a warning', SKIP, () => {
  const u = environment();
  assert.equal(run(u, 'gateway_setup').status, 0);
  const gwEnv = path.join(u.pdir, 'gateway.env');
  fs.appendFileSync(gwEnv, 'GATEWAY_SYNC_PORT=4101\n');
  run(u, 'gateway_setup');
  assert.match(read(u.env), /^GATEWAY_URL=http:\/\/127\.0\.0\.1:4101$/m);
  fs.writeFileSync(gwEnv, read(gwEnv).replace('SYNC_PORT=4101', 'SYNC_PORT=4200'));
  const r = run(u, 'gateway_setup');
  assert.match(read(u.env), /^GATEWAY_URL=http:\/\/127\.0\.0\.1:4101$/m);
  assert.match(r.stdout, /WARNUNG: GATEWAY_URL ist http:\/\/127\.0\.0\.1:4101, der Gast-Zugang hört für die App auf Port 4200/);
});

test('NO_GATEWAY=1 after a move: self test list, service file and key path still follow', SKIP, () => {
  const u = moved();
  const r = run(u, 'gateway_setup', { NO_GATEWAY: '1' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(listed(u), [slash(u.data)]);
  assert.match(read(path.join(u.w, 'etc/systemd/system/layerholm-gateway.service')), new RegExp(`^InaccessiblePaths=-?${slash(u.data)}`, 'm'));
  assert.match(read(u.env), new RegExp(`^GATEWAY_KEY_FILE=${slash(u.data)}/gateway-key\\.json$`, 'm'));
  assert.match(r.stdout, /Trennung von der App/);
});

test('data_dir_before: the folder of the last service file, empty when it cannot be told', SKIP, () => {
  const u = environment();
  const unit = path.join(u.w, 'app.service');
  /** Ask for one ReadWritePaths line. @param {string} line @returns {string} */
  const ask = (line) => {
    fs.writeFileSync(unit, `[Service]\nReadWritePaths=${line}\n`);
    return run(u, `UNIT_FILE='${slash(unit)}'; data_dir_before`).stdout;
  };
  assert.equal(ask('-/mnt/a/data -/mnt/a/data/printfiles -/mnt -/media'), '/mnt/a/data');
  assert.equal(ask('-/mnt -/media'), '');
  assert.equal(ask('-/srv/x/printfiles -/mnt -/media'), '');
});

/**
 * Run the share step of install.sh (from the share to the service file) on an existing smb.conf.
 * @param {{ share: string, settings?: string, env?: Record<string, string>, noSamba?: boolean }} o share: path of our section, {w} = practice folder
 */
function shareStep(o) {
  const u = environment();
  const w = slash(u.w), smb = `${w}/smb.conf`, share = o.share.replaceAll('{w}', w);
  fs.writeFileSync(smb, `[global]\n\n[other]\n   path = ${share}\n\n[druckdateien]\n   path = ${share}\n   valid users = druck\n`);
  fs.writeFileSync(u.env, `SMB_PASSWORD=x\n${(o.settings ?? '').replaceAll('{w}', w)}`);
  const samba = part('# ---- Samba check and removal', '# ---- End Samba check');
  const invoke = `PRINT_DIR="$DATA_DIR/printfiles"; OLD_PRINT_DIR=""; SFX_PRINTFILES=.bak; DATA_DIR_BEFORE='${w}/mnt/old'
NO_SAMBA=${o.noSamba ? 1 : 0}; NO_CLAMAV=1; WITH_CLAMD=0; CADDYFILE="$ROOT_DIR/none"
smbpasswd() { [ "$1" != -s ] || cat >/dev/null; }; smbd() { :; }; smbclient() { :; }; apt-get() { :; }
hostname() { echo host; }; ss() { :; }; gateway_setup() { :; }
${samba}
SMB_CONF='${smb}'
${part('SMB_PW=""', 'echo "==> Dienst einrichten"').replace(/chmod g-w[^\n]*/, ':')}`;
  const r = run(u, invoke, o.env);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const text = read(smb);
  return { w, out: r.stdout, text, ours: /\[druckdateien\]\n {3}path = (.*)$/m.exec(text)?.[1], other: /\[other\]\n {3}path = (.*)$/m.exec(text)?.[1] };
}

test('the share follows from the former data folder, only in our section, also with NO_SAMBA=1', SKIP, () => {
  for (const noSamba of [false, true]) {
    const r = shareStep({ share: '{w}/mnt/old/printfiles', noSamba });
    assert.equal(r.ours, `${r.w}/var/lib/layerholm/printfiles`, r.out);
    assert.equal(r.other, `${r.w}/mnt/old/printfiles`, 'other shares stay');
  }
});

test('the share follows an own PRINTFILES_DIR; an own share path stays and is named', SKIP, () => {
  const own = shareStep({ share: '{w}/var/lib/layerholm/printfiles', settings: 'PRINTFILES_DIR={w}/mnt/nas\n' });
  assert.equal(own.ours, `${own.w}/mnt/nas`, own.out); // from the current standard folder to the own one
  const kept = shareStep({ share: '/srv/mine' });
  assert.equal(kept.ours, '/srv/mine');
  assert.match(kept.out, /WARNUNG: Die Freigabe druckdateien zeigt auf \/srv\/mine, die App legt Druckdateien aber in .*printfiles ab/);
});

test('own print and library folders in the former data folder are named, others are not', SKIP, () => {
  const u = environment();
  fs.writeFileSync(u.env, 'LIBRARY_DIR=/mnt/old/library\nPRINTFILES_DIR=/mnt/nas\n');
  const r = run(u, `DATA_DIR_BEFORE=/mnt/old; own_dirs_note`);
  assert.match(r.stdout, /WARNUNG: LIBRARY_DIR zeigt noch in den früheren Datenordner \(\/mnt\/old\/library\)/);
  assert.doesNotMatch(r.stdout, /PRINTFILES_DIR/);
  // source guard: the main body calls it after the settings file has its final names
  assert.match(SCRIPT, /^env_file_rewrite "\$ENV_FILE" .*\nown_dirs_note$/m);
  // source guard: the main body reads the former folder before the service file is written
  assert.match(SCRIPT, /^DATA_DIR_BEFORE="\$\(data_dir_before\)"/m);
});

/** Run the memory step. @param {number} kb MemTotal @returns {{ out: string, dropIn: string }} */
function memory(kb) {
  const u = environment();
  const r = run(u, 'clamav_memory', { LAYERHOLM_MEM_KB: String(kb) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { out: r.stdout, dropIn: read(path.join(u.w, 'etc/systemd/system/clamav-freshclam.service.d/layerholm-oom.conf')) };
}

test('little memory: a warning below about 2 GB, none for a 2 GB machine; ClamAV ends first when memory runs out', SKIP, () => {
  assert.match(memory(786432).out, /WARNUNG: Dieser Rechner hat nur 768 MB Arbeitsspeicher/);
  assert.doesNotMatch(memory(1900000).out, /WARNUNG/);
  assert.match(memory(8000000).dropIn, /^OOMScoreAdjust=500$/m);
});

test('the memory step runs before ClamAV can be installed, not with NO_CLAMAV=1', () => {
  const call = SCRIPT.indexOf('then clamav_memory; fi');
  // source guard: the order of two steps in the main body
  assert.ok(call > 0 && call < SCRIPT.indexOf('\ngateway_setup || echo') && SCRIPT.includes('if [ "$NO_CLAMAV" != 1 ] || [ "$WITH_CLAMD" = 1 ]; then clamav_memory; fi'));
});

/** Run the proxy step of install.sh on a Caddyfile. @param {string} caddy @param {number} port @returns {{ out: string, text: string }} */
function proxy(caddy, port) {
  const w = slash(tempDir('lh-caddy-'));
  fs.writeFileSync(`${w}/Caddyfile`, caddy);
  fs.writeFileSync(`${w}/env`, `PORT=${port}\n`);
  const r = bashText(`set -euo pipefail
CADDYFILE='${w}/Caddyfile'; ENV_FILE='${w}/env'; WITH_PROXY=1; caddy() { :; }; systemctl() { :; }; ss() { :; }; sleep() { :; }
${part('# env_value <name>', '# healthy_target_read')}
${part('# ---- Port of the app in the Caddyfile', '\nsleep 2\n')}
`, process.env);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { out: r.stdout, text: read(`${w}/Caddyfile`) };
}

const CADDY = `# layerholm-proxy – after a change
#   http://drucker.home {
#     reverse_proxy 127.0.0.1:3000
#   }

http://layerholm.home, http://layerholm {
\treverse_proxy 127.0.0.1:3000
}
:80 {
\treverse_proxy 127.0.0.1:3000
}
http://other.home {
\treverse_proxy 127.0.0.1:3000
}
# layerholm-https-start (x)
name.example {
\treverse_proxy 127.0.0.1:3000
}
# layerholm-https-end
`;

test('new PORT: the blocks of Layerholm follow, an own block stays; a second change follows the written port', SKIP, () => {
  const first = proxy(CADDY, 8080);
  assert.equal(first.text.match(/^\treverse_proxy 127\.0\.0\.1:8080$/gm)?.length, 3, first.out);
  assert.match(first.text, /other\.home \{\n\treverse_proxy 127\.0\.0\.1:3000\n/);
  assert.match(first.text, /^# layerholm-app-port: 8080$/m);
  const second = proxy(first.text, 9090);
  assert.equal(second.text.match(/^\treverse_proxy 127\.0\.0\.1:9090$/gm)?.length, 3, second.out);
  assert.equal(second.text.match(/layerholm-app-port/g)?.length, 1);
});

test('a block of Layerholm with an own target stays and is named', SKIP, () => {
  const r = proxy(CADDY.replace(':80 {\n\treverse_proxy 127.0.0.1:3000', ':80 {\n\treverse_proxy 127.0.0.1:4180'), 3000);
  assert.match(r.text, /:80 \{\n\treverse_proxy 127\.0\.0\.1:4180\n/);
  assert.match(r.out, /WARNUNG: In .*Caddyfile leitet Layerholm nicht auf Port 3000 weiter/);
});

test('way back after a move: the restored service file gets the current write paths', SKIP, () => {
  const w = slash(tempDir('lh-carry-'));
  fs.writeFileSync(`${w}/old`, '[Service]\nUser=x\nReadWritePaths=-/var/lib/layerholm -/var/lib/layerholm/printfiles -/mnt\n');
  fs.writeFileSync(`${w}/new`, '[Service]\nReadWritePaths=-/srv/new -/srv/new/printfiles -/mnt\n');
  const vars = `DATA_DIR=/srv/new; UNIT_OLD='${w}/old'; UNIT_FILE='${w}/new'`;
  const r = bashText(`set -euo pipefail\n${vars}\n${part('unit_paths_carry() {', '# roll_back: stop')}\nunit_paths_carry\n`, process.env);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(`${w}/old`), '[Service]\nUser=x\nReadWritePaths=-/srv/new -/srv/new/printfiles -/mnt\n');
});

test('self test: a listed folder that cannot be checked is never "ok"', () => {
  /** Stub: these folders answer "blocked", all other paths are missing. @param {string[]} there */
  const fsStub = (there) => {
    /** Fails like the file system would. @param {string} p */
    const probe = (p) => { throw Object.assign(new Error(p), { code: there.includes(p) ? 'EACCES' : 'ENOENT' }); };
    return /** @type {any} */ ({ readdirSync: probe, openSync: probe, closeSync: probe });
  };
  const r = checkSeparation(['/blocked', '/gone'], { fs: fsStub(['/blocked']), isRoot: false });
  assert.equal(r.result, 'unknown');
  assert.match(r.reason, /nicht geprüft.*\/gone/);
  assert.equal(checkSeparation(['/blocked'], { fs: fsStub(['/blocked']), isRoot: false }).result, 'ok');
});

// source guard: "grep -q" stops at the first hit; the writer before it then ends with 141 and pipefail turns the hit into "nothing found"
test('scripts with pipefail: no "grep -q" behind a pipe', () => {
  const dir = new URL('../../layerholm/', import.meta.url);
  const scripts = ['install.sh', 'https-setup.sh', 'gateway/gateway-https.sh', 'helper/update-helper.sh'];
  for (const name of scripts) {
    const text = fs.readFileSync(new URL(name, dir), 'utf8');
    assert.match(text, /^set -euo pipefail/m, `control: ${name}`);
    const hits = text.split('\n').filter((l) => !/^\s*#/.test(l) && /[^|]\|\s*grep\s+(-\S+\s+)*-[a-zA-Z]*q/.test(l));
    assert.deepEqual(hits, [], name);
  }
});
