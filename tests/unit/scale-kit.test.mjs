// DIY scale: the files come from one source (scale/) into every package, and the route delivers only files from the fixed list.
// Control check: without the entry in the list or with a path trick it gives 404; secrets.yaml and tests never go along.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packageCopy, scaleKitFiles, SCALE_SOURCE, APP, EXTRA } from '../../tools/package-contents.mjs';
import { KIT_ITEMS, KIT_FOLDER, kitDirectory, createScaleKit, kitHeaders, createScaleKitRoute } from '../../layerholm/lib/scale/scale-kit.js';
import { allowed } from '../../layerholm/lib/auth/auth.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.join(APP, '..');
/**
 * File of the repository as text.
 * @param {string} rel path from the root
 * @returns {string}
 */
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

/**
 * Call a route with fakes.
 * @param {string} method method
 * @param {string} [action] second path part
 * @param {string} [sub] third path part
 * @param {string} [query] query
 * @param {string|null} [dir] Folder with the files (null: not present)
 * @returns {{ status: number, headers: any, body: any }}
 */
function call(method, action, sub, query = '', dir = SCALE_SOURCE) {
  const out = { status: 0, headers: {}, body: null };
  const res = {
    /** Remember the status line. @param {number} status @param {any} headers */
    writeHead(status, headers) { Object.assign(out, { status, headers }); },
    /** Remember the content. @param {any} body */
    end(body) { out.body = body; },
  };
  /** Reply like reply in the core. @param {any} r @param {number} status @param {any} body @returns {true} */
  function reply(r, status, body) { Object.assign(out, { status, body }); return true; }
  const route = createScaleKitRoute({ reply, HttpError, appDir: dir ? path.join(dir, '..', 'layerholm') : path.join(os.tmpdir(), 'does-not-exist') });
  try { route({ res, method, action, sub, url: new URL(`http://x/api/scale-kit${query}`) }); } catch (e) { out.status = e.status; out.body = e.message; }
  return out;
}

test('die feste Liste nennt nur Dateien, die es in scale/ gibt; keine secrets.yaml, keine Tests, keine doppelte Kennung', () => {
  assert.equal(new Set(KIT_ITEMS.map((i) => i.id)).size, KIT_ITEMS.length);
  for (const i of KIT_ITEMS) {
    assert.ok(fs.existsSync(path.join(SCALE_SOURCE, ...i.file.split('/'))), `${i.file} fehlt in scale/`);
    assert.match(i.id, /^[a-z0-9-]+$/);
    assert.match(i.name, /^[A-Za-z0-9._-]+$/, 'Dateiname beim Herunterladen ohne Leerzeichen und Sonderzeichen');
    assert.ok(!/secrets\.yaml$|test|\.mjs$/i.test(i.file) || i.file.endsWith('secrets.example.yaml'), i.file);
  }
  for (const key of ['body', 'bezel', 'plate', 'ring']) for (const ext of ['3mf', 'stl']) assert.ok(KIT_ITEMS.some((i) => i.id === `${key}-${ext}`), `${key}-${ext}`);
});

