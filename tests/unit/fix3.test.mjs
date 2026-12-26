// Fix round 3 (visual check D3): export without BLOB columns, material dialog keeps a material the stock does not list, pickup photo fits the card.
// Each test has a counter-check that fails against 0cbcaba7 (see the report fix3-bericht.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import { createDataExport } from '../../layerholm/lib/backup/data-export.js';
import { source, cut } from './browser-source.mjs';
import { README_FILE } from '../../layerholm/lib/util/user-file-names.js';

/**
 * Read all files of a ZIP (central directory, deflate or stored).
 * @param {Buffer} buf
 * @returns {Map<string, Buffer>}
 */
function unzip(buf) {
  const files = new Map();
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let pos = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i += 1) {
    const method = buf.readUInt16LE(pos + 10), size = buf.readUInt32LE(pos + 20), nameLen = buf.readUInt16LE(pos + 28);
    const extra = buf.readUInt16LE(pos + 30) + buf.readUInt16LE(pos + 32), local = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    files.set(name, method === 8 ? zlib.inflateRawSync(data) : data);
    pos += 46 + nameLen + extra;
  }
  return files;
}

/**
 * Export of a database in memory.
 * @param {string[]} sql statements that build the tables
 * @returns {Map<string, Buffer>}
 */
function exportOf(sql) {
  const db = new DatabaseSync(':memory:');
  for (const s of sql) db.exec(s);
  /** @type {Buffer[]} */ const sent = [];
  const res = { writeHead: Function.prototype, end: sent.push.bind(sent) };
  const { sendExportZip } = createDataExport({ db: /** @type {any} */ (db), HttpError: /** @type {any} */ (Error), featOn: Boolean.bind(null, true) });
  sendExportZip({ me: { role: 'admin' } }, res);
  return unzip(sent[0]);
}

test('fix3-3: export leaves out BLOB columns of every table, the other columns stay', () => {
  const files = exportOf([
    'CREATE TABLE wish_images (id INTEGER PRIMARY KEY, wish_id INTEGER, type TEXT, bytes BLOB)',
    "INSERT INTO wish_images VALUES (1, 5, 'image/png', x'89504e470d0a1a0a')",
    'CREATE TABLE other_thing (id INTEGER PRIMARY KEY, label TEXT, payload blob, raw BLOB NOT NULL DEFAULT x\'00\')',
    "INSERT INTO other_thing (id, label, payload, raw) VALUES (1, 'a', x'0102', x'0304')",
  ]);
  /** CSV of one sheet as text. @param {string} n @returns {string} */
  const csv = (n) => /** @type {Buffer} */ (files.get(`csv/${n}.csv`)).toString('utf8');
  assert.match(csv('Wunsch-Fotos'), /^﻿id;wish_id;type\r\n1;5;image\/png$/);
  assert.match(csv('other_thing'), /^﻿id;label\r\n1;a$/);
  assert.doesNotMatch(csv('Wunsch-Fotos'), /137|bytes/);
  const xlsx = unzip(/** @type {Buffer} */ (files.get([...files.keys()].find((k) => k.endsWith('.xlsx')))));
  assert.ok(![...xlsx.values()].some((b) => /bytes|payload/.test(b.toString('utf8'))), 'Excel-Mappe ohne BLOB-Spalten');
  assert.match(/** @type {Buffer} */ (files.get(README_FILE)).toString('utf8'), /Nicht enthalten: .*Fotos/);
});

/**
 * Browser environment with the option builder of the wish dialog.
 * @returns {any}
 */
function wishContext() {
  const ctx = vm.createContext({ esc: String, WISH_OTHER_MATERIAL: '__other' });
  vm.runInContext(cut(source('print-wishes.js'), 'function wishMaterialOptionsHtml'), ctx);
  return ctx;
}

test('fix3-2: „anderes …“ is preselected when the chosen material is not in stock', () => {
  const ctx = wishContext();
  const options = { materials: [{ material: 'PETG', colors: [] }] };
  const pick = Object.fromEntries([['primary', ['PETG']], ['secondary', []], ['empfohlen', '']]); // names fixed by wishMaterialOptionsHtml
  const html = vm.runInContext('wishMaterialOptionsHtml', ctx)(options, pick, '__other');
  assert.match(html, /<option value="__other" selected>anderes …<\/option>/);
  assert.doesNotMatch(html, /value="PETG" selected/);
  const known = vm.runInContext('wishMaterialOptionsHtml', ctx)(options, pick, 'PETG');
  assert.match(known, /value="PETG" selected/);
  assert.doesNotMatch(known, /__other" selected/);
  assert.doesNotMatch(vm.runInContext('wishMaterialOptionsHtml', ctx)(options, pick, ''), /selected/);
});

test('fix3-2: untouched free text keeps material and colour, an edited text replaces them', () => {
  const ctx = vm.createContext({ inputValue: String.prototype.valueOf.bind('PLA Rot') });
  vm.runInContext(cut(source('wish-material.js'), 'function wmOtherRead'), ctx);
  const read = vm.runInContext('wmOtherRead', ctx);
  const row = { dataset: { otherstart: 'PLA Rot', materialBefore: 'PLA', colorBefore: 'Rot' } };
  assert.deepEqual({ ...read(row) }, { material: 'PLA', colour: 'Rot' });
  assert.deepEqual({ ...read({ dataset: { otherstart: 'PLA', materialBefore: 'PLA', colorBefore: '' } }) }, { material: 'PLA Rot', colour: '' });
  assert.deepEqual({ ...read({ dataset: {} }) }, { material: 'PLA Rot', colour: '' });
});
