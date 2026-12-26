// Run 19 (H1, M1, M2, N2) in Edge (headless, DevTools protocol, 127.0.0.1 only):
//  - "Umzugspaket einspielen" in the settings asks for the password of an encrypted package: cancel, wrong, empty, then right,
//  - an unencrypted package with encryption on is restored only after the second question,
//  - a cancelled question (restore password, sample data) leaves the button usable,
//  - an import in the settings stays there, the undo button is reachable.
// Without Edge the test reports SKIPPED. Run: node tests/move-settings-edge-test.mjs
import { ok, skip } from './helpers.mjs';
import { EDGE, settled } from './edge-cdp.mjs';
import { PASSWORD, adminServer, edgePage } from './restore-edge-page.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const { s, api } = await adminServer('lh-move-edge-');
for (const color of ['Rot', 'Gelb']) await api('POST', 'spools', { manufacturer: 'Eigen', material: 'PLA', color }); // two: the question names them
/** Download a package as base64 (put into the page as a file later). @returns {Promise<string>} */
const download = async () => {
  const r = await fetch(`${s.B}migration/export`, { headers: { cookie: api.jar.a } });
  return Buffer.from(await r.arrayBuffer()).toString('base64');
};
const plain = await download();
await api('POST', 'backup-plan/encryption-setup', { password: PASSWORD, confirmed: true });
const sealed = await download();
await api('POST', 'backups', {});

const page = edgePage('edge-move-'), { inPage, see } = page;
/** Sign in again and open the settings. @returns {Promise<void>} */
async function open() {
  await page.signedIn(s.H, '#settings?g=backup');
  ok(await see("!!document.querySelector('#move-in') && !!document.querySelector('#imp-file') && !!document.querySelector('[data-backuprestore]')"), 'settings stand');
  await settled(page.window());
  await inPage('window.confirm = () => true; window.alert = (t) => { window.__alert = t; }');
}
/** Choose a file in a file field. @param {string} field selector @param {string} name @param {string} base64 @returns {Promise<void>} */
const choose = (field, name, base64) => inPage(`(() => { const bytes = Uint8Array.from(atob('${base64}'), (c) => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([bytes], '${name}')); const f = document.querySelector('${field}'); f.files = dt.files;
  f.dispatchEvent(new Event('change')); })()`);
/** Wait for the password window and answer it; null = cancel. @param {string|null} value @returns {Promise<void>} */
async function answer(value) {
  ok(await see("!!document.querySelector('dialog input[name=pw]')"), 'the password is asked');
  await inPage(value === null ? "document.querySelector('dialog button[value=x]').click()"
    : `document.querySelector('dialog input[name=pw]').value = ${JSON.stringify(value)}; document.querySelector('dialog button[value=ok]').click()`);
  await see("!document.querySelector('dialog input[name=pw]')");
}
const PROG = "document.querySelector('#move-prog').textContent", FREE = "!document.querySelector('#move-in').disabled";

/** H1: the encrypted package in the settings. */
async function encryptedMove() {
  await open();
  /** Choose the encrypted package. */
  const pick = () => choose('#move-in', 'move.tar', sealed);
  await pick(); await answer(null);
  ok(await see(`${FREE} && ${PROG} === ''`), 'cancel: nothing happens, no message');
  await pick(); await answer('falsches Passwort 99');
  ok(await see(`/passt nicht|falsch/i.test(${PROG}) && ${FREE}`), `wrong password: said so (${await inPage(PROG)})`);
  await pick(); await answer('');
  ok(await see(`/Gib eins von beiden ein/.test(${PROG}) && ${FREE}`), 'empty password: said so');
  await pick(); await answer(PASSWORD);
  ok(await see(`/Eingespielt/.test(${PROG})`), `right password: restored (${await inPage(PROG)})`);
}
/** N2: the unencrypted package with encryption on. */
async function plainMove() {
  await open();
  await inPage("window.__asked = 0; window.confirm = (q) => { const no = /ACHTUNG/.test(q) && !window.__yes; if (no) window.__asked++; return !no; }");
  await choose('#move-in', 'plain.tar', plain);
  // the field is free again only after the answer; choosing earlier would start a second restore beside the first (nobody can: it is locked)
  ok(await see(`window.__asked === 1 && ${FREE} && ${PROG} === ''`), 'plain package, answered no: nothing happens');
  await inPage('window.__yes = true');
  await choose('#move-in', 'plain.tar', plain);
  ok(await see(`/Eingespielt/.test(${PROG})`), `plain package, confirmed: restored (${await inPage(PROG)})`);
}
const BUTTON = "document.querySelector('[data-backupenc]')";
/** M1: cancelled questions leave the button usable. */
async function cancelled() {
  await open();
  await inPage(`${BUTTON}.click()`);
  await answer(null);
  ok(await see(`!${BUTTON}.disabled && ${BUTTON}.textContent === 'Zurückspielen'`), 'restore cancelled: the button says "Zurückspielen" again');
  await inPage(`${BUTTON}.click()`);
  await answer('falsches Passwort 99');
  ok(await see(`!${BUTTON}.disabled && ${BUTTON}.textContent === 'Zurückspielen'`), 'restore, wrong password: usable again');
  ok(await see("!!document.querySelector('#demo-seed')"), 'sample data button stands');
  await inPage("window.__asked = 0; window.confirm = () => { window.__asked++; return false; }; document.querySelector('#demo-seed').click()");
  ok(await see("window.__asked === 1 && !document.querySelector('#demo-seed').disabled"), 'sample data cancelled: the button is usable');
}
/** Run an import from the file field of the settings. @param {string} kind @param {string} csv @returns {Promise<void>} */
async function importRows(kind, csv) {
  await inPage(`(() => { const k = document.querySelector('#imp-kind'); k.value = '${kind}'; k.dispatchEvent(new Event('change')); })()`);
  ok(await see(`document.querySelector('#imp-kind')?.value === '${kind}' && !!document.querySelector('#imp-file')`), `${kind}: chosen`);
  await settled(page.window());
  await choose('#imp-file', 'x.csv', Buffer.from(csv).toString('base64'));
  ok(await see("!!document.querySelector('#modal[open] button[type=submit]')"), `${kind}: preview`);
  await inPage("document.querySelector('#modal[open] button[type=submit]').click()");
}
/** The page is still the settings: address and content, with the undo button. @param {string} what */
const stays = async (what) => ok(await see("location.hash.startsWith('#settings') && !!document.querySelector('#import-settings #imp-undo')"), what);
/** M2: every import kind stays in the settings. */
async function imports() {
  const files = { spools: 'Hersteller;Material;Farbe\nNeu;PETG;Blau', costs: 'Datum;Beschreibung;Betrag €\n2026-05-05;Kleber;4,00',
    prints: 'Datum;Name\n2026-05-05;Haken', printers: 'Name\nDrucker Importiert' };
  for (const [kind, csv] of Object.entries(files)) {
    await open();
    await importRows(kind, csv);
    await stays(`${kind}: after the import still in the settings, undo there`);
    if (kind === 'printers') ok(await see("document.querySelector('[data-grp=printer]').textContent.includes('Drucker Importiert')"), 'the new printer shows');
    await settled(page.window());
    await inPage("document.querySelector('#imp-undo').click()");
    ok(await see("location.hash.startsWith('#settings') && !!document.querySelector('#imp-file') && !document.querySelector('#imp-undo')"), `${kind}: undone, still there`);
  }
}

try {
  await page.begin();
  await cancelled();
  await imports();
  await encryptedMove();
  await plainMove();
} finally {
  await page.end();
  await s.stop();
}
