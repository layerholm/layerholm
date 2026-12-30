// What never ran on a real device (and the billing beta) is named wherever someone switches it on, sets it up or reads about it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BILLING_BETA_TEXT, UNTESTED_BLUETOOTH_SCANNER, UNTESTED_EMERGENCY, UNTESTED_IDLE_OFF, UNTESTED_OUTLETS, UNTESTED_OWN_DRYER, UNTESTED_SCALE_CHIP,
  UNTESTED_POWER_BUTTON, UNTESTED_TEXT,
} from '../../layerholm/lib/core/terms.js';
import { FEATURES } from '../../layerholm/lib/core/features.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Text of a file. @param {string} file @returns {string} */
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('Funktionsschalter nennen Ungeprüftes und die Beta der Rechnungen', () => {
  const says = { usb_scanner: [UNTESTED_BLUETOOTH_SCANNER], dryer: [UNTESTED_OWN_DRYER], emergency_stop: [UNTESTED_TEXT], scale: [UNTESTED_SCALE_CHIP], heat_warning: [UNTESTED_TEXT], power_meter: [UNTESTED_OUTLETS, UNTESTED_IDLE_OFF],
    status_light: [UNTESTED_TEXT], multi_slot: [UNTESTED_TEXT], cfs_debit: [UNTESTED_TEXT], smoke_alarm: [UNTESTED_TEXT], wall_display: [UNTESTED_TEXT],
    power_button: [UNTESTED_POWER_BUTTON], invoicing: [BILLING_BETA_TEXT], dunning: [BILLING_BETA_TEXT] };
  for (const [key, texts] of Object.entries(says)) {
    const feature = FEATURES.find((f) => f.key === key);
    for (const text of texts) assert.ok(feature?.description?.includes(text), `${key}: ${text}`);
  }
});

// source guard: the pages are texts built from the whole app state; which shared text each one uses is what counts
test('Einrichtung, Seiten und Hilfe nehmen denselben Baustein', () => {
  const places = [
    ['invoice-ledger.js', 'TERMS_BILLING_BETA'], ['invoice-settings.js', 'TERMS_BILLING_BETA'], ['help-faq-2.js', 'TERMS_BILLING_BETA'],
    ['help-data.js', 'TERMS_BILLING_BETA'], ['status-light.js', 'TERMS_UNCHECKED'], ['heat-warning.js', 'TERMS_UNCHECKED'],
    ['settings.js', 'TERMS_UNCHECKED}'], ['settings.js', 'TERMS_UNCHECKED_IDLE_OFF'], ['scale.js', 'TERMS_UNCHECKED_SCALE_CHIP'],
    ['scale-kit.js', 'TERMS_UNCHECKED_SCALE_CHIP'], ['help-data.js', 'TERMS_UNCHECKED_SCALE_CHIP'], ['help-faq-2.js', 'TERMS_UNCHECKED_SCALE_CHIP'],
    ['help-data.js', 'TERMS_UNCHECKED_OUTLETS'], ['help-faq-1.js', 'TERMS_UNCHECKED_OUTLETS'], ['help-data.js', 'TERMS_UNCHECKED_IDLE_OFF'],
    ['help-faq-2.js', 'TERMS_UNCHECKED}'], ['help-faq-1.js', 'TERMS_UNCHECKED_BLUETOOTH_SCANNER'], ['help-faq-2.js', 'TERMS_UNCHECKED_OWN_DRYER'],
    ['help-data.js', 'TERMS_UNCHECKED_EMERGENCY'], ['help-faq-2.js', 'TERMS_UNCHECKED_POWER_BUTTON'], ['help-faq-2.js', 'Nutze den Knopf nur im Notfall. ${TERMS_UNCHECKED}'],
  ];
  for (const [file, name] of places) assert.ok(read(`layerholm/public/${file}`).includes(name), `${file}: ${name}`);
});

// The owner tried the USB scanner, scanning with the iPhone, NFC and drying the AMS on switched outlets on real devices (26.12.2026)
test('der USB-Scanner heißt nirgends mehr ungeprüft', () => {
  const usb = FEATURES.find((f) => f.key === 'usb_scanner')?.description || '';
  assert.equal(usb.split(UNTESTED_TEXT).length, usb.split(UNTESTED_BLUETOOTH_SCANNER).length, 'only the Bluetooth scanner carries the hint');
  for (const file of ['docs/handbook.md', 'layerholm/INSTALLATION.md', 'layerholm/public/help-faq-1.js']) {
    // source guard: the booklets and the help are texts, the old sentence must not come back
    assert.doesNotMatch(read(file), /mit einem echten Scanner geprüft|ohne dieses Feld scannen\. ⚠ Nicht an/, file);
  }
  // source guard: the changelog is a text
  assert.doesNotMatch(read('layerholm/CHANGELOG.md'), /Ungeprüft steht dabei:\*\* USB-Scanner/);
});

// source guard: the booklets are texts, their wording is the thing under test
test('Handbuch und Installationshefte sagen dasselbe wie die App', () => {
  const places = {
    'docs/handbook.md': [UNTESTED_OUTLETS, UNTESTED_IDLE_OFF, BILLING_BETA_TEXT, `scannen. ⚠ ${UNTESTED_BLUETOOTH_SCANNER}`,
      `⚠ ${UNTESTED_OWN_DRYER}`, `⚠ ${UNTESTED_EMERGENCY}`, `⚠ ${UNTESTED_POWER_BUTTON}`],
    'docs/introduction.md': ['Bluetooth-Scanner, Scannen mit Android', 'Eigene Trockner, Notfall-Knopf, Leerlauf-Aus', 'Scannen mit iPhone'],
    'README.md': ['Bluetooth-Scanner, Scannen mit der Android-Kamera, eigene Filamenttrockner an einer Steckdose, der Notfall-Knopf',
      'das Einschalten über den Knopf *Drucker einschalten*'],
    'docs/setup.md': [UNTESTED_OUTLETS, UNTESTED_IDLE_OFF, BILLING_BETA_TEXT, `Das Abbuchen: ⚠ ${UNTESTED_TEXT}`],
    'homeassistant/layerholm/DOCS.md': [UNTESTED_OUTLETS, UNTESTED_IDLE_OFF],
  };
  for (const [file, texts] of Object.entries(places)) for (const text of texts) assert.ok(read(file).includes(text), `${file}: ${text}`);
  assert.match(read('docs/handbook.md'), new RegExp(String.raw`- \*\*Rauch-/Temperaturmelder\*\*.*⚠ ${UNTESTED_TEXT.replace(/\./g, '\\.')}`));
});
