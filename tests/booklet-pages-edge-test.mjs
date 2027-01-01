// The booklet "Layerholm vorgestellt" has pages of a fixed size: nothing on a page may run into its footer line. Measured in Edge (headless) as
// it is printed, built from the template and the text in the repository. Without Edge: SKIPPED.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import './offline.mjs';
import { bookBody } from '../tools/build-booklets.mjs';
import { ok, tempDir, TESTS } from './helpers.mjs';
import { requireEdge } from './edge-page.mjs';
import { edgeBegin, edgeOpen, edgeStop } from './edge-cdp.mjs';

requireEdge();
const { start, edge } = await edgeBegin('edge-booklet-');
try {
  await edge.dispatch('Emulation.setEmulatedMedia', { media: 'print' });
  const books = path.join(TESTS, '..', 'booklets'), file = path.join(tempDir('lh-booklet-pages-'), 'introduction.html');
  const text = fs.readFileSync(path.join(TESTS, '..', 'docs', 'introduction.md'), 'utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(file, fs.readFileSync(path.join(books, 'template-introduction.html'), 'utf8')
    .replace('<head>', `<head><base href="${pathToFileURL(books)}/">`).replace('{{BODY}}', () => bookBody(text)));
  await edgeOpen(edge, pathToFileURL(file).href, "document.readyState === 'complete' && [...document.images].every((i) => i.complete && i.naturalWidth)");
  const pages = await edge.evalInPage(`[...document.querySelectorAll('.page')].filter((p) => p.querySelector(':scope > .fuss')).map((p) => {
    const line = p.querySelector(':scope > .fuss').getBoundingClientRect().top;
    const low = Math.max(...[...p.children].filter((c) => !c.matches('.fuss')).map((c) => c.getBoundingClientRect().bottom));
    return { id: p.id, free: Math.round(line - low) }; })`);
  ok(pages.length >= 7, `${pages.length} pages with a footer measured`);
  for (const p of pages) ok(p.free >= 0, `${p.id}: ${p.free} px between the last box and the footer`);
} finally { edge.closeEdge(); await edgeStop(start); }
