// "Es fehlen noch: …" on the printer card follows what is typed, until the card is saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

test('filled fields leave the list, the last one turns into "save now"', () => {
  const note = { textContent: '● Es fehlen noch: IP-Adresse, Seriennummer und Zugangscode', dataset: {} };
  const fields = { ip: { value: '', dataset: {} }, serial: { value: '', dataset: {} }, code: { value: '', dataset: {} } };
  const ctx = vm.createContext({ $: () => note });
  vm.runInContext(cut(source('settings-printer.js'), 'function prnSetShowMissing'), ctx);
  /** One keystroke in the card. */
  const type = () => ctx.prnSetShowMissing({ dataset: { prn: '1' }, elements: fields });
  fields.ip.value = '192.0.2.10';
  type();
  assert.equal(note.textContent, '● Es fehlen noch: Seriennummer und Zugangscode');
  fields.serial.value = '01P00A';
  type();
  assert.equal(note.textContent, '● Es fehlt noch: Zugangscode');
  fields.code.dataset.set = '1';
  type();
  assert.equal(note.textContent, '● Alles ausgefüllt. Jetzt speichern.');
  fields.ip.value = '';
  type();
  assert.equal(note.textContent, '● Es fehlt noch: IP-Adresse');
});
