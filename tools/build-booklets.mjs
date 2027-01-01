// Builds the booklets of the guide (quick start, manual, installation and setup, introduction) from Markdown and, with --pdf, as PDF.
// The sources are Markdown files that are also readable on GitHub:
//   docs/quickstart.md     the first half hour on four pages ("quick start")
//   docs/handbook.md       operation ("manual")
//   docs/setup.md          "Installation and setup"
//   docs/introduction.md   "Layerholm introduced" (nine pages to pass on)
// booklets/soldering-plan.html is printed to scale/soldering-plan.pdf.
// The script turns them into HTML with tools/markdown.mjs and puts them into the templates booklets/template-booklet.html and
// booklets/template-introduction.html (style and page layout). It renews the table of contents: in the Markdown file as a
// list between <!--TOC--> and <!--/TOC-->, in the booklet with page numbers. Images are in booklets/images/ (made by tools/guide-images.mjs).
// The HTML booklets (booklets/Layerholm-*.html) and the PDFs in booklets/ are build results and are not in Git; Git only holds
// the copies `layerholm/public/{schnellstart,handbuch,einrichtung,vorstellung}.pdf` that ship with the app.
// Private and optional: booklets/migration-content.html (finished HTML) becomes Layerholm-Umstieg.html.
//
// Usage: node tools/build-booklets.mjs          (HTML only, renew the Markdown table of contents)
//        node tools/build-booklets.mjs --pdf    (also PDFs with headless Chrome in booklets/ and copies to layerholm/public/)
// Environment: CHROME=<path to Chrome/Chromium>; without it tools/find-chrome.mjs searches itself (Windows, macOS, Linux)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromePath } from './find-chrome.mjs';
import { headings, renderMarkdown } from './markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = path.join(ROOT, 'booklets');
const PUBLIC = path.join(ROOT, 'layerholm', 'public');
const TOC_BLOCK = /<!--TOC-->[\s\S]*?<!--\/TOC-->/;
/** Headings that go into the table of contents: "4. Title" and "Anhang. Title" (the German word is the visible heading of the appendix) */
const CHAPTER = /^(\d+|Anhang)\.\s/;

/** The booklets from Markdown: source in docs/, result in booklets/, template, <title>, id of the first chapter in the style */
const BOOKS = [
  { source: 'quickstart.md', target: 'Layerholm-Schnellstart.html', template: 'template-booklet.html', title: 'Layerholm, Schnellstart', first: 's1', plain: true },
  { source: 'handbook.md', target: 'Layerholm-Handbuch.html', template: 'template-booklet.html', title: 'Layerholm, Handbuch', first: 'k1' },
  { source: 'setup.md', target: 'Layerholm-Einrichtung.html', template: 'template-booklet.html', title: 'Layerholm – Installation und Einrichtung', first: 'e1' },
  { source: 'introduction.md', target: 'Layerholm-Vorstellung.html', template: 'template-introduction.html', title: 'Layerholm vorgestellt', first: '' },
];

/**
 * Read a file, line endings made equal.
 * @param {string} file
 * @returns {string}
 */
function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

/**
 * Heading without markup and without the "for advanced users" mark.
 * @param {string} text
 * @returns {string}
 */
function plainTitle(text) {
  return text.replace(/<span class="adv">[\s\S]*?<\/span>/g, '').replace(/<[^>]+>/g, '').trim();
}

/**
 * Renew the table of contents in the Markdown file: a list with links to the headings (same anchors as on GitHub).
 * @param {string} md
 * @returns {string}
 */
export function withMarkdownToc(md) {
  const lines = headings(md).filter((h) => h.level === 2 && CHAPTER.test(h.text)).map((h) => `- [${plainTitle(h.text)}](#${h.anchor})`);
  return md.replace(TOC_BLOCK, `<!--TOC-->\n${lines.join('\n')}\n<!--/TOC-->`);
}

/**
 * Write the table of contents of the booklet from the chapter headings into the placeholder <!--TOC-->...<!--/TOC-->.
 * @param {string} html
 * @returns {string}
 */
function withContent(html) {
  const entries = [];
  // per section (up to the next <section) the first chapter heading
  const starts = [...html.matchAll(/<section class="kap[^"]*" id="([^"]+)"[^>]*>/g)];
  starts.forEach((m, i) => {
    const part = html.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : html.length);
    const h = /<h2[^>]*><span class="nr">([^<]*)<\/span>([\s\S]*?)<\/h2>/.exec(part);
    if (!h) return;
    entries.push(`<a href="#${m[1]}"><span class="n">${h[1]}</span>${plainTitle(h[2])}</a>`);
  });
  return html.replace(/<!--TOC-->[\s\S]*?(<!--\/TOC-->|(?=<\/div>))/, `<!--TOC-->\n    ${entries.join('\n    ')}\n  <!--/TOC-->`);
}

