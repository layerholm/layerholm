// Texts per piece in the browser: the line in the queue opens the window, numbers are counted up, a tick is stored; phone and desktop.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeStop, edgeCookie, edgeOpen, edgeShot, edgeClean, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

if (!EDGE) { console.log('SKIPPED: no Edge on this computer'); process.exit(0); }
/** Project note as the shop import writes it: a message and a text at an article whose name has brackets. */
const BOUGHT = 'Nachricht des Käufers: Bitte matt\nWunschtext (Lampe (groß)): Für Anna: alles Gute\n1 × Lampe';
const SHOTS = process.env.EDGE_SHOTS || '';
const S = await startServer(), api = client(S.H);
const { start, edge } = await edgeBegin('edge-piece-');
/** @param {string} code */
const run = (code) => edge.evalInPage(code);
/** @param {string} code */
const until = (code) => waitUntil(() => run(`!!(function () { try { return ${code}; } catch (e) { return false; } })()`), 15000, 100);

/** One project with one planned print of five pieces. @returns {number} project */
function seed(project) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.prepare("INSERT INTO planned_prints (project_id, name, qty, filaments, created_at) VALUES (?, 'Keyring', 5, ?, '2026-12-01')")
    .run(project, JSON.stringify([{ type: 'PLA', color: '#ff0000', used_g: 5 }]));
  db.close();
  return project;
}

/** Open the window from the queue, count up numbers, save, tick the first. */
async function fill() {
  await edgeOpen(edge, `${S.H}/#printer?t=queue`, 'document.querySelector("[data-pieces]")');
  await run('document.querySelector("[data-pieces]").click()');
  ok(await until('document.querySelector("#modal").open && document.querySelector("#modal [data-piecefill]")'), 'Fenster öffnet');
  ok(await run('document.querySelectorAll("#modal [data-piecebuyer]").length === 2'), 'Nachricht und Wunschtext aus der Bestellung stehen da');
  await run('document.querySelector("#modal [data-piecebuyer=\\"1\\"]").click()');
  ok(await run('document.querySelector("#modal textarea").value === "Für Anna: alles Gute"'), '„Übernehmen“ füllt genau diesen Text ein');
  await run('document.querySelector("#modal textarea").value = ""');
  await run(`(() => { const f = document.querySelector('#modal form'); f.first.value = 'VS-001'; f.count.value = '5';
    f.querySelector('[data-piecefill]').click(); })()`);
  ok(await run('document.querySelector("#modal textarea").value.endsWith("VS-004\\nVS-005")'), 'Vorschau im Textfeld');
  await run('document.querySelector("#modal button[type=submit]").click()');
  ok(await until('!document.querySelector("#modal").open && document.querySelector("[data-pieces]").textContent.includes("0 von 5")'), 'Zeile zählt');
  await run('document.querySelector("[data-pieces]").click()');
  await until('document.querySelector("#modal [data-piecetick]")');
  await run('document.querySelector("#modal [data-piecetick]").click()');
  ok(await waitUntil(async () => !!(await api('GET', 'planned')).body.items[0].piece_texts[0].done_at, 10000), 'Haken gespeichert');
  await run('document.querySelector("#modal").close()');
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { piece_texts: true, job_slip: true, queue: true });
  const project = seed((await api('POST', 'projects', { name: 'Fair', notes: BOUGHT })).body.id);
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await fill();
  for (const [name, hash, ready] of [['queue', '#printer?t=queue', '[data-pieces]'], ['slip', `#slip?id=${project}`, '.slip-step']]) {
    await eachScreen(edge, async ({ tag, width }) => {
      await edgeOpen(edge, `${S.H}/${hash}`, `document.querySelector("${ready}")`);
      await edgeClean(edge, ok, `${tag}: ${name}`, width);
      await edgeShot(edge, SHOTS, `piece-${name}-${tag.replace(/ /g, '-')}`);
      await run('document.querySelector("[data-pieces]").click()');
      await until('document.querySelector("#modal [data-piecetick]")');
      await edgeClean(edge, ok, `${tag}: ${name} window`, width);
      await edgeShot(edge, SHOTS, `piece-window-${name}-${tag.replace(/ /g, '-')}`);
      await run('document.querySelector("#modal").close()');
    });
  }
} finally {
  await edgeStop(start);
  await S.stop();
}
