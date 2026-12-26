// One refused update as a test case, shared by update-helper-package, -release and -request.test.mjs. The cases are split over
// several files because the unit run ends a file after five minutes and each case starts bash many times.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BASH, INSTALLED, helperWorld } from './update-helper-world.mjs';
import { HELPER_REASONS } from '../layerholm/lib/core/update-helper.js';

export const SKIP = { skip: !BASH && 'kein bash oder ssh-keygen' };

/**
 * One case: change the world, run the helper once, expect this failure code and an untouched installation.
 * @param {string} name
 * @param {(w: any) => void|Promise<void>} arrange
 * @param {string} code
 */
export function refused(name, arrange, code) {
  test(name, SKIP, async () => {
    const w = await helperWorld();
    try {
      w.request();
      await arrange(w);
      const r = await w.run();
      const s = w.status();
      assert.equal(s?.state, 'failed', `${r.out}\n${w.log()}`);
      assert.equal(s.code, code, w.log());
      assert.equal(w.installed(), INSTALLED, 'installierte Version unverändert');
      assert.ok(HELPER_REASONS[s.code], `deutscher Text zu ${s.code}`);
      assert.ok(!fs.existsSync(path.join(w.data, 'update-request')) && !fs.existsSync(path.join(w.data, 'update-request.taken')), 'Auftrag weggeräumt');
      assert.ok(!w.read('install-env'), 'install.sh nicht gestartet');
    } finally { await w.close(); }
  });
}
