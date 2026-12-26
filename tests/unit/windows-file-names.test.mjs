// Reserved Windows device names (CON, PRN, AUX, NUL, COM1..., LPT1..., also with an extension) get a leading underscore (audit run 10 pass 3, a3cd3-03).
import test from 'node:test';
import assert from 'node:assert/strict';
import { windowsFileName } from '../../layerholm/lib/util/file-name.js';

test('reservierte Namen, auch mit Endung und in jeder Schreibweise, werden entschärft', () => {
  for (const n of ['CON', 'con.stl', 'AUX.3mf', 'Nul.gcode.3mf', 'PRN.txt', 'COM1.stl', 'com9.stl', 'LPT1.3mf', 'lpt9', 'CON.tar.gz']) {
    assert.equal(windowsFileName(n), `_${n}`, n);
  }
});

test('Gegenprobe: gewöhnliche Namen bleiben unverändert', () => {
  for (const n of ['part.stl', 'console.stl', 'CONTROL.3mf', 'auxiliary.gcode', 'com10.stl', 'COM.stl', 'lpt.stl', 'my.CON.stl', 'nul2.stl', 'a.stl']) {
    assert.equal(windowsFileName(n), n, n);
  }
});

test('hochgestellte Ziffern (COM¹, LPT²) gelten bei Windows ebenfalls als reserviert', () => {
  assert.equal(windowsFileName('COM¹.stl'), '_COM¹.stl');
  assert.equal(windowsFileName('LPT³.stl'), '_LPT³.stl');
});
