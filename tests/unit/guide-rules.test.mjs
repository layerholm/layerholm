// Guides, add-on texts and script output agree (check run 17, p17h): outside access, chapter references, Node version,
// first installation of the add-on, the gateway hint for Home Assistant.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/** File of the repository as text with LF. @param {string} file @returns {string} */
/** Text of a file of the repository. @param {string} file @returns {string} */
const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** Text between a heading and the next one of the same level. @param {string} md @param {string} heading @returns {string} */
/** One section of a guide, up to the next heading of its level. @param {string} md @param {string} heading @returns {string} */
const section = (md, heading) => md.slice(md.indexOf(`\n${heading}`) + 1).split(`\n${heading.split(' ')[0]} `)[0];

const INSTALL = read('layerholm/INSTALLATION.md');
const OPERATION = read('layerholm/OPERATION.md');

// source guard: guides, add-on texts and script output are the thing checked here
test('add-on and Docker: from outside only through a VPN, no guide tells to forward a port of the app', () => {
  for (const file of ['docs/setup.md', 'homeassistant/layerholm/config.yaml', 'homeassistant/layerholm/DOCS.md', 'layerholm/Caddyfile.example',
    'layerholm/docker-compose.https.yml', 'layerholm/docker-compose.yml', 'README.md', 'layerholm/INSTALLATION.md', 'layerholm/OPERATION.md']) {
    assert.doesNotMatch(read(file), /443 \u2192 8443|Port 8443, weiterleiten|Home Assistant, Windows<\/td>/, file);
    assert.doesNotMatch(read(file), /Reverse-Proxy mit HTTPS(\*\*)? (\(z\. B\.|erreich|an die App)/, file);
    assert.doesNotMatch(read(file), /From outside only through a reverse proxy|Go from outside only through/, file);
    assert.doesNotMatch(read(file), /oder über einen Reverse-Proxy mit HTTPS\.|Von außen gehst du nur über/, file);
  }
  assert.match(read('homeassistant/layerholm/config.yaml'), /8443\/tcp: .*Heimnetz, nie ins Internet/);
  for (const file of ['docs/setup.md', 'layerholm/public/help-data.js', 'layerholm/public/help-faq-2.js', 'layerholm/public/auth-ui.js']) {
    assert.match(read(file), /nur (per )?VPN/, file);
  }
});

// source guard: guides, add-on texts and script output are the thing checked here
test('proxmox script: the named section of INSTALLATION.md exists', () => {
  const named = read('tools/proxmox/proxmox-install.sh').match(/INSTALLATION\.md, Abschnitt „([^“]+)“/);
  assert.ok(named, 'reference present');
  assert.ok(INSTALL.includes(`\n## ${named[1]}\n`), named[1]);
});

// source guard: guides, add-on texts and script output are the thing checked here
test('Node version: guides and the Windows start script ask for what package.json asks for', () => {
  const major = JSON.parse(read('layerholm/package.json')).engines.node.match(/\d+/)[0];
  assert.ok(read('layerholm/start-windows.ps1').includes(`$minNode = [version]'${major}.0.0'`));
  for (const file of ['layerholm/start-windows.ps1', 'docs/setup.md', 'layerholm/INSTALLATION.md', 'layerholm/OPERATION.md', 'README.md']) {
    assert.doesNotMatch(read(file), /22\.13|Node(\.js)?( ab)?( Version)? 22/, file);
  }
});

// source guard: guides, add-on texts and script output are the thing checked here
test('OPERATION.md: the paragraph about the settings file stands before the section on the data folder', () => {
  const share = section(OPERATION, '## Freigabe');
  assert.ok(share.indexOf('Die Datei ist nur für root') < share.indexOf('### Datenordner oder Port ändern'));
});

// source guard: guides, add-on texts and script output are the thing checked here
test('add-on DOCS: the first installation from the package is described', () => {
  const install = section(read('homeassistant/layerholm/DOCS.md'), '## Installieren');
  for (const word of ['Samba', 'addons', 'Lokale Add-ons', '**Installieren**']) assert.ok(install.includes(word), word);
});

// source guard: guides, add-on texts and script output are the thing checked here
test('gateway hint for Home Assistant names the proxy option and asks for port 3100 only with a proxy elsewhere', () => {
  const hint = read('layerholm/public/gateway-guests.js').match(/'Home Assistant': \[[\s\S]*?\],\n/)[0];
  assert.match(hint, /guest_proxy/);
  assert.match(hint, /nur frei, wenn/);
});
