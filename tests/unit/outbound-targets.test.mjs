// source guard (file): a new address or a new connecting file in the code must be noticed even if no test run reaches it
// Every address outside the machine that the source names, and every file that opens connections, is listed here (data protection):
// a new one turns this test red. Then decide: who contacts it, when, with what, can it be switched off – and write it into
// docs/legal/PROCESSING-RECORD.md (app), SECURITY.md and the setup booklet before you add it to the list.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCANNED = ['layerholm', 'homeassistant', 'tools/proxmox', 'tools/windows'];
const SOURCE = /(\.(js|mjs|sh|ps1|py|iss|ya?ml|cmd|html|xml|service)|Dockerfile)$/;
const SKIPPED = new Set(['legacy', 'vendor', 'node_modules', 'data']);
/** The entries of one list. @param {string} text */
const words = (text) => text.trim().split(/\s+/);

/** Contacted by the running app. */
const APP = words(`api.anthropic.com api.github.com api.openai.com api.telegram.org current.cvd.clamav.net donkie.github.io e.bambulab.com
  html.duckduckgo.com ntfy.sh raw.githubusercontent.com`);
/** Contacted by installers, the update helper or the certificate script. */
const INSTALL = words('deb.nodesource.com get.acme.sh github.com www.duckdns.org');
/** Opened in the browser, only when somebody taps the link. */
const LINK = words(`duckduckgo.com gls-group.com help.prusa3d.com makerworld.com nodejs.org parcelsapp.com tracking.dpd.de wa.me wiki.bambulab.com
  www.amazon.de www.dhl.de www.fedex.com www.myhermes.de www.ups.com`);
/** Never contacted: examples, own names in the home network, XML namespaces, texts. */
const TEXT = words(`api.example.com gast.example.de gitlab.alpinelinux.org homeassistant.local layerholm.fritz.box layerholm.home
  layerholm.local layerholm.meinname.ddnss.de ns.adobe.com pforte.example.de pforte.invalid purl.org schemas.bambulab.com
  schemas.microsoft.com schemas.openxmlformats.org www.aiim.org www.reichelt.de www.w3.org`);
const KNOWN = new Set([...APP, ...INSTALL, ...LINK, ...TEXT]);
/** Host names written without a scheme that are no target: parsers, redaction of DynDNS names, discovery headers, help pages. */
const BARE_NAMES = words(`sunlu.com notebooksbilliger.de ddnss.de ddnss.org duckdns.org dyndns.org dyndns.com dyndns-home.com dyndns-server.com
  no-ip.org no-ip.com myfritz.net selfhost.de ddns.net dynv6.net hopto.org spdns.de dnshome.de dyn.com synology.me myds.me freeddns.org zapto.org
  devmodel.bambu.com devname.bambu.com devconnect.bambu.com devsignal.bambu.com wiki.bambulab.com help.prusa3d.com wiki.creality.com
  support.raise3d.com docs.vorondesign.com shelly-136-eu.shelly.cloud`);

/** Files (outside the browser folders) that open a connection or load packages. */
const CONNECTING = words(`homeassistant/layerholm/Dockerfile layerholm/Dockerfile layerholm/docker-licenses.sh
  layerholm/gateway/layerholm-gateway.service layerholm/gateway/lib/clamd.js layerholm/helper/update-helper.sh layerholm/https-setup.sh
  layerholm/install.sh layerholm/lib/ai/llm.js layerholm/lib/backup/virus-scan.js layerholm/lib/bot/bot-telegram.js
  layerholm/lib/camera/extra-camera.js layerholm/lib/core/interface.js layerholm/lib/core/update-check.js layerholm/lib/core/update-helper.js
  layerholm/lib/core/update-prompt.js layerholm/lib/http/https-server.js layerholm/lib/http/tls-broker.js layerholm/lib/http/ws-frame.js layerholm/lib/inventory/filament-db.js
  layerholm/lib/inventory/prices.js layerholm/lib/inventory/shop-search.js layerholm/lib/inventory/stock-humidity.js
  layerholm/lib/labels/label-printer.js layerholm/lib/labels/spooltags.js layerholm/lib/mail/mail.js layerholm/lib/mail/notify.js
  layerholm/lib/power/homeassistant.js layerholm/lib/power/power-scan.js layerholm/lib/power/power-strips-search.js
  layerholm/lib/power/printer-sensors.js layerholm/lib/power/pv.js layerholm/lib/power/tariff.js
  layerholm/lib/printers/adapters/camera-live.js layerholm/lib/printers/adapters/common.js layerholm/lib/printers/adapters/creality.js
  layerholm/lib/printers/adapters/elegoo.js layerholm/lib/printers/adapters/flashforge.js
  layerholm/lib/printers/adapters/moonraker.js layerholm/lib/printers/adapters/octoprint.js layerholm/lib/printers/adapters/prusalink.js
  layerholm/lib/printers/adapters/raise3d.js layerholm/lib/printers/bambu.js layerholm/lib/printers/discover.js layerholm/lib/printers/ftps.js
  layerholm/lib/printers/hms-texts.js layerholm/lib/printers/print-send.js layerholm/lib/printers/printer-address.js
  layerholm/lib/printers/printer-relocate.js
  layerholm/lib/util/import-helpers.js layerholm/lib/util/util.js
  layerholm/start-windows.ps1 layerholm/uninstall-windows.ps1 tools/proxmox/proxmox-install.sh tools/windows/layerholm.iss
  tools/windows/rollback-windows.ps1 tools/windows/setup-check.ps1 tools/windows/setup-check-helper.ps1 tools/windows/setup-check-https.ps1
  tools/windows/setup-code-windows.ps1
  tools/windows/update-helper/download.mjs tools/windows/update-helper/helper.mjs tools/windows/update-helper/install.mjs`);

