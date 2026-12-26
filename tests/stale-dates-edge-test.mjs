// Audit run 19 (p19b, left open there), real clicks in Edge: "Erledigt" of a maintenance task and "Fertig bis" of a print request ask
// when another device saved meanwhile; declining books nothing twice and leaves the other date. Without Edge: skipped.
import { declineQuestions, edgeSession, ownerServer, requireEdge } from './edge-page.mjs';
import { ok, setFeatures } from './helpers.mjs';

requireEdge();
const { S: server, call } = await ownerServer();
await setFeatures(call, { maintenance: true, wishes: true, spare_parts: true });
const printer = (await call('GET', 'printers'))[0]; // the page opens on the first printer
await call('POST', 'maintenance', { printer_id: printer.id, title: 'Spindel schmieren', every_days: 30 });
const wish = await call('POST', 'wishes', { title: 'Haken', quantity: 1 });
await call('POST', `wishes/${wish.id}/plan`, {}); // "Fertig bis" exists for accepted requests only

/** The printer of the task as the server holds it. @returns {Promise<any>} */
const held = async () => (await call('GET', 'maintenance')).find((p) => p.printer.id === printer.id);
/** "Fertig bis" of the request. @returns {Promise<string>} */
const doneBy = async () => (await call('GET', 'wishes')).items.find((w) => w.id === wish.id).done_by;
/** Submit the open window and wait until the app has asked or said something. @param {any} page @returns {Promise<any>} */
async function submit(page) {
  await page.inPage('(document.querySelector(\'#modal [type="submit"]\').click(), true)');
  return page.waitFor('window.asked.length > 0 || document.querySelector("#toast.show")');
}

/** "Erledigt" while another device booked the same task. @param {any} page */
async function maintenance(page) {
  await page.open('#maintenance', 'document.querySelector("[data-mdone]")');
  const asked = await declineQuestions(page);
  await page.inPage('(document.querySelector("[data-mdone]").click(), true)');
  await call('POST', `maintenance/${(await held()).tasks[0].id}/done`, {});
  await submit(page);
  ok((await asked()).includes('zuletzt erledigt'), `maintenance: asks: ${await asked()}`);
  ok((await held()).log.length === 1, `maintenance: recorded once (${(await held()).log.length})`);
}

/** "Erledigt" with a spare part that another device merged into another part meanwhile, then once more without a second device. @param {any} page */
async function sparePart(page) {
  const old = await call('POST', 'parts', { name: 'Fett alt', stock: 5 }), kept = await call('POST', 'parts', { name: 'Fett neu', stock: 30 });
  const [task] = (await held()).tasks;
  await call('PUT', `maintenance/${task.id}`, { ...task, part_id: old.id, part_qty: 2 });
  /** Stock of the part that stays. @returns {Promise<number>} */
  const stock = async () => Number((await call('GET', 'parts')).items.find((p) => p.id === kept.id).stock);
  /** Open "Erledigt", do something meanwhile, submit; returns the message. @param {() => Promise<any>} meanwhile @returns {Promise<string>} */
  const done = async (meanwhile) => {
    await page.open('#maintenance', 'document.querySelector("[data-mdone]")');
    await declineQuestions(page);
    await page.inPage('(document.querySelector("[data-mdone]").click(), true)');
    await meanwhile();
    await submit(page);
    return page.inPage('document.querySelector("#toast").textContent');
  };
  const merged = await done(() => call('POST', `parts/${old.id}/merge`, { into: kept.id }));
  ok(await stock() === 33 && merged.includes('Fett neu'), `spare part merged meanwhile: booked off the part that stays (${await stock()}), message: ${merged}`);
  const plain = await done(async () => {});
  ok(await stock() === 31 && /^\s*Eingetragen\s*$/.test(plain), `without a second device: booked once (${await stock()}), message: ${plain}`);
}

/** "Fertig bis" while another device set another day. @param {any} page */
async function appointment(page) {
  await page.open('#wishes', 'typeof wishAppointmentDialog === "function" && document.querySelector("#w-list")?.children.length > 0');
  const asked = await declineQuestions(page);
  await page.inPage(`(wishAppointmentDialog({ id: ${wish.id}, done_by: null }, null, () => {}), true)`);
  await call('POST', `wishes/${wish.id}/appointment`, { done_by: '2027-02-01' });
  await page.inPage('(document.querySelector(\'#modal [name="done_by"]\').value = "2027-03-01", true)');
  await submit(page);
  ok((await asked()).includes('Fertig bis'), `request: asks: ${await asked()}`);
  ok(await doneBy() === '2027-02-01', `request: the other device's date stays (${await doneBy()})`);
}

await edgeSession('edge-stale-dates-', server, call, async (page) => {
  await maintenance(page);
  await sparePart(page);
  await appointment(page);
});
process.exit(process.exitCode || 0);
