// Tab title progress in Edge (headless, 127.0.0.1 only): a fake Moonraker prints at 42 %, the tab title starts with "▶ 42 %" on every page,
// follows the page change, changes with the progress, and is plain when the feature is off. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { waitUntil, ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';

requireEdge();
const fake = await startFakeMoonraker('A');
fake.progress = 0.42;
const S = await startServer();
const call = client(S.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await addFakePrinter(call, 'Voron A', fake);
  await edgeSession('edge-tabp-', S, call, async (page) => {
    ok(await page.open('#stock', "document.title.startsWith('▶ 42\u00a0%')"), 'Lager: Titel beginnt mit „▶ 42 %“');
    ok(await page.inPage("document.title.endsWith('Layerholm')"), 'Der Seitentitel bleibt dahinter stehen');
    await page.inPage("location.hash = '#einkauf'");
    ok(await page.waitFor("document.title.startsWith('▶ 42\u00a0%') && document.title.includes('Einkauf')"), 'Seitenwechsel: Fortschritt bleibt, Titel folgt der Seite');
    // the server asks the printer on its own clock: ask again from the page until the new state has arrived
    fake.progress = 0.77;
    ok(await page.waitFor("(tabpRefresh(), document.title.startsWith('▶ 77\u00a0%'))"), 'Fortschritt ändert sich: „▶ 77 %“');
    fake.progress = null;
    ok(await page.waitFor("(tabpRefresh(), !document.title.includes('%'))"), 'Druck fertig: Titel ohne Fortschritt');
    fake.progress = 0.3;
    await waitUntil(async () => (await call('GET', 'printer/list')).some((p) => p.percent === 30), 30000, 250); // there is a progress that must not show
    await setFeatures(call, { tab_progress: false });
    ok(await page.open('#stock', "document.title.includes('Layerholm')"), 'Funktion aus: Seite lädt');
    await page.settled();
    ok(await page.inPage("!document.title.includes('%')"), 'Funktion aus: kein Fortschritt im Titel');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
} finally { fake.srv.close(); }
