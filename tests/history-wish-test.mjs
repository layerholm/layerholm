// Print wish when recording and in the history (owner request 03.12.): a wish can consist of several prints.
// - Only accepted wishes are offered; without the print wishes feature there is no selection (can be switched off).
// - The print goes into the wish's project (where the costs per wish are kept) – a failed print too.
// - The wish counts as printed only with the wish-is-done checkbox ticked, never for a failed print.
// Runs without a server: print-form.js and prints.js in a vm environment with small stubs.
// Cross-check: before, the wish was marked printed immediately without the checkbox and the print stayed without a project.
import fs from 'node:fs';
import vm from 'node:vm';
import { APP, ok } from './helpers.mjs';
import { source, iconHtml } from './unit/browser-source.mjs';

const callLog = [];
let wishesAn = true;
/** @type {Record<string, any>} form fields by selector */
const dom = {};
const ctx = vm.createContext({ iconHtml,
  /** UI stubs: storage, state, feature switches (print wishes can be toggled) */
  store: { get: (k, d) => d, set: () => {} }, state: { printers: [] }, URLSearchParams, esc: (s) => String(s ?? ''), feat: (k) => k !== 'wishes' || wishesAn,
  /** Fakes of the formatters */
  fmtDate: (d) => d, fmtNum: (n) => String(n), fmtEur: (n) => `${n} €`, pagesFmtDur: () => '1 h', cssCol: (c) => c, pagesSolidColor: () => '#000',
  /** Server stub: records calls, returns wishes and project @param {string} m @param {string} path @param {any} [body] @returns {Promise<any>} */
  api: async (m, path, body) => {
    callLog.push([m, path, body]);
    if (path === 'wishes') return { items: [{ id: 4, title: 'Halter', status: 'accepted', user_name: 'Ben', project_id: 7 }, { id: 5, title: 'Alt', status: 'printed' }] };
    if (path === 'wishes/4/project') return { project_id: 7 };
    return {};
  },
  /** Stubs for form fields: $ and inputValue read from dom @param {string} sel @returns {any} */
  $: (sel) => dom[sel] ?? null,
  /** Value of a form field @param {string} sel @returns {string} */
  inputValue: (sel) => dom[sel]?.value ?? '',
  /** silent stubs for messages, lists and hotend selection */
  toast: () => {}, fail: () => {}, parseNum: Number, printsRender: () => {}, $$: () => [], pfHotendChoices: () => [], pfHotendChipText: () => '', salesCustCache: [],
  featSlim: () => false, dateAttrs: () => '', viewerOnly: () => false, stockRemainingInfo: () => null,
  /** stands for public/form-changes.js (own tests): everything in the window counts as changed @returns {Promise<any>} */
  formChangesCheck: async (_form, { build }) => ({ body: build(ctx.f) }),
  unpricedSpoolsHtml: () => '', UNPRICED_BOOKED: '',
  prodaBoxHtml: () => '', prodaRead: () => null,
  /** stands for public/print-grams.js (own tests): no box, no mark @returns {string} */
  printGramsBoxHtml: () => '', printGramsWireBox: () => {}, printGramsMarkHtml: () => '', printGramsMarkPill: () => '',
  /** the parts of the costs come from public/pages.js (own tests) */
  pagesCostParts: () => [],
});
for (const file of ['legacy/old-names.js', 'print-form.js', 'prints.js', 'waste.js']) vm.runInContext(fs.readFileSync(`${APP}/public/${file}`, 'utf8'), ctx);
/** Run code in the vm environment @param {string} code @returns {any} */
const d = (code) => vm.runInContext(code, ctx);
d("printsRender = () => {}"); // redrawing the list is not the subject here
d('reprintAsk = async () => {}'); // the question about lost parts has its own tests (reprint-edge-test.mjs)
d(/^const formKeptOption = [\s\S]*?;\r?\n/m.exec(source('forms.js'))[0]); // the real helper for stored values that are no longer offered
d(/^const printersShown = [\s\S]*?^};/m.exec(source('stock-basics.js'))[0]); // as loaded before these scripts
/**
 * Set the selection in the history.
 * @param {string} wish selected wish ('' = none)
 * @param {boolean} done wish-is-done checkbox
 * @returns {void}
 */
const choose = (wish, done) => { dom['#pd-wish'] = { value: wish }; dom['#pd-wish-done'] = { checked: done }; };
/**
 * Save in the history with form values.
 * @param {Record<string, string>} values
 * @returns {Promise<any[]>} calls to the server
 */
const save = async (values) => { ctx.f = values; callLog.length = 0; await d('printsPrintDetailSave({ id: 9 }, f)'); return [...callLog]; };
/** Call that saves the print @param {any[]} list @returns {any} */
const printCall = (list) => list.find(([, p]) => p === 'prints/9');
/** Was the wish marked as printed? @param {any[]} list @returns {boolean} */
const printed = (list) => list.some(([m, p, b]) => m === 'PUT' && p === 'wishes/4' && b.status === 'printed');

const wishes = await d('pfAssumedWishes()');
ok(wishes.length === 1 && wishes[0].id === 4, `nur angenommene Wünsche zur Auswahl (${JSON.stringify(wishes.map((w) => w.id))})`);
ctx.w = wishes;
const html = d('printsPrintDetailHtml({ id: 9, name: "Teil", date: "2026-12-03", duration_s: 60, items: [] }, [], [], [], [], [], w)');
ok(/id="pd-wish"/.test(html) && html.includes('Halter (für Ben)') && html.includes('data-project="7"'), 'Verlauf zeigt „Für Druckwunsch“ mit Wunsch, Gast und Projekt');
ok(/id="pd-wish-done"/.test(html) && html.includes('Wunsch ist fertig'), 'Haken „Wunsch ist fertig“ ist da');
ok(!/pd-wish/.test(d('printsPrintDetailHtml({ id: 9, name: "Teil", date: "2026-12-03", duration_s: 60, items: [] }, [], [], [], [])')),
  'ohne angenommene Wünsche keine Auswahl');
ok(/id="pf-wish"/.test(d("pfWishFieldHtml(w, 'pf')")), 'Erfassen nutzt dieselbe Auswahl');

const form = { name: 'Teil', sale: '0', date: '2026-12-03', minutes: '1', result: 'good', fail_reason: '', notes: '', project_id: '' };
choose('4', false);
let r = await save(form);
ok(printCall(r)?.[2].project_id === 7, `Druck kommt ins Projekt des Wunsches (${printCall(r)?.[2].project_id})`);
ok(!printed(r), 'ohne Haken bleibt der Wunsch offen (weitere Drucke möglich)');
choose('4', true);
r = await save(form);
ok(printed(r), 'mit Haken „fertig“ → Wunsch als gedruckt markiert');
ok(r.findIndex(([, p]) => p === 'prints/9') < r.findIndex(([m, p]) => m === 'PUT' && p === 'wishes/4'), 'erst der Druck, dann der Wunsch');
r = await save({ ...form, result: 'failed' });
ok(!printed(r) && printCall(r)?.[2].project_id === 7, 'Fehldruck mit Haken → Wunsch bleibt offen, Kosten trotzdem beim Wunsch');
choose('', false);
r = await save({ ...form, project_id: '3' });
ok(!r.some(([, p]) => p.startsWith('wishes/')) && printCall(r)?.[2].project_id === '3', 'ohne Wunsch: gewähltes Projekt, kein Wunsch geändert');
wishesAn = false;
ok((await d('pfAssumedWishes()')).length === 0, 'Funktion Druckwünsche aus → keine Auswahl (abschaltbar)');