/**
 * HTML content of a booklet from its Markdown: table of contents as placeholder, image paths relative to booklets/.
 * @param {string} md
 * @returns {string}
 */
export function bookBody(md) {
  const html = renderMarkdown(md.replace(TOC_BLOCK, '<div class="toc"><!--TOC--></div>'));
  return html.replace(/(src|href)="\.\.\/booklets\//g, '$1="');
}

/**
 * Build one booklet: renew the Markdown table of contents, set the HTML, put it into the template.
 * @param {{ source: string, target: string, template: string, title: string, first: string, plain?: boolean }} book
 */
function buildBook(book) {
  const file = path.join(ROOT, 'docs', book.source);
  const md = withMarkdownToc(read(file));
  if (md !== read(file)) fs.writeFileSync(file, md);
  let template = read(path.join(A, book.template));
  if (book.first && book.first !== 'k1') template = template.replace(/section\.kap#k1\b/g, `section.kap#${book.first}`);
  const page = template.replace('{{TITLE}}', book.title).replace('{{BODY}}', () => withContent(bookBody(md)).replace(/\s+$/, ''));
  // a booklet without a cover page has the same margins on page 1 as on the others
  fs.writeFileSync(path.join(A, book.target), book.plain ? page.replace('@page :first { margin: 0; }', '') : page);
  console.log(`${book.target} written from docs/${book.source}`);
}

/**
 * Build the private booklet from finished HTML (booklets/migration-content.html) when the file is there.
 */
function buildPrivate() {
  const source = path.join(A, 'migration-content.html');
  if (!fs.existsSync(source)) return;
  const content = read(source).replace(/^\s*<!--[\s\S]*?-->\n/, '');
  const template = read(path.join(A, 'template-booklet.html')).replace(/section\.kap#k1\b/g, 'section.kap#e1');
  const page = withContent(template.replace('{{TITLE}}', 'Layerholm – Umstieg').replace('{{BODY}}', () => content.replace(/\s+$/, '')));
  // without a cover page: first page with the same margins as the others
  fs.writeFileSync(path.join(A, 'Layerholm-Umstieg.html'), page.replace('@page :first { margin: 0; }', ''));
  console.log('Layerholm-Umstieg.html written');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  BOOKS.forEach(buildBook);
  buildPrivate();
}

// ---------- PDFs ----------

/**
 * PDF content without the values that change with every print (creation time, change time, id).
 * @param {Buffer} pdf
 * @returns {string}
 */
export function pdfWithoutStamps(pdf) {
  return pdf.toString('latin1').replace(/\/(CreationDate|ModDate)\s*\([^)]*\)/g, '').replace(/\/ID\s*\[[^\]]*\]/g, '');
}

/**
 * Copy the built PDF to layerholm/public/, but only when more than the time stamps changed.
 * So `git status` stays clean after a build without a text change.
 * @param {string} built
 * @param {string} copy
 */
function copyUnlessSame(built, copy) {
  const same = fs.existsSync(copy) && pdfWithoutStamps(fs.readFileSync(built)) === pdfWithoutStamps(fs.readFileSync(copy));
  if (!same) fs.copyFileSync(built, copy);
  console.log(`  ${path.basename(copy)}: ${same ? 'unchanged, copy stays' : 'renewed'}`);
}

// Printing goes through the DevTools protocol of Chrome (Page.printToPDF): so there are page numbers in the footer. Then
// the script reads from the PDF on which page each chapter starts (named destinations = chapter ids), writes the pages into the
// table of contents and prints a second time.

/**
 * Read the page of each destination (chapter id) from a PDF made by Chrome.
 * @param {string} file
 * @returns {Record<string, number>}
 */
function pagesOfTargets(file) {
  const b = fs.readFileSync(file, 'latin1');
  /** Text of an object (uncompressed dictionary). @param {string} n */
  const obj = (n) => { const m = new RegExp(`(^|\\n)${n} 0 obj`).exec(b); if (!m) return ''; return b.slice(m.index, b.indexOf('endobj', m.index)); };
  const catalog = obj((/\/Root (\d+) 0 R/.exec(b) || [])[1]);
  const pages = [];
  /** Walk the page tree in order. @param {string} n */
  const run = (n) => {
    const o = obj(n);
    if (/\/Type\s*\/Pages/.test(o)) for (const [, k] of ((/\/Kids\s*\[([^\]]*)\]/.exec(o) || [])[1] || '').matchAll(/(\d+) 0 R/g)) run(k);
    else pages.push(n);
  };
  run((/\/Pages (\d+) 0 R/.exec(catalog) || [])[1]);
  const targets = obj((/\/Dests (\d+) 0 R/.exec(catalog) || [])[1]);
  /** @type {Record<string, number>} */
  const out = {};
  for (const [, id, p] of targets.matchAll(/\/([\w-]+) \[(\d+) 0 R/g)) out[id] = pages.indexOf(p) + 1;
  return out;
}

const FOOT = '<div style="width:100%;font:8px Segoe UI,Arial,sans-serif;color:#8a949a;text-align:center;padding-bottom:3mm"><span class="pageNumber"></span></div>';
const LOAD_WAIT_MS = 4000; // time for the images of a booklet to load

/**
 * Open a tab and return the printer for an HTML file.
 * @param {(method: string, params?: object, sessionId?: string) => Promise<any>} cdp
 * @returns {Promise<(html: string, pdf: string, pageCount: boolean) => Promise<void>>}
 */
async function openPrinter(cdp) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  await cdp('Page.enable', {}, sessionId);
  return async (html, pdf, pageCount) => {
    await cdp('Page.navigate', { url: pathToFileURL(html).href }, sessionId);
    await new Promise((r) => setTimeout(r, LOAD_WAIT_MS));
    const { data } = await cdp('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: pageCount,
      headerTemplate: '<div></div>', footerTemplate: pageCount ? FOOT : '<div></div>', generateDocumentOutline: true, generateTaggedPDF: false }, sessionId);
    fs.writeFileSync(pdf, Buffer.from(data, 'base64'));
  };
}

