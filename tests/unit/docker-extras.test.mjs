// Docker extras in the package: example with Caddy (docker-compose.https.yml + Caddyfile.example) and Unraid template (unraid-template.xml).
// Checked is the structure and that the files match docker-compose.yml and the Dockerfile (image, port, data path, service name).
// They were not run on a real Docker device or Unraid (see report livewin).
// Counter-check: a wrong service name in the Caddyfile, an address outside the subnet, a different data path or a different image in the template each turns one test red.
// source guard (file): the Docker, Caddy and Unraid files have to agree with each other and with the manual; no Docker here to run them
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXTRA } from '../../tools/package-contents.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = path.join(ROOT, 'layerholm');
/** Read a file (line endings unified). @param {string} file relative to the root @returns {string} */
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const COMPOSE = read('layerholm/docker-compose.yml');
const HTTPS = read('layerholm/docker-compose.https.yml');
const CADDY = read('layerholm/Caddyfile.example');
const TEMPLATE = read('layerholm/unraid-template.xml');
const SETUP = read('docs/setup.md');
/** Lines without comments. @param {string} text @returns {string} */
const code = (text) => text.split('\n').map((line) => line.replace(/\s#.*$/, '').replace(/^\s*#.*$/, '')).join('\n');
/** @param {string} ip @returns {number} IPv4 as a number */
const ipNumber = (ip) => ip.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);

test('Caddy-Beispiel: Dienst, Ports, Datei und feste Adresse im eigenen Netz', () => {
  const yaml = code(HTTPS);
  assert.match(yaml, /^ {2}caddy:\n {4}image: caddy:2/m);
  assert.match(yaml, /- "80:80"/);
  assert.match(yaml, /- "443:443"/);
  assert.match(yaml, /- \.\/Caddyfile:\/etc\/caddy\/Caddyfile:ro/);
  const subnet = /subnet: (\d+\.\d+\.\d+\.\d+)\/(\d+)/.exec(yaml);
  const address = /^ {2}caddy:[\s\S]*?ipv4_address: (\d+\.\d+\.\d+\.\d+)/m.exec(yaml);
  assert.ok(subnet && address, 'Subnetz und feste Adresse stehen in der Datei');
  const bits = Number(subnet[2]);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  assert.equal((ipNumber(address[1]) & mask) >>> 0, (ipNumber(subnet[1]) & mask) >>> 0, 'die feste Adresse liegt im Subnetz');
  assert.ok(HTTPS.includes(`enter the address ${address[1]} and save`), 'the note in the file names the same address that Caddy gets');
  assert.ok(SETUP.includes(address[1]) && fs.readFileSync(path.join(APP, 'INSTALLATION.md'), 'utf8').includes(address[1]), 'Handbuch und Installationsanleitung nennen sie auch');
});

test('Caddy-Beispiel: Layerholm hat eine feste Adresse im Netz, die nicht die von Caddy ist (sonst vergibt Docker die von Caddy zuerst an Layerholm)', () => {
  const caddy = /^ {2}caddy:[\s\S]*?ipv4_address: (\d+\.\d+\.\d+\.\d+)/m.exec(code(HTTPS));
  const app = /^ {2}layerholm:\n {4}networks:\n {6}layerholm-net:\n {8}ipv4_address: (\d+\.\d+\.\d+\.\d+)/m.exec(code(HTTPS));
  assert.ok(caddy && app, 'beide Dienste haben eine feste Adresse');
  assert.notEqual(app[1], caddy[1]);
  assert.equal(app[1].split('.').slice(0, 3).join('.'), caddy[1].split('.').slice(0, 3).join('.'), 'beide liegen im selben Netz');
});

test('Caddy-Beispiel: Layerholm hängt im selben Netz, Dienstname und Port stimmen mit der Compose-Datei überein', () => {
  const service = /^ {2}(\w[\w-]*):\n(?: *\n)* {4}image: ghcr\.io\/layerholm\/layerholm/m.exec(code(COMPOSE));
  assert.ok(service, 'docker-compose.yml hat den Dienst mit dem Layerholm-Abbild');
  assert.match(code(HTTPS), new RegExp(`^ {2}${service[1]}:\\n {4}networks:\\n {6}layerholm-net`, 'm'), 'der Dienst bekommt dasselbe Netz wie Caddy');
  assert.match(code(CADDY), new RegExp(`reverse_proxy ${service[1]}:3000`), 'Caddyfile zeigt auf Dienstname und Port');
  assert.match(code(COMPOSE), /- "3000:3000"/);
  assert.match(code(HTTPS), /depends_on:\n {6}- layerholm/);
});

test('Caddyfile: überschreibt X-Forwarded-For und führt kein Zugriffsprotokoll', () => {
  assert.match(code(CADDY), /header_up X-Forwarded-For \{remote_host\}/);
  assert.ok(!/^\s*log\b/m.test(code(CADDY)), 'keine log-Zeile (Zugriffe von Gästen bleiben nicht länger gespeichert als nötig)');
  assert.match(code(CADDY), /tls internal/);
});

/**
 * Value of a <Config Target="…">…</Config> line of the template.
 * @param {string} target Target
 * @returns {{ value: string, type: string }|null}
 */
function templateConfig(target) {
  const found = new RegExp(`<Config [^>]*Target="${target}"[^>]*Type="(\\w+)"[^>]*>([^<]*)</Config>`).exec(TEMPLATE);
  return found ? { type: found[1], value: found[2] } : null;
}

test('Unraid-Vorlage: gut geformt, Abbild, Port, Datenpfad und Benutzer passen zu docker-compose.yml', () => {
  const tags = [...TEMPLATE.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)(\w+)[^>]*?(\/?)>/g)].filter((m) => m[3] !== '/' && !m[0].startsWith('<?'));
  const stack = [];
  for (const [, close, name] of tags) {
    if (close) assert.equal(stack.pop(), name, `schließendes </${name}> passt`);
    else stack.push(name);
  }
  assert.deepEqual(stack, [], 'alle Tags sind geschlossen');
  const image = /image: (ghcr\.io\/layerholm\/layerholm:latest)/.exec(COMPOSE);
  assert.ok(image && TEMPLATE.includes(`<Repository>${image[1]}</Repository>`), 'Abbild wie in der Compose-Datei');
  assert.deepEqual(templateConfig('3000'), { type: 'Port', value: '3000' });
  assert.deepEqual(templateConfig('/data'), { type: 'Path', value: '/mnt/user/appdata/layerholm' });
  assert.ok(!TEMPLATE.includes('/german-data-folder'), 'no stale data folder name in the container');
  assert.deepEqual(templateConfig('TZ'), { type: 'Variable', value: 'Europe/Berlin' });
  assert.deepEqual(templateConfig('PUID'), { type: 'Variable', value: '99' });
  assert.deepEqual(templateConfig('PGID'), { type: 'Variable', value: '100' });
  assert.match(TEMPLATE, /<WebUI>http:\/\/\[IP\]:\[PORT:3000\]\/<\/WebUI>/);
  assert.match(TEMPLATE, /<Privileged>false<\/Privileged>/);
});

test('Dockerfile: Healthcheck fragt /health ab (Grundlage für "healthy" in docker compose ps und --wait)', () => {
  assert.match(fs.readFileSync(path.join(APP, 'Dockerfile'), 'utf8'), /HEALTHCHECK [^\n]*\/health/);
});

test('Pakete und Handbuch: die drei Dateien kommen ins Paket und sind erklärt', () => {
  for (const file of ['docker-compose.https.yml', 'Caddyfile.example', 'unraid-template.xml']) {
    assert.ok(EXTRA.main.includes(file), `${file} steht in der Paketliste`);
    assert.ok(fs.existsSync(path.join(APP, file)), `${file} liegt in layerholm/`);
    assert.ok(SETUP.includes(file.replace('Caddyfile.example', 'Caddyfile.example')), `${file} steht im Handbuch (docs/setup.md)`);
  }
  assert.ok(!EXTRA.homeassistant.concat(EXTRA.windows).some((f) => /https\.yml|Caddyfile|unraid/.test(f)), 'nicht in Add-on und Windows-Paket');
});
