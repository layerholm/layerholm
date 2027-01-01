// The script that takes the pictures of the guides (tools/guide-images.mjs) still speaks the names of the app: it runs with --check
// against its own server and gateway (the same seed as for the pictures), opens every page in headless Chrome and reports a refused
// request, an old address, field or stored word, a lost piece of sample data and a button or selector that is no longer there.
// Four pages at once; under load it takes up to eight minutes. Without Chrome: reported as skipped. Usage: node tests/guide-images-test.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ok, skip, TESTS, tempDir, waitUntil } from './helpers.mjs';
import { pidTreeKill } from '../tools/process-tree.mjs';

const TOOL = path.join(TESTS, '..', 'tools', 'guide-images.mjs');
const images = tempDir('guide-images-check');
const work = tempDir('guide-images-work'); // the script creates its browser profile in here: its processes carry this path
const env = { ...process.env, IMAGES_OUT: images, TEMP: work, TMP: work, TMPDIR: work };
const r = spawnSync(process.execPath, [TOOL, '--check'], { encoding: 'utf8', timeout: 20 * 60000, env });

/** Process ids whose command line names the work folder. @returns {string[]} */
function leftBehind() {
  const needle = path.basename(work);
  const list = process.platform === 'win32'
    ? spawnSync('powershell', ['-NoProfile', '-Command',
      `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${needle}*' -and $_.ProcessId -ne $PID } | ForEach-Object ProcessId`], { timeout: 300000,
        encoding: 'utf8' })
    : spawnSync('pgrep', ['-f', needle], { timeout: 300000, encoding: 'utf8' });
  return String(list.stdout || '').split(/\s+/).filter(Boolean);
}
const output = `${r.stdout}${r.stderr}`;

if (r.status === 2 && /Chrome/.test(output)) skip('Chrome fehlt: tools/guide-images.mjs nicht geprüft');
else {
  ok(r.status === 0, `guide-images.mjs --check endet mit 0 (${r.status}): ${r.status ? output.slice(-3000) : 'sauber'}`);
  ok(/^0 problem\(s\)$/m.test(output), 'guide-images.mjs --check meldet keine Probleme');
  ok(!fs.readdirSync(images).length, '--check schreibt keine Bilder');
  // a helper process of the browser may still be on its way out when the script ends; one that stays is the fault looked for here
  let left = leftBehind();
  if (left.length) await waitUntil(() => { left = leftBehind(); return !left.length; }).catch(() => { /* reported below */ });
  ok(!left.length, `--check lässt keine Prozesse laufen (${left.length})`);
  for (const pid of left) pidTreeKill(Number(pid));
}
fs.rmSync(images, { recursive: true, force: true });
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
