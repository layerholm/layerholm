// german-all: allow legacy names (old file names of the HA copy of the app database are still probed by the self-test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { checkSeparation } from '../../layerholm/gateway/lib/self-test.js';

/** File system stub: `table` maps a path to 'ok' or an error code; everything else is ENOENT. */
function fsStub(table) {
  /** Throws the error of the path if it is not 'ok'. @param {string} p */
  function throwIt(p) {
    const c = table[p] ?? 'ENOENT';
    if (c !== 'ok') throw Object.assign(new Error(c), { code: c });
  }
  return {
    readdirSync: throwIt,
    /** Open succeeds (descriptor 1) unless the path throws. */
    openSync: (p) => { throwIt(p); return 1; },
    /** Closing does nothing. */
    closeSync: () => {},
  };
}

test('old HA copy names still count in the self-test (readable = separation broken)', () => {
  const dir = path.join(path.sep, 'data');
  for (const name of ['ha-sicherung.db', 'ha-sicherung-wiederherstellen.db']) {
    const r = checkSeparation([dir], { fs: fsStub({ [dir]: 'EACCES', [path.join(dir, name)]: 'ok' }), isRoot: false });
    assert.equal(r.result, 'readable', name);
  }
});
