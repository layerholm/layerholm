// Unit test: file names in the browser folder (R32 stage 2b): English, everything the pages load exists, and an update renews the
// browser cache (new cache name, old ones are deleted, files are revalidated with the server on every request).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { startServer } from '../helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(ROOT, 'layerholm', 'public');
/** File names that were German before stage 2b; none of them may reappear. */
const GERMAN_BEFORE = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'legacy', 'old-public-file-names.json'), 'utf8')).oldNames;

/**
 * What a page loads: src and href pointing to own files (excluding addresses with a scheme, anchors and API paths).
 * @param {string} html content of the page
 * @returns {string[]} file names relative to public/
 */
function loaded(html) {
  return [...html.matchAll(/(?:src|href)="([^"#?]+)(?:\?[^"]*)?"/g)].map((m) => m[1]).filter((u) => !/^[a-z]+:/i.test(u) && !u.startsWith('//'))
    .map((u) => u.replace(/^\//, '')).filter((u) => u && !u.startsWith('api/') && !u.startsWith('gen/') && !u.includes('${'));
}

// source guard: contract between the pages and the files. Every script and style sheet a page names has to exist
test('Seiten laden nur Dateien, die es gibt', () => {
  for (const page of ['index.html', 'order.html']) {
    const names = loaded(fs.readFileSync(path.join(PUBLIC, page), 'utf8'));
    assert.ok(names.length > 1, `${page}: Dateien gefunden (${names.length})`);
    for (const n of names) assert.ok(fs.existsSync(path.join(PUBLIC, n)), `${page} lädt ${n}`);
  }
});

// source guard: forbidden file names (the German ones of before)
test('Die alten deutschen Dateinamen gibt es nicht mehr', () => {
  for (const n of GERMAN_BEFORE) assert.equal(fs.existsSync(path.join(PUBLIC, n)), false, n);
});

// source guard: false hit. Counter-check of the reader of the pages above, run on a made-up page
test('Gegenprobe: eine fehlende Datei in der Seite würde auffallen', () => {
  const names = loaded(`<script src="${GERMAN_BEFORE[0]}"></script><link href="/style.css">`);
  assert.deepEqual(names, [GERMAN_BEFORE[0], 'style.css']);
  assert.equal(fs.existsSync(path.join(PUBLIC, names[0])), false);
});

test('Update erneuert den Zwischenspeicher: beim Aktivieren verschwindet jeder ältere Zwischenspeicher', async () => {
  // the real service worker with stand-ins for the worker globals
  const handlers = {}, names = ['lh-offline-v1', 'lh-offline-v2', 'ds-offline', 'other-cache'], deleted = [];
  /** Stand-in for the cache store. */
  const caches = { keys: async () => [...names], delete: async (n) => { deleted.push(n); return true; } };
  /** Stand-in for the worker itself. */
  const self = { addEventListener: (type, f) => { handlers[type] = f; }, skipWaiting() {}, clients: { claim: async () => {} } };
  vm.runInNewContext(fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8'), { self, caches, RegExp, JSON });
  let done;
  /** The event hands over the work to wait for. */
  handlers.activate({ waitUntil: (p) => { done = p; } });
  await done;
  assert.deepEqual(deleted.sort(), ['ds-offline', 'lh-offline-v1', 'other-cache'], 'every cache but the current one goes');
});

test('Server liefert Seiten und Skripte mit „no-cache“: der Browser fragt bei jedem Aufruf nach', async () => {
  const s = await startServer();
  try {
    for (const file of ['', 'sw.js', 'style.css']) {
      const r = await fetch(`${s.H}/${file}`);
      assert.equal(r.status, 200, file);
      assert.equal(r.headers.get('cache-control'), 'no-cache', file || 'index');
    }
  } finally { await s.stop(); }
});
