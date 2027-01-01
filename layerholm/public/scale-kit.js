'use strict';
/* Layerholm – build your own scale (build-your-own-scale page): introduction, build guide with parts list and the files to download
   (printed parts as 3MF and STL, soldering plan, firmware). The texts come from scale/BUILD.md and scale/README.md; the page shows them
   with its own small Markdown reader that escapes everything (no HTML from the file). Files only from the server's fixed list (GET scale-kit). */
// Prefix: scaleKit – global names in this file are called scaleKit… or SCALE_KIT_… (tools/global-names.mjs checks this)

/**
 * Entry from GET scale-kit
 * @typedef {{ id: string, name: string, group: string, inline: boolean, size: number }} ScaleKitItem
 */
/** Address of the source files if this installation does not bring them (e.g. Docker build from the clone) */
const SCALE_KIT_REPO_URL = 'https://github.com/layerholm/layerholm/tree/main/scale';
const SCALE_KIT_KB = 1024;
const SCALE_KIT_MB = SCALE_KIT_KB * SCALE_KIT_KB;
/** Printed parts: start of the identifier, display name and what it is */
const SCALE_KIT_PARTS = [['body', 'Korpus', 'Gehäuse mit Boden und Wänden'], ['bezel', 'Displayblende', 'hält das Display'],
  ['plate', 'Teller', 'trägt die Rolle'], ['ring', 'Abdeckring', 'schließt die Ecken vorn']];
/** Sections of the build guide in the order you need them: [heading in BUILD.md, title on the page] */
const SCALE_KIT_SECTIONS = [['Druckteile', 'Druckteile und Einstellungen'], ['Elektronik', 'Stückliste: Elektronik und Werkzeug'],
  ['Schrauben und Kleinteile', 'Stückliste: Schrauben und Kleinteile'], ['Zusammenbau', 'Bauschritte'], ['Prüfwerte', 'Prüfwerte'],
  ['Firmware und App', 'Firmware und App']];

/**
 * Text of a line with **bold**, *italics*, `code` and https links. Everything is escaped first, only then the characters for bold, code and links
 * are inserted; links count only with https:// (others and references to files in the folder stay plain text).
 * @param {string} text line from the Markdown file
 * @returns {string} HTML
 */
function scaleKitInline(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s("„])\*([^*\s](?:[^*]*[^*\s])?)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)"]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
}

/**
 * Cells of a table row.
 * @param {string} row line such as | a | b |
 * @returns {string[]} cell texts
 */
function scaleKitCells(row) { return row.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()); }

/**
 * Table from Markdown lines (header, separator line, rows).
 * @param {string[]} rows lines that start with |
 * @returns {string} HTML
 */
