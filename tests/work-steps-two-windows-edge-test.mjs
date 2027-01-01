// Working steps of a project in two windows, real clicks in Edge: the second window asks before it replaces the steps the first one stored,
// declining keeps what was typed and what is stored; the server refuses an outdated save by itself. Run: node tests/work-steps-two-windows-edge-test.mjs
import './offline.mjs';
import { edgeBegin, edgeCookie, edgeStop } from './edge-cdp.mjs';
import { ownerServer, requireEdge, edgeSession, pageHelpers, screenSize, declineQuestions } from './edge-page.mjs';
import { ok, setFeatures, client } from './helpers.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { quotation: true, work_steps: true });
const project = await call('POST', 'projects', { name: 'Halterung' });
const raw = client(S.H);
raw.jar.a = call.jar.a;
/** Stored steps as "name minutes". @returns {Promise<string>} */
const stored = async () => (await call('GET', `sales/steps/${project.id}`)).steps.map((s) => `${s.name} ${s.minutes}`).join(', ');
const READY = `!!document.querySelector('#pj-work-add')`;

/** Add one step in the window. @param {any} page @param {string} name @param {number} minutes */
const addStep = (page, name, minutes) => page.inPage(`(() => { document.querySelector('#pj-work-add').click();
  const row = [...document.querySelectorAll('.work-step')].pop();
  for (const [k, v] of [['name', '${name}'], ['minutes', '${minutes}']]) {
    const f = row.querySelector('[data-work="' + k + '"]'); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
/** Tap "Speichern" of the project window. @param {any} page */
const save = (page) => page.inPage(`(document.querySelector('#modal form [type="submit"]').click(), true)`);

/** Both windows are open with the state from before; `b` saves, then `a`. @param {any} a @param {any} b @param {string} width */
async function twoWindows(a, b, width) {
  await call('PUT', `sales/steps/${project.id}`, { steps: [] });
  await a.open(`#projects?id=${project.id}`, READY);
  await b.open(`#projects?id=${project.id}`, READY);
  await addStep(b, 'Schleifen', 10);
  await save(b);
  await b.waitFor(`!document.querySelector('#modal[open] form')`);
  ok(await stored() === 'Schleifen 10', `${width}: the first window saves (${await stored()})`);
  const asked = await declineQuestions(a);
  await addStep(a, 'Lackieren', 20);
  await save(a);
  await a.waitFor('window.asked.length > 0 || !document.querySelector("#modal[open] form")');
  ok(/Arbeitsschritte: dort jetzt „Schleifen 10 Min“/.test(await asked()), `${width}: the second window asks: ${await asked()}`);
  ok(await a.inPage('window.asked.length === 1'), `${width}: one question, not a second one about „Eigene Arbeit“`);
  ok(await stored() === 'Schleifen 10', `${width}: declined, the other steps stay (${await stored()})`);
  ok(await a.inPage(`[...document.querySelectorAll('.work-step [data-work="name"]')].map((f) => f.value).join()`) === 'Lackieren',
    `${width}: what was typed stays in the window`);
  await a.inPage('(window.confirm = () => true, true)');
  await save(a);
  await a.waitFor(`!document.querySelector('#modal[open] form')`);
  ok(await stored() === 'Lackieren 20', `${width}: said yes, the own steps are stored (${await stored()})`);
  const labor = (await call('GET', `projects/${project.id}`)).quote_labor_h;
  ok(Math.abs(labor - 20 / 60) < 1e-9, `${width}: „Eigene Arbeit“ is their total (${labor})`);
}

/** Both widths, then an outdated save without a window. @param {any} a @param {any} b @param {any[]} edges */
async function allWidths(a, b, edges) {
  for (const width of [1280, 375]) {
    for (const e of edges) await screenSize(e, width, 900);
    await twoWindows(a, b, `${width}`);
  }
  const old = await raw('PUT', `sales/steps/${project.id}`, { steps: [{ name: 'Alt', minutes: 1 }], shown: false, seen: [] });
  ok(old.status === 409 && await stored() === 'Lackieren 20', `an outdated save is refused: ${old.status}`);
}

await edgeSession('edge-steps-a-', S, call, async (a, edge) => {
  const second = await edgeBegin('edge-steps-b-');
  try {
    await edgeCookie(second.edge, call.jar.a, S.H);
    await allWidths(a, pageHelpers(second.edge, S.H), [edge, second.edge]);
  } finally {
    second.edge.closeEdge();
    await edgeStop(second.start);
  }
});
process.exit(process.exitCode || 0);
