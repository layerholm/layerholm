// Telegram replies are HTML: names and error texts from the data must not reach it unmasked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTelegramButtons } from '../../layerholm/lib/core/extra-modules.js';
import { emptiedHint } from '../../layerholm/lib/printing/print-auto-booking.js';

/** The button answers with a printer called "<K1 & Co>". @param {(on: boolean) => Promise<void>} switchPrinter @param {() => void} [alarmGuard] throws during a smoke alarm */
function buttons(switchPrinter, alarmGuard = () => {}) {
  const core = /** @type {any} */ ({ db: { prepare: () => ({ get: () => ({ n: 1 }) }) }, prTag: () => ' · <K1 & Co>', assist: { switchPrinter }, HttpError: Error,
    security: { alarmGuard }, late: { functionAn: () => true },
    printerConfig: () => ({ name: 'K1' }), mainPrinterId: () => 1, logEvent: Boolean });
  createTelegramButtons(core);
  return core.onBotButton;
}

test('power button: a failed switch masks the reason', async () => {
  const press = buttons(async () => { throw new Error('Antwort <html> & nichts'); });
  assert.equal((await press('on:p:1')).html, 'Geht gerade nicht: Antwort &lt;html&gt; &amp; nichts');
});

test('power button: during a smoke alarm nothing is switched on, switching off stays possible', async () => {
  const switched = [];
  const press = buttons(async (on) => { switched.push(on); }, () => { throw new Error('Der Rauchmelder meldet Alarm'); });
  assert.match((await press('on:p:1')).html, /Der Rauchmelder meldet Alarm/);
  assert.deepEqual(switched, []);
  assert.match((await press('off:p:1')).html, /Drucker ist aus/);
  assert.equal(switched.length, 1);
});

test('power button: the printer name is masked', async () => {
  const press = buttons(async () => {});
  assert.equal((await press('off:p:1')).html, '🔌 Drucker ist aus · &lt;K1 &amp; Co&gt;.');
});

test('booking reply: the names of emptied spools are masked', () => {
  assert.equal(emptiedHint([{ label: 'A<b> & B PLA' }]), '\n⚠ jetzt leer? A&lt;b&gt; &amp; B PLA');
  assert.equal(emptiedHint([]), '');
});