test('jedes Paket (Linux-Archiv, Add-on, Windows) bekommt scale-kit/ mit genau diesen Dateien', () => {
  for (const target of Object.keys(EXTRA)) {
    const to = tempDir('kit-package-');
    try {
      packageCopy(/** @type {any} */ (target), to);
      const inside = fs.readdirSync(path.join(to, KIT_FOLDER), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
        .map((e) => path.relative(path.join(to, KIT_FOLDER), path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();
      assert.deepEqual(inside, KIT_ITEMS.map((i) => i.file).sort(), target);
      assert.ok(kitDirectory(to), `${target}: die App findet den Ordner`);
    } finally { fs.rmSync(to, { recursive: true, force: true }); }
  }
});

test('Gegenprobe: secrets.yaml und Tests im Ordner scale/ gehen nicht ins Paket, eine fehlende Datei der Liste bricht den Bau ab', () => {
  const src = tempDir('kit-source-');
  try {
    fs.cpSync(SCALE_SOURCE, src, { recursive: true });
    fs.writeFileSync(path.join(src, 'firmware', 'secrets.yaml'), 'wifi_password: secret\n');
    const copied = scaleKitFiles(src).map(([, rel]) => rel);
    assert.ok(!copied.some((f) => /secrets\.yaml$/.test(f) && !/example/.test(f)) && !copied.some((f) => /test-paging/.test(f)));
    fs.rmSync(path.join(src, 'soldering-plan.pdf'));
    assert.throws(() => scaleKitFiles(src), /soldering-plan\.pdf is missing/);
  } finally { fs.rmSync(src, { recursive: true, force: true }); }
});

test('Route: Liste, Datei mit Content-Type und Content-Disposition, Ansicht nur für erlaubte Arten', () => {
  const list = call('GET');
  assert.equal(list.status, 200);
  assert.equal(list.body.available, true);
  assert.equal(list.body.items.length, KIT_ITEMS.length);
  assert.ok(!JSON.stringify(list.body).includes('printed-parts'), 'kein Dateipfad in der Liste');
  const mf = call('GET', 'body-3mf');
  assert.equal(mf.status, 200);
  assert.match(mf.headers['Content-Type'], /3dmanufacturing/);
  assert.equal(mf.headers['Content-Disposition'], 'attachment; filename="Waage-H2-Korpus.3mf"');
  assert.equal(mf.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(call('GET', 'body-stl').headers['Content-Type'], 'model/stl');
  assert.equal(call('GET', 'soldering-plan').headers['Content-Type'], 'application/pdf');
  assert.match(call('GET', 'soldering-plan', undefined, '?view=1').headers['Content-Disposition'], /^inline;/);
  assert.match(call('GET', 'body-3mf', undefined, '?view=1').headers['Content-Disposition'], /^attachment;/, 'ein Druckteil wird nie angezeigt');
  assert.match(call('GET', 'firmware').headers['Content-Type'], /yaml/);
  assert.equal(kitHeaders(KIT_ITEMS[0], true)['Content-Disposition'].startsWith('inline'), true);
});

test('Route: Pfad-Tricks, secrets.yaml, Tests, Unterpfade und fremde Methoden liefern nichts', () => {
  for (const id of ['secrets', 'secrets.yaml', 'secrets-yaml', 'test-paging', 'test-paging.mjs', '..', '../server.js', '..%2Fserver.js', '%2e%2e%2fserver.js',
    'firmware/layerholm-scale.yaml', 'printed-parts', 'BUILD.md', 'build.md', 'constructor', '__proto__', 'toString']) {
    const r = call('GET', id);
    assert.equal(r.status, 404, `Kennung „${id}“`);
    assert.ok(!(r.body instanceof Buffer), id);
  }
  assert.equal(call('GET', 'build', 'x').status, 404);
  assert.equal(call('GET', 'secrets-template', '..').status, 404);
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal(call(method, 'build').status, 405, method);
});

test('Route ohne Ordner (Docker-Bau aus dem Klon): Liste meldet available false, Dateien 404', () => {
  const l = call('GET', undefined, undefined, '', null);
  assert.deepEqual(l.body, { available: false, items: [] });
  assert.equal(call('GET', 'build', undefined, '', null).status, 404);
});

test('Gegenprobe: eine Datei, die nicht in der Liste steht, wird nicht geliefert, auch wenn sie im Ordner liegt', () => {
  const dir = tempDir('kit-folder-');
  try {
    fs.cpSync(SCALE_SOURCE, dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'firmware', 'secrets.yaml'), 'secret');
    const kit = createScaleKit(() => dir);
    assert.equal(kit.find('secrets'), null);
    assert.equal(kit.find('secrets-template')?.file.endsWith('secrets.example.yaml'), true);
    assert.ok(!kit.list().items.some((i) => /secrets\.yaml$/.test(i.file)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// source guard: agreement of build scripts, installer and Dockerfiles; a package or image build is not run here, each of them has to carry scale-kit
test('Verdrahtung: Windows-Setup und Linux-Paket benutzen die Liste, install.sh und Dockerfile nehmen scale-kit mit', () => {
  assert.match(read('tools/windows/build.ps1'), /package-contents\.mjs'\) copy windows/);
  assert.match(read('tools/build-packages.mjs'), /packageCopy\('main'/);
  assert.match(read('tools/build-packages.mjs'), /packageCopy\('homeassistant'/);
  assert.match(read('layerholm/install.sh'), /^SWAP_ITEMS="[^"]* scale-kit \$GW_FOLDER_OLD gateway"/m);
  assert.match(read('layerholm/install.sh'), /cp -r "\$SRC_DIR\/scale-kit" "\$NEW_DIR\/"/);
  assert.match(read('layerholm/Dockerfile'), /^COPY LICENSE scale-kit\* \.\/scale-kit\/$/m);
  assert.match(read('homeassistant/layerholm/Dockerfile'), /^COPY app\/ \.\/$/m, 'das Add-on nimmt den ganzen Ordner app/ mit, darin liegt scale-kit/');
});

/** One try to load the page scripts; returns the context, or the name it asked for and did not find. */
function loadPage(missing) {
  const ctx = vm.createContext({ ROUTES: {}, grpClose: '', grpOpen: (/** @type {string} */ name) => `[${name}]`, ...missing, feat: () => false });
  try {
    vm.runInContext(`${source('more.js')}\n;globalThis.menu = MORE_MENU;\n${source('scale-kit.js')}\n${cut(source('settings.js'), 'function settingsDeviceGroupsHtml')}`, ctx);
    ctx.groups = vm.runInContext('settingsDeviceGroupsHtml({ st: {} })', ctx);
    return { ctx };
  } catch (e) {
    const name = /^(\w+) is not defined/.exec(/** @type {Error} */ (e).message)?.[1];
    if (!name) throw e;
    return { name };
  }
}

/** The scripts of the page; every name they ask for and do not find becomes a stand-in that answers ''. */
function pageWithStubs() {
  /** Stand-in. @returns {string} */
  const empty = () => '';
  const missing = {};
  for (let i = 0; i < 200; i++) {
    const { ctx, name } = loadPage(missing);
    if (ctx) return ctx;
    missing[name] = empty;
  }
  throw new Error('too many names missing');
}

test('the menu, the settings and the address #scale-kit lead to the page, also with the scale switched off', () => {
  const ctx = pageWithStubs();
  const tile = ctx.menu.flatMap(([, tiles]) => tiles).find((t) => t[0] === '#scale-kit');
  assert.deepEqual([tile?.[2], [...tile?.[4] ?? []]], ['Waage selbst bauen', ['scale-kit']], 'the tile hangs on the page, not on the feature "scale"');
  assert.match(ctx.groups, /\[scale-kit\]<p[^>]*>Du hast noch keine Waage\?[\s\S]*href="#scale-kit"/);
  assert.equal(ctx.ROUTES['scale-kit'], ctx.renderScaleKit);
});

test('the scale kit is not tied to the feature "scale" on the server', () => {
  // source guard: forbidden pattern. The list of locked routes must never name the scale kit
  assert.doesNotMatch(read('layerholm/lib/core/feature-lock.js'), /scale-kit/);
});

test('Rechte: jedes angemeldete Konto darf lesen, Gäste und Anonyme nicht, Schreiben bleibt zu (nach dem Muster der Deckel, nur ohne Vergabe von Nummern)', () => {
  for (const kind of ['admin', 'workshop', 'view']) {
    assert.equal(allowed({ role: kind }, 'GET', ['scale-kit']), true, kind);
    assert.equal(allowed({ role: kind }, 'GET', ['scale-kit', 'body-3mf']), true, kind);
  }
  assert.equal(allowed({ role: 'guest' }, 'GET', ['scale-kit']), false);
  assert.equal(allowed(null, 'GET', ['scale-kit']), false);
  assert.equal(allowed({ role: 'view' }, 'POST', ['scale-kit']), false);
});
