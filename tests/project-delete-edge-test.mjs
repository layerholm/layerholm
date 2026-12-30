// „Projekt löschen“ in the project window, pressed for real: a project with a receipt stays as it is (also after a cancellation,
// where the button says why before asking), one without goes to the trash, its prints count as without project and come back with it.
import './offline.mjs';
import { ok, invoiceSetup } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, APP_STARTED, screenSize, screenShot } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
await invoiceSetup(call);

/** A project with one print. @param {string} name @returns {Promise<{ id: number, print: number }>} */
async function withPrint(name) {
  const id = (await call('POST', 'projects', { name, price_agreed: 20 })).id;
  const print = (await call('POST', 'prints', { name: `${name} Teil`, date: '2026-12-01', result: 'good', items: [], project_id: id })).id;
  return { id, print };
}
const billed = await withPrint('Mit Rechnung'), cancelled = await withPrint('Storniert'), free = await withPrint('Ohne Rechnung');
await call('POST', `invoices/project/${billed.id}`, {});
const issued = await call('POST', `invoices/project/${cancelled.id}`, {});
await call('POST', `invoices/${issued.id}/cancel`, { reason: 'Test' });

/** The project a print belongs to. @param {number} print @returns {Promise<number|null>} */
const projectOfPrint = async (print) => (await call('GET', `prints?id=${print}`))[0].project_id;
/** Project ids of the server. @returns {Promise<number[]>} */
const projects = async () => (await call('GET', 'projects')).map((/** @type {any} */ p) => p.id);

/** Open the window of a project, questions and notes are collected, questions answered with yes. @param {any} page @param {number} id */
async function openProject(page, id) {
  await page.open('#projects', `${APP_STARTED} && typeof projectOpen === 'function'`);
  await page.inPage(`(window.asked = [], window.told = [], window.confirm = (t) => (window.asked.push(t), true), true)`);
  await page.inPage(`(window.plainToast = window.plainToast || toast, window.toast = (t) => (window.told.push(t), window.plainToast(t)), true)`);
  await page.inPage(`projectOpen(${id}).then(() => true)`);
  await page.waitFor(`document.querySelector('#modal[open] [name="name"]')`);
}

/** Press „Löschen“ and wait for the note. @param {any} page */
async function pressDelete(page) {
  await page.inPage(`document.querySelector('#modal [data-delete]').click()`);
  await page.waitFor('window.told.length > 0');
}
/** Restore the trashed project of this name. @param {string} name */
async function restore(name) {
  const entry = (await call('GET', 'trash')).find((/** @type {any} */ t) => t.label === name);
  await call('POST', `trash/${entry.id}/restore`);
}
/** Valid receipt: no button. Cancelled: the button says why, without asking. @param {any} page @param {any} edge @param {number} width */
async function withReceipt(page, edge, width) {
  await screenSize(edge, width, 900);
  await openProject(page, billed.id);
  ok(!(await page.inPage(`!!document.querySelector('#modal [data-delete]')`)), `${width}: valid invoice: no delete button`);

  await openProject(page, cancelled.id);
  await pressDelete(page);
  const [asked, told] = await page.inPage('[window.asked, window.told]');
  ok(asked.length === 0, `${width}: cancelled invoice: no delete question, asked: ${asked}`);
  ok(/Rechnung \S+\. Es kann nicht gelöscht werden/.test(told.join(' ')), `${width}: cancelled invoice: says why: ${told}`);
  for (const scheme of ['light', 'dark']) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await screenShot(edge, `project-delete-cancelled-${width}-${scheme}`);
  }
  ok((await projects()).includes(cancelled.id) && await projectOfPrint(cancelled.print) === cancelled.id, `${width}: project and print unchanged`);
}
/** Refused by the server although the window did not know (invoice issued in another tab): nothing changes either. @param {any} page */
async function refusedLate(page) {
  await openProject(page, free.id);
  await page.inPage(`(window.fail = (e) => window.told.push(e.message), true)`);
  const late = await call('POST', `invoices/project/${free.id}`, {});
  await pressDelete(page);
  ok(!!late.id && (await projects()).includes(free.id) && await projectOfPrint(free.print) === free.id, 'refused delete: project and print unchanged');
}
/** Delete and restore: the print is without project in between. @param {any} page */
async function deleteAndRestore(page) {
  const plain = await withPrint('Weg damit');
  await openProject(page, plain.id);
  await pressDelete(page);
  ok(!(await projects()).includes(plain.id), 'without receipt: deleted');
  ok(await projectOfPrint(plain.print) === null, 'its print has no project now');
  ok((await call('GET', 'prints?pj=none')).some((/** @type {any} */ p) => p.id === plain.print), 'and is listed under „ohne Projekt“');
  await restore('Weg damit');
  ok((await projects()).includes(plain.id) && await projectOfPrint(plain.print) === plain.id, 'restored: the print belongs to the project again');
}
/** A print that meanwhile belongs to another project stays there. @param {any} page */
async function movedElsewhere(page) {
  const moved = await withPrint('Umgehängt');
  await openProject(page, moved.id);
  await pressDelete(page);
  await call('PUT', `prints/${moved.print}`, { project_id: free.id });
  await restore('Umgehängt');
  ok(await projectOfPrint(moved.print) === free.id, 'a print given to another project stays there');
}

await edgeSession('edge-project-delete-', S, call, async (page, edge) => {
  for (const width of [375, 1280]) await withReceipt(page, edge, width);
  await refusedLate(page);
  await deleteAndRestore(page);
  await movedElsewhere(page);
});
