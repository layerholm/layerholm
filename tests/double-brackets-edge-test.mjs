// A field label never shows two bracket pairs in a row: where the label ends with one, the explanation stands under the field.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
const DOUBLED = `((html) => { const box = document.createElement('div'); box.innerHTML = html;
  return [...box.querySelectorAll('.field')].map((f) => (f.querySelector('.field-name') || f).textContent.replace(/\\s+/g, ' ').trim()).filter((t) => /\\) ?\\(/.test(t)); })`;

await edgeSession('edge-brackets-', S, call, async (page) => {
  await page.open('#stock', APP_STARTED);
  const forms = await page.inPage(`${DOUBLED}(Object.values(FIELDS).flat().filter((f) => f.type !== 'toolslot').map((f) => formFieldHtml(f, '')).join(''))`);
  ok(forms.length === 0, `form windows: ${forms.join(' | ') || 'no doubled brackets'}`);
  const product = await page.inPage(`${DOUBLED}(proddProductHtml(null, []))`);
  ok(product.length === 0, `product window: ${product.join(' | ') || 'no doubled brackets'}`);
});
