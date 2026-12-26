// Opens every window of the app, one click at a time, and reports what a keyboard or a screen reader cannot use in it. Windows behind a button of
// a window are opened too. Each script tests/access-windows-*-edge-test.mjs takes one group of pages, so that it stays below five minutes, and
// names the windows it must open: a window that no longer opens fails the script instead of dropping out without a word.
import './offline.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { requireEdge, shotOf } from './edge-page.mjs';
import { edgeBegin, edgeStop, settled } from './edge-cdp.mjs';
import { seed, prepare, allFeatures, CARDS } from './every-button.mjs';
import { unnamed, UNPRESSABLE, WATCH_CLICKS, PHONE, QUIET_MS } from './access-walk.mjs';

/** Settings areas as pages of their own. @param {string[]} groups @returns {{ route: string, root: string }[]} */
const settings = (groups) => groups.map((g) => ({ route: `#settings?g=${g}`, root: `#view [data-grp="${g}"]` }));
/** Pages. @param {string[]} names @returns {{ route: string, root: string }[]} */
const pages = (names) => names.map((n) => ({ route: `#${n}`, root: '#view' }));

/** Which script opens the windows of which pages. */
export const GROUPS = {
  stock: [...pages(['stock']), { route: '#stock', root: '.topbar' }],
  goods: pages(['ams', 'small-parts', 'nozzles', 'plates', 'empty-spools', 'accessories']),
  buying: pages(['purchase', 'inflow', 'goods-receipt', 'order-mail', 'library', 'wishes', 'guests', 'archive']),
  printer: pages(['printer', 'printer?t=history', 'printer?t=queue', 'colors', 'calibration', 'profile', 'tablet']),
  analysis: pages(['analysis', 'print-statistics', 'costs', 'power', 'year-review', 'monthreview', 'badges']),
  projects: pages(['projects', 'calculator', 'calculation', 'board', 'calendar']),
  office: pages(['maintenance', 'repairs', 'invoices', 'dunnings', 'customers', 'stocktaking', 'humidity']),
  help: pages(['status', 'log', 'help', 'pdfs', 'more']),
  settingsApp: settings(['account', 'display', 'others', 'features', 'stock', 'purchase']),
  settingsDevices: settings(['printer', 'power', 'pv', 'scale', 'costs', 'invoice']),
  settingsSystem: settings(['notify', 'homeassistant', 'spoolman', 'ki', 'backup', 'time', 'storage', 'libset']),
};

/** Buttons that only close a window. */
const CLOSERS = /^(Abbrechen|Schließen|Fertig|✕|×|OK)$/;
/** Never pressed: they search the home network or end the session. */
const NEVER = /im (Heim)?netz|netz(werk)? (ab)?such|dosen abfragen|waage such|home assistant wählen|abmelden|angemeldet als/i;
/** The window on top: its title without digits, and the kinds of its buttons; '' = no window is open. */
const WINDOW = `(() => { const d = [...document.querySelectorAll('dialog[open]')].pop(); if (!d) return '';
  return (d.querySelector('h2, h3')?.textContent || d.getAttribute('aria-label') || 'ohne Titel').replace(/\\d+/g, '').replace(/\\s+/g, ' ').trim(); })()`;

/** Keep the findings of one kind, each element once. @returns {void} */
function note(walk, where, kind, list) {
  for (const html of list) {
    const key = `${kind}: ${html.replace(/\d+/g, '#').slice(0, 90)}`;
    if (!walk.found.has(key)) walk.found.set(key, `${where}: ${kind}: ${html}`);
  }
}

/** Note what cannot be used in the open window. @param {any} walk @param {string} title @param {string} way @returns {Promise<void>} */
async function look(walk, title, way) {
  const { edge } = walk.run;
  walk.windows.add(title);
  await settled(edge, QUIET_MS);
  note(walk, `${way} › ${title}`, 'not reachable', (await edge.evalInPage(UNPRESSABLE)) || []);
  note(walk, `${way} › ${title}`, 'no name', await unnamed(edge));
  if (process.env.EDGE_SHOTS) await shotOf(edge, `win-${title.replace(/[^\p{L}]+/gu, '-').slice(0, 60)}`).catch((e) => console.log(`      no picture: ${e.message}`));
}