/**
 * Write the page numbers into the table of contents and print a second time.
 * @param {(html: string, pdf: string, pageCount: boolean) => Promise<void>} prints
 * @param {string} name
 * @returns {Promise<void>}
 */
async function numberContents(prints, name) {
  const html = path.join(A, `${name}.html`), pdf = path.join(A, `${name}.pdf`);
  const pages = pagesOfTargets(pdf);
  const entry = /(<a href="#([\w-]+)"><span class="n">[^<]*<\/span>[^<]*?)(?:<span class="s">\d*<\/span>)?<\/a>/g;
  const numbered = fs.readFileSync(html, 'utf8').replace(entry, (m, a, id) => (pages[id] ? `${a}<span class="s">${pages[id]}</span></a>` : `${a}</a>`));
  fs.writeFileSync(html, numbered);
  await prints(html, pdf, true);
  const after = pagesOfTargets(pdf);
  const deviating = Object.keys(pages).filter((k) => pages[k] !== after[k]);
  if (deviating.length) console.warn(`  ! ${name}: pages have moved (${deviating.join(', ')}), run the script once more`);
}

/**
 * Print one booklet and copy it to the folder the app serves.
 * @param {(html: string, pdf: string, pageCount: boolean) => Promise<void>} prints
 * @param {[string, string | null, boolean]} booklet name, file name in the app, with page numbers
 * @returns {Promise<void>}
 */
async function printBooklet(prints, [name, copy, pageCount]) {
  const html = path.join(A, `${name}.html`), pdf = path.join(A, `${name}.pdf`);
  if (!fs.existsSync(html)) return;
  await prints(html, pdf, pageCount);
  if (pageCount) await numberContents(prints, name);
  const pdfPages = (fs.readFileSync(pdf, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  console.log(`${name}.pdf: ${pdfPages} pages, ${(fs.statSync(pdf).size / 1048576).toFixed(1)} MB`);
  if (copy) copyUnlessSame(pdf, path.join(PUBLIC, copy));
}

/**
 * Print all booklets and the soldering plan of the scale.
 * @param {(method: string, params?: object, sessionId?: string) => Promise<any>} cdp
 * @returns {Promise<void>}
 */
async function printAll(cdp) {
  const prints = await openPrinter(cdp);
  /** @type {[string, string | null, boolean][]} */
  const booklets = [['Layerholm-Schnellstart', 'schnellstart.pdf', true], ['Layerholm-Vorstellung', 'vorstellung.pdf', false], ['Layerholm-Einrichtung', 'einrichtung.pdf', true],
    ['Layerholm-Handbuch', 'handbuch.pdf', true], ['Layerholm-Umstieg', null, true]];
  const only = process.argv.slice(process.argv.indexOf('--pdf') + 1); // "--pdf einrichtung.pdf": this one only
  if (only.length) { for (const booklet of booklets.filter((b) => only.includes(String(b[1])))) await printBooklet(prints, booklet); return; }
  for (const booklet of booklets) await printBooklet(prints, booklet);
  // the soldering plan has its own hand-written HTML source and goes to scale/
  const plan = path.join(A, 'soldering-plan.pdf');
  await prints(path.join(A, 'soldering-plan.html'), plan, true);
  copyUnlessSame(plan, path.join(ROOT, 'scale', 'soldering-plan.pdf'));
}

if (process.argv.includes('--pdf')) {
  const { withBrowser } = await import('./pdf-browser.mjs');
  await withBrowser(chromePath(), printAll);
}
