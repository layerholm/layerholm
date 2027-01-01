// WLAN of the scale: the QR code is made in the browser. Here producer and reader work together: the payload of public/scale-wifi.js goes
// through the generator the browser loads (lib/util/qr.js) and is read back with the app's scanner library (public/vendor/jsQR.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { qrMatrix } from '../../layerholm/lib/util/qr.js';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
const page = vm.createContext({ TextEncoder });
vm.runInContext(`${fs.readFileSync(path.join(APP, 'public', 'scale-wifi.js'), 'utf8')}
  this.wifi = { payload: scaleWifiPayload, problem: scaleWifiProblem, ap: SCALE_WIFI_AP };`, page);
const jsQrBox = vm.createContext({ self: {} });
vm.runInContext(fs.readFileSync(path.join(APP, 'public', 'vendor', 'jsQR.js'), 'utf8'), jsQrBox);
const jsQR = jsQrBox.self.jsQR;

/** Read a module matrix with jsQR, as a camera would (8 pixels per module, quiet zone 4). @param {boolean[][]} matrix @returns {string|undefined} */
function scan(matrix) {
  const scale = 8, quiet = 4, side = (matrix.length + 2 * quiet) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let i = 0; i < side * side; i++) {
    const x = i % side, y = Math.floor(i / side);
    if (matrix[Math.floor(y / scale) - quiet]?.[Math.floor(x / scale) - quiet]) pixels.set([0, 0, 0], i * 4);
  }
  return jsQR(pixels, side, side)?.data;
}

test('special characters in name and password are escaped, and the code reads back exactly', () => {
  const payload = page.wifi.payload('Waage;1,"A":\\x', 'p;w,d:"\\ ümlaut');
  assert.equal(payload, 'WIFI:T:WPA;S:Waage\\;1\\,\\"A\\"\\:\\\\x;P:p\\;w\\,d\\:\\"\\\\ ümlaut;;');
  assert.equal(scan(qrMatrix(payload)), payload);
});

test('the plain case', () => {
  const payload = page.wifi.payload(page.wifi.ap, 'secret-secret');
  assert.equal(payload, 'WIFI:T:WPA;S:Waage-Einrichtung;P:secret-secret;;');
  assert.equal(scan(qrMatrix(payload)), payload);
});

test('no code for a missing or short password, a too long name or the example word of the template', () => {
  const { problem } = page.wifi;
  assert.match(problem('', 'long-enough-1'), /1 bis 32/);
  assert.match(problem('ü'.repeat(17), 'long-enough-1'), /1 bis 32/);
  assert.match(problem('Waage', ''), /8 bis 63/);
  assert.match(problem('Waage', '1234567'), /8 bis 63/);
  assert.match(problem('Waage', 'x'.repeat(64)), /8 bis 63/);
  const example = /fallback_ap_password: "([^"]+)"/.exec(fs.readFileSync(path.join(APP, '..', 'scale', 'firmware', 'secrets.example.yaml'), 'utf8'))[1];
  // source guard: false hit: the word is read from the template a user copies, the function is then run with it
  assert.match(problem('Waage', example), /Beispielwort/);
  assert.equal(problem('Waage-Einrichtung', 'eigenes-langes-wort'), '');
});

test('the name in the app is the one the firmware gives its setup WLAN', () => {
  const firmware = fs.readFileSync(path.join(APP, '..', 'scale', 'firmware', 'layerholm-scale.yaml'), 'utf8');
  // source guard: the firmware is not built here: its configuration is the only place that names the setup WLAN
  assert.equal(/\n {2}ap:\r?\n {4}ssid: "([^"]+)"/.exec(firmware)?.[1], page.wifi.ap);
});