function scaleKitTable(rows) {
  const [head, , ...body] = rows;
  return `<div class="tbl-wrap"><table class="tbl sk-tbl"><thead><tr>${scaleKitCells(head).map((c) => `<th>${scaleKitInline(c)}</th>`).join('')}</tr></thead><tbody>${
    body.map((r) => `<tr>${scaleKitCells(r).map((c) => `<td>${scaleKitInline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

/**
 * First line from i on to which the test no longer applies.
 * @param {string[]} lines all lines
 * @param {number} i Startzeile
 * @param {(line: string) => boolean} test condition for lines of the block
 * @returns {number} number of the line after it
 */
function scaleKitRun(lines, i, test) {
  let j = i;
  while (j < lines.length && test(lines[j])) j += 1;
  return j;
}

/**
 * Block from line i: table, list, quote, code block or paragraph.
 * @param {string[]} lines all lines
 * @param {number} i Startzeile
 * @returns {{ html: string, next: number }} HTML and the line after it
 */
function scaleKitBlock(lines, i) {
  const line = lines[i];
  if (/^\|/.test(line)) { const j = scaleKitRun(lines, i, (l) => /^\|/.test(l)); return { html: scaleKitTable(lines.slice(i, j)), next: j }; }
  if (/^```/.test(line)) {
    let j = i + 1; while (j < lines.length && !/^```/.test(lines[j])) j += 1;
    return { html: `<pre class="sk-code">${esc(lines.slice(i + 1, j).join('\n'))}</pre>`, next: j + 1 };
  }
  const ordered = /^\d+\. /.test(line), bullet = /^- /.test(line);
  if (ordered || bullet) {
    const re = ordered ? /^\d+\. / : /^- /, j = scaleKitRun(lines, i, (l) => re.test(l));
    const tag = ordered ? 'ol' : 'ul';
    return { html: `<${tag} class="sk-list">${lines.slice(i, j).map((l) => `<li>${scaleKitInline(l.replace(re, ''))}</li>`).join('')}</${tag}>`, next: j };
  }
  if (/^> /.test(line)) {
    const j = scaleKitRun(lines, i, (l) => /^> /.test(l));
    return { html: `<p class="sk-note">${scaleKitInline(lines.slice(i, j).map((l) => l.slice(2)).join(' '))}</p>`, next: j };
  }
  const j = scaleKitRun(lines, i, (l) => l.trim() && !/^(\||```|> |- |\d+\. |#)/.test(l));
  return { html: `<p class="small sk-p">${scaleKitInline(lines.slice(i, Math.max(j, i + 1)).join(' '))}</p>`, next: Math.max(j, i + 1) };
}

/**
 * Markdown (paragraphs, lists, tables, quotes, code blocks, headings from ###) as HTML. Everything read in is escaped.
 * @param {string} md text
 * @returns {string} HTML
 */
function scaleKitMarkdown(md) {
  const lines = String(md).split(/\r?\n/);
  let html = '', i = 0;
  while (i < lines.length) {
    if (!lines[i].trim()) { i += 1; continue; }
    const heading = lines[i].match(/^###+ (.*)/);
    if (heading) { html += `<h4 class="sk-h">${scaleKitInline(heading[1])}</h4>`; i += 1; continue; }
    if (/^#{1,2} /.test(lines[i])) { i += 1; continue; } // headings of levels 1 and 2 are set by the page itself
    const block = scaleKitBlock(lines, i);
    html += block.html; i = block.next;
  }
  return html;
}

/**
 * Section of a Markdown file: the text under "## <heading>" up to the next "## " heading.
 * @param {string} md file
 * @param {string} heading heading without "## "
 * @returns {string} text of the section (empty if it does not exist)
 */
function scaleKitSection(md, heading) {
  const lines = String(md).split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `## ${heading}` || l.startsWith(`## ${heading} (`)); // a heading with a parenthesised suffix counts as the plain heading
  if (start < 0) return '';
  const end = lines.findIndex((l, k) => k > start && /^## /.test(l));
  return lines.slice(start + 1, end < 0 ? lines.length : end).join('\n');
}

/**
 * Introduction from README.md: everything between the first paragraph and the "browse" section (what it can do, status), without the headers.
 * @param {string} readme content of README.md
 * @returns {string} Markdown
 */
function scaleKitIntro(readme) {
  const lines = String(readme).split(/\r?\n/);
  const from = lines.findIndex((l) => /^Eine selbstgebaute/.test(l));
  const to = lines.findIndex((l) => /^## Bl/.test(l));
  return from < 0 ? '' : lines.slice(from, to < 0 ? lines.length : to).join('\n');
}

/**
 * Notes (quotes with "> ") from the start of BUILD.md, before the first section: the "unverified" status belongs before the guide.
 * @param {string} build content of BUILD.md
 * @returns {string} Markdown
 */
function scaleKitNotes(build) {
  const lines = String(build).split(/\r?\n/);
  const end = lines.findIndex((l) => /^## /.test(l));
  return lines.slice(0, end < 0 ? lines.length : end).filter((l) => /^> /.test(l)).join('\n');
}

/**
 * File size in readable form.
 * @param {number} bytes size
 * @returns {string} e.g. "240 KB"
 */
function scaleKitSize(bytes) {
  return bytes >= SCALE_KIT_MB ? `${(bytes / SCALE_KIT_MB).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / SCALE_KIT_KB))} KB`;
}

/**
 * Button to download a file.
 * @param {ScaleKitItem|undefined} item entry (if the file is missing, nothing is shown)
 * @param {string} label caption
 * @returns {string} HTML
 */
function scaleKitButton(item, label) {
  if (!item) return '';
  return `<button type="button" class="btn sm" data-skget="${esc(item.id)}" title="${esc(item.name)} (${scaleKitSize(item.size)})">${esc(label)}</button>`;
}

/**
 * Row of a file with description and button.
 * @param {ScaleKitItem|undefined} item entry
 * @param {string} title title
 * @param {string} text description
 * @param {string} [label] label of the button
 * @returns {string} HTML
 */
function scaleKitRow(item, title, text, label = 'Herunterladen') {
  if (!item) return '';
  return `<div class="item"><span class="grow"><b>${esc(title)}</b><div class="line2">${esc(text)}</div></span>${scaleKitButton(item, label)}</div>`;
}

/**
 * Entry with this ID.
 * @param {ScaleKitItem[]} items files
 * @param {string} id ID
 * @returns {ScaleKitItem|undefined}
 */
function scaleKitFind(items, id) { return items.find((i) => i.id === id); }

/**
 * Card for the files: printed parts, soldering plan, firmware.
 * @param {ScaleKitItem[]} items files this installation has
 * @returns {string} HTML
 */
function scaleKitFilesHtml(items, version) {
  const parts = SCALE_KIT_PARTS.map(([key, title, text]) => `<div class="item sk-part"><span class="grow"><b>${esc(title)}</b><div class="line2">${esc(text)}</div></span>
    <span class="sk-btns">${scaleKitButton(scaleKitFind(items, `${key}-3mf`), '3MF, druckfertig')}
    ${scaleKitButton(scaleKitFind(items, `${key}-stl`), 'STL')}</span></div>`).join('');
  const firmware = [scaleKitRow(scaleKitFind(items, 'firmware'), 'Firmware (ESPHome)', `layerholm-scale.yaml${version ? `, Version ${version}` : ''}`),
    scaleKitRow(scaleKitFind(items, 'firmware-logic'), 'Hilfsdatei der Firmware', 'scale_logic.h, liegt beim Bauen neben der YAML-Datei'),
    scaleKitRow(scaleKitFind(items, 'secrets-template'), 'Vorlage für deine Zugangsdaten', 'secrets.example.yaml')].join('');
  return `<div class="section-title"><span>Druckteile</span></div>
    <p class="muted small sk-p">3MF ist druckfertig (Lage und Einstellungen sind gesetzt). Die STL-Dateien liegen in Einbaulage, zum Beispiel für eigene Änderungen.</p>
    <div class="card">${parts}</div>
    <div class="section-title"><span>Verdrahtung und Anleitung</span></div>
    <div class="card">${scaleKitRow(scaleKitFind(items, 'soldering-plan'), 'Lötplan (PDF)', 'Verdrahtung von Display, HX711 und NFC-Leser')}
      ${scaleKitRow(scaleKitFind(items, 'build'), 'Bauanleitung als Datei', 'BUILD.md mit Kauflinks, Stückliste, Schritten und Prüfwerten')}</div>
    <div class="section-title"><span>Firmware</span></div>
    <div class="card">${firmware}</div>
    <p class="muted small sk-p">⚠ ${TERMS_UNCHECKED_SCALE_CHIP}</p>
    <p class="muted small sk-p"><b>Zugangsdaten:</b> Kopiere die Vorlage als <code>secrets.yaml</code> neben die Firmware und trage WLAN, <code>app_url</code> und den Schlüssel
      der Waage ein. Die Datei <code>secrets.yaml</code> liegt nur bei dir: Die App liefert sie nie aus, und sie gehört nicht ins Git oder in einen Anhang.</p>`;
}

/**
 * Sections of the build guide, collapsible.
 * @param {string} build content of BUILD.md
 * @returns {string} HTML
 */
function scaleKitBuildHtml(build) {
  return SCALE_KIT_SECTIONS.map(([key, title]) => {
    const text = scaleKitSection(build, key);
    return text.trim() ? `<details class="card set-grp sk-sec"><summary><span class="grow">${esc(title)}</span><span class="chev">›</span></summary>
      <div class="grp-body">${scaleKitMarkdown(text)}</div></details>` : '';
  }).join('');
}

/**
 * Images of the parts (only those that are present).
 * @param {ScaleKitItem[]} items files
 * @returns {string} HTML
 */
function scaleKitImagesHtml(items) {
  const images = items.filter((i) => i.group === 'image');
  if (!images.length) return '';
  return `<div class="sk-images">${images.map((i) => `<a href="/api/scale-kit/${esc(i.id)}?view=1" target="_blank" rel="noopener"><img src="/api/scale-kit/${esc(i.id)}?view=1" `
    + `alt="Render der Waage: ${esc(i.name.replace(/\.png$/, ''))}" loading="lazy"></a>`).join('')}</div>`;
}

/**
 * Read the text of a file from the list (signed in, same origin).
 * @param {string} id ID
 * @returns {Promise<string>} content, empty on error
 */
async function scaleKitText(id) {
  try {
    const r = await fetch(`/api/scale-kit/${id}?view=1`);
    return r.ok ? await r.text() : '';
  } catch { return ''; /* network gone: the page then shows only the buttons */ }
}

/**
 * Notice if this installation does not bring the files.
 * @returns {string} HTML
 */
function scaleKitMissingHtml() {
  return `<div class="card card-pad"><b>Die Dateien gehören nicht zu dieser Installation.</b>
    <p class="small sk-p">Die Bauanleitung und die Druckteile liegen im Repository im Ordner <code>scale/</code>. Aus dem Release-Paket, dem Home-Assistant-Add-on
    und dem Windows-Setup bekommst du sie mit der App. Hier fehlen sie, zum Beispiel, weil du aus einem Klon
    installiert hast: mit <code>install.sh</code> oder als selbst gebautes Docker-Image.</p>
    <a class="btn sm" href="${SCALE_KIT_REPO_URL}" target="_blank" rel="noopener noreferrer">Ordner scale/ im Repository öffnen</a></div>`;
}

/**
 * Download via a button: fetch the file and save it, errors as a message.
 * @param {HTMLElement} button button with data-skget
 * @returns {Promise<void>}
 */
async function scaleKitDownload(button) {
  try { toast(`${await downloadFile(`/api/scale-kit/${button.dataset.skget}`)} gespeichert`); } catch (e) { fail(e); }
}

/**
 * Group settings › build your own scale: one sentence and the way to the page. The group is always there, even with the scale switched off.
 * @returns {string} HTML
 */
function scaleKitSettingsGroupHtml() {
  const open = grpOpen('scale-kit', 'balance', 'Waage selbst bauen', 'Anleitung, Teile und Firmware'); // without need: always visible
  return `${open}<p class="muted small" data-css="margin-top:0">Du hast noch keine Waage? Hier stehen Bauanleitung, Stückliste und Kauflinks.
    Die Druckteile (3MF und STL), den Lötplan
    und die Firmware lädst du hier herunter.</p><a class="btn" href="#scale-kit">Waage selbst bauen öffnen</a>${grpClose}`;
}

/**
 * Page „Waage selbst bauen“.
 * @param {URLSearchParams|null} [query] ?g=wifi unfolds the WLAN card
 * @returns {Promise<void>}
 */
async function renderScaleKit(query) {
  routerSetTitle('Waage selbst bauen'); routerSetTopinfo('');
  let list;
  try { list = await api('GET', 'scale-kit'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  /** @type {ScaleKitItem[]} */
  const items = list.items || [];
  const [readme, build] = list.available ? await Promise.all([scaleKitText('readme'), scaleKitText('build')]) : ['', ''];
  const who = byRole('Du schaltest sie', 'Ein Admin schaltet sie');
  const note = feat('scale') ? '' : `<p class="muted small sk-p">Die Funktion Waage ist noch aus. ${who} unter Einstellungen › Funktionen ein, wenn die Waage steht.</p>`;
  view.innerHTML = `<div class="card card-pad">${scaleKitMarkdown(scaleKitIntro(readme))
    || '<p class="small sk-p">Eine selbstgebaute Waage für Filamentrollen bis 1 kg.</p>'}${note}</div>
    ${scaleWifiCardHtml(query?.get('g') === 'wifi')}
    ${list.available ? `${scaleKitFilesHtml(items, list.firmware_version)}<div class="section-title"><span>Bauanleitung</span></div>
      ${scaleKitMarkdown(scaleKitNotes(build))}${scaleKitBuildHtml(build)}
      ${scaleKitImagesHtml(items)}` : scaleKitMissingHtml()}`;
  $$('[data-skget]').forEach((b) => b.addEventListener('click', () => scaleKitDownload(b)));
  scaleWifiWire();
}
ROUTES['scale-kit'] = renderScaleKit;
