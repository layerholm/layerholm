// german-all: allow legacy names (proves the old firmware names are gone)
// Scale firmware: English names, secrets template and YAML fit together, JSON fields are those of the app.
// source guard (file): the scale firmware (ESPHome YAML, C++ header) cannot be built or run here; file names, secrets and JSON fields have to agree with the app
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scale', 'firmware');
/** Reads a file from scale/firmware. @param {string} f @returns {string} */
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const yaml = read('layerholm-scale.yaml');
const header = read('scale_logic.h');

/** Lines without comments and without display texts. @param {string} t @returns {string} */
const code = (t) => t.split('\n').filter((l) => !/^\s*(#|\/\/)/.test(l)).join('\n').replace(/\/\/.*$/gm, '').replace(/\s#\s.*$/gm, '').replace(/"[^"\n]*[äöüÄÖÜß ][^"\n]*"/g, '""');

test('Dateinamen sind englisch, die alten fehlen', () => {
  for (const f of ['layerholm-scale.yaml', 'scale_logic.h', 'secrets.example.yaml', 'test-paging.mjs', 'test-send-decision.mjs']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  for (const f of ['layerholm-waage.yaml', 'waage_logik.h', 'test-blaettern.mjs']) assert.ok(!fs.existsSync(path.join(dir, f)), f);
  assert.match(header, /#pragma once/);
  assert.match(yaml, /includes:\s*\n\s*- scale_logic\.h/);
});

test('Gerätename und Secrets-Schlüssel sind englisch und passen zur Vorlage', () => {
  assert.match(yaml, /device_name: layerholm-scale\b/);
  const used = [...new Set([...yaml.matchAll(/!secret (\w+)/g)].map((m) => m[1]))].sort();
  const template = read('secrets.example.yaml').split('\n').filter((l) => /^\w+:/.test(l)).map((l) => l.split(':')[0]).sort();
  assert.deepEqual(template, used);
  assert.deepEqual(template, ['app_url', 'fallback_ap_password', 'ota_password', 'scale_key', 'wifi_password', 'wifi_ssid']);
});

test('keine deutschen Bezeichner mehr in Code von YAML und Header', () => {
  const old = ['zustand', 'gesendet', 'gramm', 'ruhig_seit', 'wlan_name', 'wlan_passwort', 'notfall_passwort', 'ota_passwort', 'app_adresse',
    'waage_schluessel', 'geraetename', 'anzeigename', 'kal_null', 'kal_faktor', 'helligkeit', 'hinweis', 'wahl_spool', 'rollen_holen',
    'hauptseite', 'nfc_leser', 'waage_roh', 'seiten_titel', 'link_sauber', 'farbe_hell'];
  const text = code(yaml) + '\n' + code(header);
  for (const w of old) assert.ok(!new RegExp(`(?<![A-Za-z0-9_])${w}(?![A-Za-z0-9_])`).test(text), `${w} kommt noch vor`);
  assert.ok(!/waage::/.test(text), 'Namensraum waage::');
});

test('JSON-Felder zur App sind die englischen Feldnamen', () => {
  const sent = [...yaml.matchAll(/\\"(\w+)\\":/g)].map((m) => m[1]);
  const readNames = [...yaml.matchAll(/\b(?:r|o|w|pr|job)\["(\w+)"\]/g)].map((m) => m[1]);
  const allowed = new Set(['grams', 'spool_id', 'uid', 'url', 'tare_g', 'offset', 'known', 'booked', 'label', 'line2', 'tare', 'pct', 'color', 'id',
    'place', 'prev_net', 'net', 'prev_ts', 'printing', 'printer', 'wait', 'tare_options', 'name', 'rolls', 'new', 'more', 'next', 'total',
    'rest', 'nr', 'rest_weigh']);
  // Older app versions (before the English field names) answer a "weigh with scale" measurement with rest_wiegen.
  // The firmware reads it only next to the English name, so a current app works without it.
  const legacy = { rest_wiegen: 'rest_weigh' };
  assert.ok(sent.length >= 4 && readNames.length >= 20);
  for (const k of [...sent, ...readNames]) {
    if (legacy[k]) assert.ok(readNames.includes(legacy[k]), `Altname ${k} ohne ${legacy[k]}`);
    else assert.ok(allowed.has(k), `Feld ${k}`);
  }
  assert.ok(readNames.includes('rest') && readNames.includes('nr'), 'Auftrag aus scale/pending: rest und nr werden gelesen');
});
