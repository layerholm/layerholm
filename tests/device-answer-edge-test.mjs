// The window of a printer diagnosis and the window that follows an update change what they show when the printer or the server reports:
// no button or field of them may move then. The answers are made up in the page. 375 and 1280 px. Without Edge: SKIPPED.
import { ok } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** Page script: the answers of the printer diagnosis and of the update come from window.__diag and window.__run */
const STUB = `window.__api ||= window.api; window.api = async (method, url, body) => {
  if (url.startsWith('diagnosis/')) (window.__diagCalls ||= []).push(url.split('/')[2] || 'state');
  if (url.endsWith('/file') && window.__noFile) throw new Error('nicht erreichbar');
  if (url.startsWith('diagnosis/')) return url.endsWith('/file') ? { rows: Array.from({ length: 200 }, (_, n) => 'Meldung ' + n) } : { ...window.__diag };
  if (url === 'update/install') { if (window.__run === null) throw new Error('weg'); return { run: window.__run }; }
  if (url === 'update/seen') return {};
  return window.__api(method, url, body);
};`;
/** Page script: where the visible buttons and fields of the window stand, by their name */
const SPOTS = `JSON.stringify(Object.fromEntries([...document.querySelectorAll('#modal :is(button, select)')].filter((e) => e.offsetParent
  && getComputedStyle(e).visibility === 'visible').map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.type + (e.dataset.close === undefined ? '' : ' zu'),
  [Math.round(r.left), Math.round(r.top), Math.round(r.width)]]; })))`;
const RUNNING = { state: 'running', seconds: 60, rest_s: 40, entries: 12, bytes: 4000 };
const DONE = { state: 'done', seconds: 60, rest_s: 0, entries: 1234, bytes: 456000, discarded: 17, file_name: 'layerholm-diagnosis-2026-12-25.json' };
let page;

/** What was there before and is there after stands at the same place. @param {string} before @param {string} tag @returns {Promise<void>} */
async function samePlaces(before, tag) {
  const a = JSON.parse(before), b = JSON.parse(await page.inPage(SPOTS));
  const moved = Object.keys(a).filter((k) => b[k] && String(a[k]) !== String(b[k])).map((k) => `${k} ${a[k]} → ${b[k]}`);
  ok(!moved.length, `${tag}: kein Knopf und kein Feld bewegt sich ${moved.join('; ')}`);
}

/** Open the stock page with the made-up answers. @returns {Promise<void>} */
async function fresh() {
  await page.open('#stock', "document.querySelector('#add-single')");
  await page.inPage(`document.querySelector('#modal').close(); ${STUB} true`);
}

/** Start a recording and let the printer finish it. @param {string} tag @returns {Promise<void>} */
async function diagnosisStays(tag) {
  await fresh();
  await page.inPage("window.__diag = { state: 'none' }; diagOpen(1, 'Drucker')");
  ok(await page.waitFor("document.querySelector('#modal[open] #diag-duration')"), `${tag}: Diagnosefenster offen`);
  const idle = await page.inPage(SPOTS);
  await page.inPage(`window.__diag = ${JSON.stringify(RUNNING)}; document.querySelector('#modal .m-foot [type=submit]').click()`);
  ok(await page.waitFor("document.querySelector('#diag-text').textContent.includes('Zeichnet')"), `${tag}: Aufzeichnung läuft`);
  const select = JSON.parse(idle)['diag-duration'];
  ok(String(JSON.parse(await page.inPage(SPOTS))['diag-duration']) === String(select), `${tag}: Aufzeichnungsdauer bleibt beim Start stehen`);
  const running = await page.inPage(SPOTS);
  await page.inPage(`window.__diag = ${JSON.stringify(DONE)}`);
  ok(await page.waitFor("!document.querySelector('#diag-preview').hidden && document.querySelector('#diag-preview').textContent"), `${tag}: Vorschau da`);
  await page.shot(`diagnose-${tag.replace(/\W+/g, '-')}`);
  await samePlaces(running, `${tag}, Aufzeichnung fertig`);
}

/** A window opened on a finished recording: the file arrives late. @param {string} tag @returns {Promise<void>} */
async function diagnosisReopened(tag) {
  await fresh();
  await page.inPage(`window.__diag = ${JSON.stringify(DONE)}; window.__first = null; new MutationObserver((_c, watch) => {
    if (!document.querySelector('#modal[open] #diag-preview')) return;
    requestAnimationFrame(() => { window.__first = ${SPOTS}; }); watch.disconnect(); }).observe(document.body, { subtree: true, childList: true, attributes: true });
    diagOpen(1, 'Drucker')`);
  ok(await page.waitFor("window.__first && document.querySelector('#diag-preview').textContent"), `${tag}: fertige Aufzeichnung geöffnet`);
  await page.settled();
  await samePlaces(await page.inPage('window.__first'), `${tag}, Vorschau nachgeladen`);
}