/** Open the page and press the buttons of the way one after the other. @param {any} walk @param {any} page @param {string[]} keys @returns {Promise<string>} window */
async function follow(walk, page, keys) {
  await walk.run.open(page.route, page.root);
  for (const [n, key] of keys.entries()) {
    if (!await walk.run.press(n ? 'dialog[open]' : page.root, key)) return '';
  }
  return walk.run.edge.evalInPage(WINDOW);
}

/** A window not seen yet, or the same window with new controls in it (a link just made, a list just loaded). @returns {Promise<boolean>} */
async function isNew(walk, next, title, inner) {
  if (next !== title) return !walk.windows.has(next);
  return (await walk.run.list('dialog[open]')).some((i) => !inner.some((known) => known.key === i.key));
}

/** The windows behind the buttons of the window that is open. @param {any} walk @param {any} page @param {any} opener @param {string} title */
async function behind(walk, page, opener, title) {
  const inner = (await walk.run.list('dialog[open]')).filter((i) => !CLOSERS.test(i.name) && !NEVER.test(i.name) && !/submit/.test(i.key));
  // records of one kind have the same buttons: their windows are walked once
  const shape = inner.map((i) => i.key).join();
  if (walk.shapes.has(shape)) return;
  walk.shapes.add(shape);
  for (const item of inner) {
    if (walk.pressed.has(`${title} ${item.key}`)) continue;
    walk.pressed.add(`${title} ${item.key}`);
    const next = await follow(walk, page, [opener.key, item.key]);
    if (next && await isNew(walk, next, title, inner)) await look(walk, next, `${page.route} › „${opener.name}“ › „${item.name}“`);
  }
}

/** The windows of one page. @param {any} walk @param {{ route: string, root: string }} page */
async function walkPage(walk, page) {
  await walk.run.open(page.route, page.root);
  const items = (await walk.run.list(page.root)).filter((i) => !NEVER.test(i.name));
  for (const item of items) {
    const title = await follow(walk, page, [item.key]);
    if (!title) continue;
    if (!walk.windows.has(title)) await look(walk, title, `${page.route} › „${item.name}“`);
    await behind(walk, page, item, title);
  }
}

/** Make the invoices long overdue, so that the reminder window exists (there is no app way to date back). @param {any} h */
function overdue(h) {
  const db = new DatabaseSync(path.join(h.app.data, 'layerholm.db'));
  try { db.exec("PRAGMA busy_timeout = 5000; UPDATE invoices SET due_date = date('now', '-40 days') WHERE due_date IS NOT NULL"); } finally { db.close(); }
}

/** Name the windows opened, then the two checks: none of the expected ones is missing, nothing in them is unusable. @returns {void} */
function report(walk, expected) {
  console.log(`      ${walk.windows.size} windows: ${[...walk.windows].sort().join(' | ')}`);
  const missing = expected.filter((t) => !walk.windows.has(t));
  ok(!missing.length, `${walk.windows.size} windows opened, expected and missing: ${missing.join(' | ') || 'none'}`);
  ok(walk.found.size === 0, `everything in the windows can be reached and has a name\n  ${[...walk.found.values()].join('\n  ')}`);
}

/**
 * Open the windows of a group of pages and report.
 * @param {keyof typeof GROUPS} group
 * @param {string[]} expected window titles (digits left out) that must open
 * @returns {Promise<void>}
 */
export async function windowRun(group, expected) {
  requireEdge();
  const printer = await startFakeMoonraker('windows');
  const h = await startWithApp('lh-windows-');
  let edge, start;
  try {
    await seed(h, printer);
    await allFeatures(h);
    overdue(h);
    ({ edge, start } = await edgeBegin('edge-windows-'));
    for (const source of [WATCH_CLICKS, CARDS]) await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source });
    const run = await prepare(edge, h, []);
    await run.screen(PHONE);
    const walk = { run, windows: new Set(), found: new Map(), shapes: new Set(), pressed: new Set() };
    for (const page of GROUPS[group]) await walkPage(walk, page);
    report(walk, expected);
  } catch (err) {
    ok(false, `error: ${/** @type {Error} */ (err).stack}`);
  } finally {
    if (edge) edge.closeEdge();
    if (start) await edgeStop(start);
    await h.stopServers();
    printer.srv.close();
  }
}
