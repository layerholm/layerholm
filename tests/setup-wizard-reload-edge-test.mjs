// The setup wizard survives a reload: it carries on at the same step, keeps no typed password, and stays away once it is closed.
import { client, ok, startServer } from './helpers.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const app = await startServer({});
const call = client(app.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });

/** Title of the open window, empty without one. */
const TITLE = "(document.querySelector('#modal[open] .m-head') || {}).innerText || ''";
/** Press the main button of the wizard. */
const NEXT = "document.querySelector('#modal[open] button[type=submit]').click()";

/** Load the app again and wait until it has had time to open the wizard. */
async function reload(page, expected) {
  await page.open('#stock', `${APP_STARTED} && document.querySelector('#add-single')`);
  if (expected) await page.waitFor(`(${TITLE}).includes('${expected}')`);
  else await page.settled();
  return page.inPage(TITLE);
}

/** Steps 1 to 4: every reload comes back to the same step, no typed password is kept. */
async function toStep4(page) {
  await page.open('#stock', `${APP_STARTED} && document.querySelector('#add-single')`);
  await page.inPage("sessionStorage.setItem('setupWizard', '1')");
  ok((await reload(page, '(1/5)')).includes('(1/5)'), 'the wizard starts');
  await page.inPage(NEXT);
  await page.waitFor(`(${TITLE}).includes('(2/5)')`);
  ok((await reload(page, '(2/5)')).includes('(2/5)'), 'after a reload it is at step 2 again');
  await page.inPage("document.querySelector('#wz-hand').click()");
  await page.inPage(NEXT);
  await page.waitFor(`(${TITLE}).includes('(3/5)')`);
  await page.inPage(NEXT);
  await page.waitFor(`(${TITLE}).includes('(4/5)')`);
  await page.inPage(`document.querySelector('input[name="pw1"]').value = 'Geheim-Geheim-99'`);
  const kept = await page.inPage('JSON.stringify(Object.assign({}, sessionStorage))');
  ok(!kept.includes('Geheim'), `no typed password is kept: ${kept}`);
  ok((await reload(page, '(4/5)')).includes('(4/5)'), 'after a reload it is at step 4 again');
  ok((await page.inPage(`document.querySelector('input[name="pw1"]').value`)) === '', 'the password field is empty again');
}

/** Both widths and themes, then step 5 and closing on purpose. */
async function onToTheEnd(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    await reload(page, '(4/5)');
    await edgeClean(edge, ok, `${tag}: wizard after a reload`, width);
    await page.shot(`wizard-reload-${tag.replaceAll(' ', '-')}`);
  });
  await page.inPage(NEXT);
  await page.waitFor(`(${TITLE}).includes('(5/5)')`);
  ok((await reload(page, '(5/5)')).includes('(5/5)'), 'step 5 too');
  ok((await page.inPage('document.querySelector("#modal").innerText')).includes('Drucker'), 'the choice to enter a printer by hand is still there');
  await page.inPage("document.querySelector('#modal[open] [data-close]').click()");
  ok(!(await reload(page, '')).includes('/5'), 'closed on purpose: no reload brings it back');
}

await edgeSession('edge-wizard-', app, call, async (page, edge) => {
  await toStep4(page);
  await onToTheEnd(page, edge);
});
