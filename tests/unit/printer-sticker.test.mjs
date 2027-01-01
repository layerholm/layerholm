// Sticker of a printer: the address /G<number> holds nothing else, survives a new name and leads to the printer page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures, lineRead } from '../helpers.mjs';
import { qrLink, parseQrLink } from '../../layerholm/lib/util/qr-link.js';
import { labelSvg, printerLabelSvg } from '../../layerholm/lib/labels/spool-labels.js';

test('the link is the printer number, read back in both forms', () => {
  assert.equal(qrLink('HTTP://H:3000', 'G', 3), 'HTTP://H:3000/G3');
  for (const text of ['HTTP://H:3000/G3', 'http://h:3000/G/3', '/G3']) assert.deepEqual(parseQrLink(text), { kind: 'G', value: '3' }, text);
});

test('the sticker carries name and model, and the code changes with the number only', () => {
  const base = 'HTTP://H:3000';
  /** Just the modules of the code. @param {string} svg */
  const code = (svg) => /<g [^>]*>(.*?)<\/g>/s.exec(svg)?.[1];
  const sticker = printerLabelSvg({ id: 3, name: 'Werkstatt <H2C>', model: 'H2C' }, base);
  assert.match(sticker, /Werkstatt &lt;H2C&gt;/);
  assert.equal(code(sticker), code(printerLabelSvg({ id: 3, name: 'Neu', model: '' }, base)), 'a new name keeps the sticker valid');
  assert.notEqual(code(sticker), code(printerLabelSvg({ id: 4, name: 'Werkstatt <H2C>', model: 'H2C' }, base)));
});

test('server: sticker image, redirect, chip and link resolve to the printer, no address or code inside', async () => {
  const S = await startServer({ keepData: true });
  try {
    const call = client(S.H);
    await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    const id = (await call('POST', 'printers', { name: 'H2C Keller' })).body.id;
    await call('PUT', 'printer/config', { id, ip: '192.168.1.50', serial: 'SERIAL0001', code: '87654321', enabled: false });
    assert.equal(lineRead(S.data, 'SELECT ip FROM printers WHERE id = ?', id).ip, '192.168.1.50');
    const sticker = await call('GET', `labels/printer.svg?id=${id}`);
    assert.equal(sticker.status, 200);
    assert.match(String(sticker.body), /H2C Keller/);
    assert.doesNotMatch(String(sticker.body), /87654321|192\.168\.1\.50|SERIAL0001/);
    assert.equal((await call('GET', 'labels/printer.svg?id=999')).status, 404);
    const redirect = await fetch(new URL(`/G${id}`, S.H), { redirect: 'manual' });
    assert.deepEqual([redirect.status, redirect.headers.get('location')], [302, `/#printer?t=live&at=device&p=${id}`]);
    await setFeatures(call, { nfc: true });
    const resolved =(await call('POST', 'nfc/resolve', { url: `${S.H}/G${id}` })).body;
    assert.equal(resolved.label ?? resolved.error, 'Drucker H2C Keller');
  } finally { await S.stop(); }
});

test('a color value with a quote stays inside its attribute', () => {
  const svg = labelSvg({ id: 1, manufacturer: 'M', material: 'PLA', color: 'Rot', color_hex: '#f00" x="1' }, 'HTTP://H:3000');
  assert.ok(svg.includes('fill="#f00&quot; x=&quot;1"'));
});
