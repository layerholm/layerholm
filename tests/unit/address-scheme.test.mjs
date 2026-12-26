// An address without http:// or https:// is named as such (p17h B7): browser form message, gateway address, extra camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { guestAddress } from '../../layerholm/lib/gateway/gateway-guests.js';
import { cameraUrlCheck } from '../../layerholm/lib/camera/extra-camera.js';

const FORMS = fs.readFileSync(new URL('../../layerholm/public/forms.js', import.meta.url), 'utf8');
const ASK = /Schreib http:\/\/ oder https:\/\/ davor/;

/** The message the form shows for a refused address field. @param {string} value typed value @returns {string} */
function formText(value) {
  const box = vm.createContext({});
  const start = FORMS.indexOf('function formInvalidText');
  vm.runInContext(FORMS.slice(start, FORMS.indexOf('\n}', start) + 2), box);
  return box.formInvalidText({ type: 'url', value, validity: { valueMissing: false }, closest: () => ({ firstChild: { textContent: 'Adresse' } }) });
}

test('form: a url field without the protocol says what is missing', () => {
  assert.match(formText('guest.example.org'), ASK);
  assert.equal(formText('http://guest.example.org/a b'), 'Bitte prüfen: Adresse');
});

test('server: gateway address and extra camera say it too, and add nothing', () => {
  /** Error with a status, like the one of the server. @param {number} status @param {string} message */
  const HttpError = class extends Error { constructor(status, message) { super(message); this.status = status; } };
  for (const bare of ['guest.example.org', 'guest.example.org:3100']) assert.throws(() => guestAddress(bare, HttpError), ASK, bare);
  assert.equal(guestAddress('https://guest.example.org/', HttpError), 'https://guest.example.org');
  assert.throws(() => cameraUrlCheck('192.168.1.5/snapshot'), ASK);
});