/**
 * A finished recording is never replaced without a question, neither by "record again" nor by "download" before the file is there.
 * @param {string} tag
 * @returns {Promise<void>}
 */
async function diagnosisKept(tag) {
  await fresh();
  await page.inPage(`window.__diag = ${JSON.stringify(DONE)}; window.__noFile = true; window.__diagCalls = []; window.__asked = []; window.__yes = false;
    window.confirm = (m) => { window.__asked.push(m); return window.__yes; }; window.saveBlob = (name) => { window.__savedAs = name; }; diagOpen(1, 'Drucker')`);
  ok(await page.waitFor("document.querySelector('#diag-text')?.classList.contains('bad-txt')"), `${tag}: Datei kommt nicht an`);
  const starts = "window.__diagCalls.filter((c) => c === 'start').length", submit = "document.querySelector('#modal .m-foot [type=submit]').click()";
  await page.inPage(`window.__noFile = false; ${submit}`);
  ok(await page.waitFor('window.__savedAs'), `${tag}: „Herunterladen“ holt die Datei nach und speichert sie`);
  ok(await page.inPage(starts) === 0, `${tag}: „Herunterladen“ startet keine Aufzeichnung`);
  await page.inPage("document.querySelector('#modal').close()");
  await page.inPage("window.__asked = []; diagOpen(1, 'Drucker')");
  ok(await page.waitFor("document.querySelector('#modal[open] #diag-preview')?.textContent"), `${tag}: noch einmal geöffnet`);
  await page.inPage("document.querySelector('#diag-cancel').click()");
  await page.settled();
  ok(await page.inPage('window.__asked.length') === 1 && await page.inPage(starts) === 0, `${tag}: „Neu aufzeichnen“ fragt, Nein lässt die Aufzeichnung stehen`);
  await page.inPage("window.__yes = true; document.querySelector('#diag-cancel').click()");
  ok(await page.waitFor(`${starts} === 1`), `${tag}: Ja zeichnet neu auf`);
}

/** The window of a running update while the server reports step after step. @param {string} tag @returns {Promise<void>} */
async function updateStays(tag) {
  await fresh();
  const run = { state: 'waiting', tag: '9.9', step: '' };
  await page.inPage(`window.__run = ${JSON.stringify(run)}; updProgress(window.__run, { install: { command: 'curl -fsSL https://example.invalid/install.sh | sudo bash' } })`);
  await page.settled();
  const first = await page.inPage(SPOTS);
  const states = [['Schritt', { ...run, state: 'running', step: 'install' }, "#upd-step"], ['Neustart', null, '#upd-step + .small'],
    ['Fehlschlag', { ...run, state: 'failed', code: 'install', reason: 'Die neue Version ließ sich nicht entpacken, der Speicherplatz reicht nicht.' }, '#upd-failed']];
  for (const [name, next, there] of states) {
    const shown = await page.inPage("document.querySelector('#upd-run').textContent");
    await page.inPage(`window.__run = ${JSON.stringify(next)}`);
    ok(await page.waitFor(`document.querySelector('#upd-run ${there}') && document.querySelector('#upd-run').textContent !== ${JSON.stringify(shown)}`), `${tag}: ${name}`);
    await page.shot(`update-${name}-${tag.replace(/\W+/g, '-')}`);
    await samePlaces(first, `${tag}, ${name}`);
  }
  await fresh();
  await page.inPage(`window.__run = ${JSON.stringify(run)}; updProgress(window.__run, { install: {} })`);
  await page.settled();
  const waiting = await page.inPage(SPOTS);
  await page.inPage(`window.__run = ${JSON.stringify({ ...run, state: 'ok', to: '9.9' })}`);
  ok(await page.waitFor("document.querySelector('#upd-reload')"), `${tag}: fertig`);
  await samePlaces(waiting, `${tag}, fertig`);
}

await edgeSession('edge-answer-', S, call, async (p, edge) => {
  page = p;
  for (const [width, height] of [[375, 800], [1280, 800]]) {
    await screenSize(edge, width, height);
    await diagnosisStays(`${width} px`);
    await diagnosisReopened(`${width} px`);
    await diagnosisKept(`${width} px`);
    await updateStays(`${width} px`);
  }
});
