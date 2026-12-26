// Spool size 250 g: the server accepts it for spools, empty-spool weights and remainders, and the quick pick in the form
// (browser) offers it, in the same list as the empty spools.
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { ok, startServer, client, APP } from './helpers.mjs';

const app = await startServer();
const call = client(app.H, { strictMode: true });
/** Load a UI script in an empty environment. @param {string} file @returns {any} Environment */
function load(file) {
  const MutationObserver = class { observe = Function.prototype; };
  const target = { addEventListener: Function.prototype };
  const ctx = vm.createContext({ document: target, window: target, MutationObserver, $: () => ({}), $$: () => [] });
  vm.runInContext(fs.readFileSync(`${APP}/public/${file}`, 'utf8'), ctx);
  return ctx;
}
try {
  const forms = load('forms.js');
  const choices = vm.runInContext('FORM_WEIGHT_CHOICES', forms);
  ok(choices.includes(250), `Schnellauswahl im Formular bietet 250 g an (${choices.join(', ')})`);
  const chips = vm.runInContext('formWeightChips(250)', forms);
  ok(/data-wset="250"/.test(chips) && /class="chip on"[^>]*data-wset="250"/.test(chips), 'Chip 250 g ist wählbar und wird als gewählt erkannt');
  const empty = fs.readFileSync(`${APP}/public/empty-spools.js`, 'utf8').match(/EMPTY_SPOOL_SIZES_G = \[([^\]]+)\]/)[1].split(',').map(Number);
  // source guard: contract of two pages. The sizes of the empty spools are read from empty-spools.js; the form list is run
  ok(empty.every((g) => choices.includes(g)), `Formular und Leerspulen bieten dieselben Größen an (${empty.join(', ')})`);

  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const spool = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 250, price: 6, status: 'new' });
  const back = (await call('GET', 'spools')).find((s) => s.id === spool.id);
  ok(back.weight_g === 250, `Rolle mit 250 g gespeichert (${back.weight_g})`);
  ok((await call('PUT', 'spool_tare', { items: [{ manufacturer: 'Sunlu', weight_g: 250, grams: 70 }] })).length > 0, 'Leerspulen-Gewicht für 250 g wird angenommen');
  const tare = (await call('GET', 'spool_tare')).find((t) => t.manufacturer === 'Sunlu' && t.weight_g === 250);
  ok(tare && tare.grams === 70, `Leerspule 250 g steht in der Liste (${JSON.stringify(tare)})`);
  await call('PUT', `spools/${spool.id}`, { status: 'opened', remaining_g: 180 });
  ok((await call('GET', 'spools')).find((s) => s.id === spool.id).remaining_g === 180, 'Rest einer 250-g-Rolle lässt sich setzen');
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
} finally {
  await app.stop();
}