const COMMENT = /^\s*(\/\/|#|\*|\/\*|;)/;
const URL_HOST = /(?:https?|wss?|ftps?|mqtts?):\/\/([a-z0-9.-]+\.[a-z]{2,})(?![\w-])/gi;
const BARE_HOST = /['"`]((?:[a-z0-9-]+\.)+(?:com|net|org|io|de|sh|cloud|app|me))['"`/]/g;
const OPENS = new RegExp([String.raw`\bfetch\(`, String.raw`https?\.(request|get)\(`, String.raw`\b(net|tls)\.(connect|createConnection)\(`,
  String.raw`createSocket\(`, String.raw`dns(Cb|\.promises)?\.(lookup|resolve\w*)\(`, String.raw`new WebSocket`,
  String.raw`\b(curl|wget) `, String.raw`apt-get (\S+ )*(install|update)`, 'apk add', 'pveam', 'winget ', 'Invoke-(WebRequest|RestMethod)',
  'freshclam'].join('|'));

/** What one source text names and does. @param {string} text */
function scan(text) {
  const code = text.split('\n').filter((line) => !COMMENT.test(line));
  return {
    hosts: code.flatMap((line) => [...line.matchAll(URL_HOST)].map((m) => m[1].toLowerCase())),
    bare: code.flatMap((line) => [...line.matchAll(BARE_HOST)].map((m) => m[1])),
    opens: code.some((line) => OPENS.test(line)),
  };
}
/** Source files under a folder, relative to the repository. @param {string} dir @returns {string[]} */
const sources = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
  const rel = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sources(rel);
  return SOURCE.test(entry.name) ? [rel] : [];
});
const FOUND = SCANNED.flatMap(sources).map((file) => ({ file, ...scan(fs.readFileSync(path.join(ROOT, file), 'utf8')) }));
/** "name (file)" for every name that is not listed. @param {'hosts'|'bare'} kind @param {Set<string>} listed */
const unknown = (kind, listed) => FOUND.flatMap((f) => f[kind].filter((name) => !listed.has(name)).map((name) => `${name} (${f.file})`));

test('the scan itself reports a new target and a new connection', () => {
  const found = scan("const r = await fetch('https://telemetry.new-vendor.com/v1');\nconst HOST = 'stats.new-vendor.io';\n// https://comment.org");
  assert.deepEqual(found, { hosts: ['telemetry.new-vendor.com'], bare: ['stats.new-vendor.io'], opens: true });
});

test('every address the source names is listed', () => {
  assert.deepEqual(unknown('hosts', KNOWN), []);
  assert.deepEqual(unknown('bare', new Set([...KNOWN, ...BARE_NAMES])), []);
});

test('no listed address is left over', () => {
  const named = new Set(FOUND.flatMap((f) => [...f.hosts, ...f.bare]));
  assert.deepEqual([...KNOWN, ...BARE_NAMES].filter((name) => !named.has(name)), []);
});

test('only the listed files open connections (the browser pages may only reach their own server)', () => {
  const opening = FOUND.filter((f) => f.opens && !/\/public\//.test(f.file)).map((f) => f.file);
  assert.deepEqual(opening.sort(), [...CONNECTING].sort());
});

test('the browser is held to its own server', () => {
  for (const file of ['layerholm/lib/http/request-security.js', 'layerholm/gateway/lib/guest-api.js']) {
    assert.match(fs.readFileSync(path.join(ROOT, file), 'utf8'), /"connect-src 'self'"/, file);
  }
});

test('every address the app contacts is named in the record of processing', () => {
  const record = fs.readFileSync(path.join(ROOT, 'docs/legal/PROCESSING-RECORD.md'), 'utf8');
  const named = { 'api.anthropic.com': 'Cloud-KI', 'api.openai.com': 'Cloud-KI', 'api.telegram.org': 'Telegram', 'current.cvd.clamav.net': 'ClamAV',
    'html.duckduckgo.com': 'DuckDuckGo', 'ntfy.sh': 'ntfy' };
  assert.deepEqual(APP.filter((host) => !record.includes(named[host] || host)), []);
});
