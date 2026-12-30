// The report window in a real browser. Without a project address: no way by e-mail and no question. With one: the question, the remembered choice, the
// mailto link (long text is copied), pictures (several, pasted, dropped, removed, too many, too big, not a picture, metadata gone, saved, copied,
// shared, nothing goes over the network), the question before closing, the section in "My account". Phone (375) and PC (1280), light and dark.
// Without Edge: skipped. REPORT_SHOTS=<folder> writes screenshots.
import { ok, skip, startServer, client, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, edgeOpen, edgeShot, edgeClean, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

if (!EDGE) { skip('report send: no Edge'); process.exit(0); }
const ADDRESS = 'reports@example.org', PASSWORD = 'report-send-1234', SHOTS = process.env.REPORT_SHOTS || '';
const { edge, start } = await edgeBegin('edge-report-send-');
/** Wait until an expression in the page is true. @param {string} expression @returns {Promise<boolean>} */
const until = (expression) => waitUntil(() => edge.evalInPage(`Boolean(${expression})`), 9000, 100);
/** Run in the page. @param {string} code @returns {Promise<any>} */
const run = (code) => edge.evalInPage(code);
const CLOSED = "!document.querySelector('#modal[open]')";

// Stand-ins inside the page: clipboard, share sheet, confirm, downloads, and a record of every request the page sends
const STUBS = `(() => {
  const w = window; w.calls = []; w.copiedText = ''; w.copiedItems = []; w.shared = null; w.saved = []; w.asked = []; w.answer = true; w.mails = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async (t) => { w.copiedText = t; }, write: async (items) => { w.copiedItems.push(...items); } } });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!d.files });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { w.shared = d; } });
  w.confirm = (q) => { w.asked.push(q); return w.answer; };
  const realFetch = w.fetch; w.fetch = (url, o) => { w.calls.push((o?.method || 'GET') + ' ' + url); return realFetch(url, o); };
  const send = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function (b) { w.calls.push('XHR'); return send.call(this, b); };
  navigator.sendBeacon = () => { w.calls.push('beacon'); return true; };
  document.addEventListener('click', (e) => { const a = e.target.closest?.('a'); if (!a) return;
    if (a.download) { w.saved.push(a.download); e.preventDefault(); } if (a.id === 'report-mail') { w.mails.push(a.href); e.preventDefault(); } }, true);
})()`;

// Makes picture files in the page. secret = text hidden in the metadata (JPEG: EXIF block, PNG: text chunk)
const MAKE = `window.make = async (type, secret = '', size = 40) => {
  const c = document.createElement('canvas'); c.width = size; c.height = size; c.getContext('2d').fillRect(0, 0, size / 2, size);
  const bytes = new Uint8Array(await (await new Promise((r) => c.toBlob(r, type))).arrayBuffer());
  const extra = new TextEncoder().encode(secret);
  let out = bytes;
  if (secret && type === 'image/jpeg') {
    const head = [255, 225, 0, extra.length + 8, 69, 120, 105, 102, 0, 0];
    out = new Uint8Array([...bytes.slice(0, 2), ...head, ...extra, ...bytes.slice(2)]);
  } else if (secret) {
    const data = [116, 69, 88, 116, 67, 0, ...extra];
    let crc = -1; for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
    crc = (crc ^ -1) >>> 0;
    const chunk = [0, 0, 0, data.length - 4, ...data, crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255];
    out = new Uint8Array([...bytes.slice(0, 33), ...chunk, ...bytes.slice(33)]);
  }
  return new File([out], 'Anna Wohnung.' + type.split('/')[1], { type });
};
window.give = (files, how) => {
  const data = new DataTransfer(); files.forEach((f) => data.items.add(f));
  const form = document.querySelector('#modal form');
  if (how === 'paste') form.querySelector('#report-text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  else if (how === 'drop') { const e = new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }); form.dispatchEvent(e); return e.defaultPrevented; }
  else { const input = form.querySelector('#shot-file'); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true })); }
};`;

const SHOWN = "document.querySelectorAll('#shot-list .shot').length";
const NOTE = "document.querySelector('#shot-note').textContent";
/** Is the part of this way shown? @param {string} way @returns {string} expression */
const PART = (way) => `(document.querySelector('#modal [data-part="${way}"]')?.hidden === false)`;
/** Click inside the open window. @param {string} selector @returns {Promise<any>} */
const tap = (selector) => run(`document.querySelector('#modal ${selector}').click()`);
/** Type into the text field like a person. @param {string} text @returns {Promise<any>} */
const type = (text) => run(`(() => { const a = document.querySelector('#report-text'); a.value += ${JSON.stringify(text)};
  a.dispatchEvent(new Event('input', { bubbles: true })); })()`);

/** Open the report window from the header button. @param {string} base @returns {Promise<void>} */
async function openWindow(base) {
  await edgeOpen(edge, `${base}/#stock`, "document.querySelector('#bug-btn:not([hidden])') && document.querySelector('#view').children.length");
  await run(STUBS);
  await run(MAKE);
  await run("document.querySelector('#bug-btn').click()");
  ok(await until("document.querySelector('#modal[open] #report-text')"), 'the window opens');
}

/** Close with the button. @returns {Promise<void>} */
async function close() {
  await run("window.answer = true");
  await tap('.m-foot [data-close]');
  await until(CLOSED);
}

/** Sign the browser in as one account. @param {Awaited<ReturnType<typeof client>>} call @param {string} base @returns {Promise<void>} */
async function signIn(call, base) {
  await edge.dispatch('Network.clearBrowserCookies');
  for (const pair of String(call.jar.a).split('; ')) await edgeCookie(edge, pair, base);
}

/** No project address: GitHub and copying only. @returns {Promise<void>} */
async function withoutAddress() {
  const s = await startServer({ env: { LAYERHOLM_REPORT_MAIL: 'off' } });
  try {
    const call = client(s.H);
    await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
    await signIn(call, s.H);
    await openWindow(s.H);
    ok(await run("!document.querySelector('#report-ask') && !document.querySelector('#report-mail') && !document.querySelector('#report-other')"),
      'no address: no question, no mail button, no other way');
    ok(await until(PART('github')), 'no address: GitHub at once');
    ok(await run("document.querySelector('#report-issue-link').href.startsWith('https://github.com/')"), 'no address: the issue page is linked');
    await close();
    await edgeOpen(edge, `${s.H}/#settings?g=account`, "document.querySelector('#acc-pw')");
    const gone = "!document.querySelector('#acc-report') && !document.querySelector('.set-grp[data-grp=\"account\"]').textContent.includes('Fehler melden')";
    ok(await until(gone), 'no address: no section in the account');
  } finally { await s.stop(); }
}

/** First time: the question; the tap keeps the choice. @param {Function} call @param {string} base */
async function checkQuestion(call, base) {
  await openWindow(base);
  ok(await run("!document.querySelector('#report-ask').hidden && document.querySelector('#report-remember').checked"), 'asks, with "remember" ticked');
  ok(await run(`${PART('github')} === false && ${PART('mail')} === false && document.querySelector('#report-other').hidden`), 'no way shown before the answer');
  ok(await run("/öffentlich/.test(document.querySelector('#report-ask').textContent) && /Mailadresse/.test(document.querySelector('#report-ask').textContent)"),
    'one sentence for each way');
  await tap('[data-way="mail"]');
  ok(await until(`${PART('mail')} && document.querySelector('#report-ask').hidden`), 'e-mail chosen');
  ok(await until("window.calls.includes('PUT /api/comfort/report-way')"), 'the choice is stored');
  ok(await waitUntil(async () => (await call.plain('GET', 'comfort/report-way')).body.way === 'mail', 9000, 100), 'the server has it');
}

/** The mailto link carries subject and text; a long text is copied instead. */
async function checkMail() {
  await type('Knopf tut nichts & mehr?');
  const href = await run("document.querySelector('#report-mail').href");
  const head = `mailto:${ADDRESS}?subject=${encodeURIComponent(await run('REPORT_SUBJECTS.bug'))}&body=`;
  ok(href.startsWith(head) && head.includes('Layerholm'), `address and subject: ${href.slice(0, 80)}`);
  const body = decodeURIComponent(href.split('&body=')[1]);
  ok(body === await run("document.querySelector('#report-text').value.replace(/\\n/g, '\\r\\n')"), 'the body is exactly the text of the field');
  await tap('#report-mail');
  ok(await run("window.mails.length === 1 && window.copiedText === ''"), 'short text: the link alone, nothing is copied');
  await type('x'.repeat(2500));
  const long = await run("document.querySelector('#report-mail').href");
  ok(long.length <= 1900 && /kopierten Text/.test(decodeURIComponent(long)) && !long.includes('xxxx'), `long text stays out of the link (${long.length})`);
  ok(await run("/zu lang/.test(document.querySelector('#report-mail-note').textContent)"), 'and the window says so');
  await tap('#report-mail');
  ok(await until("window.copiedText.endsWith('xxxx') && window.copiedText.includes('Knopf tut nichts')"), 'the tap copies the whole text');
  await run("navigator.clipboard.writeText = async () => { throw new Error('http'); }; document.execCommand = () => false;");
  await tap('#report-mail');
  ok(await until("/Kopieren ging nicht/.test(document.querySelector('#report-mail-note').textContent)"), 'copying failed: never claimed as copied');
}

/** Next time only the remembered way; another way without the tick does not replace it. @param {Function} call @param {string} base */
async function checkRemembered(call, base) {
  await openWindow(base);
  ok(await run(`document.querySelector('#report-ask').hidden && ${PART('mail')} && !${PART('github')}`), 'only the remembered way');
  await tap('#report-other');
  ok(await run("!document.querySelector('#report-ask').hidden"), '"Anderen Weg wählen" asks again');
  await tap('#report-remember');
  await tap('[data-way="github"]');
  ok(await until(`${PART('github')} && !${PART('mail')}`), 'GitHub for this time');
  ok((await call.plain('GET', 'comfort/report-way')).body.way === 'mail' && !(await run("window.calls.some((c) => c.startsWith('PUT'))")), 'not stored without the tick');
  await close();
}

/** Choosing, pasting and dropping pictures; previews, limit, removing. @param {string} base */
async function checkPictures(base) {
  await openWindow(base);
  await run("window.calls.length = 0");
  await run("(async () => give([await make('image/png', 'GEHEIMORT'), await make('image/jpeg', 'GEHEIMORT')]))()");
  ok(await until(`${SHOWN} === 2`), 'two pictures at once');
  ok(await run("[...document.querySelectorAll('#shot-list img')].every((i) => i.src.startsWith('blob:'))"), 'previews stay in the browser');
  await until("[...document.querySelectorAll('#shot-list img')].every((i) => i.naturalWidth === 40)");
  ok(await run("[...document.querySelectorAll('#shot-list img')].every((i) => i.naturalWidth === 40)"), 'the previews show the pictures');
  await run("(async () => give([await make('image/png')], 'paste'))()");
  ok(await until(`${SHOWN} === 3`), 'pasted with Ctrl+V');
  ok(await run("(async () => give([await make('image/png')], 'drop'))()"), 'a dropped file does not leave the app');
  ok(await until(`${SHOWN} === 4`), 'dropped onto the window');
  await run("(async () => give([await make('image/png'), await make('image/png'), await make('image/png')]))()");
  ok(await until(`${SHOWN} === 5 && /Höchstens 5 Bilder/.test(${NOTE})`), 'the limit of five with its sentence');
  await tap('[data-shot-remove="0"]');
  await tap('[data-shot-remove="3"]');
  ok(await run(`${SHOWN} === 3`), 'single pictures removed');
  await run("give([new File(['kein bild'], 'notiz.txt', { type: 'text/plain' })])");
  ok(await until(`/notiz\\.txt“ ist kein Bild/.test(${NOTE}) && ${SHOWN} === 3`), 'not a picture');
  await run("give([new File([new Uint8Array(21 * 1024 * 1024)], 'riesig.png', { type: 'image/png' })])");
  ok(await until(`/riesig\\.png“ ist größer als 20 MB/.test(${NOTE}) && ${SHOWN} === 3`), 'too big');
}

/** What leaves the window: shared, saved and copied files carry pixels only and own names; nothing goes over the network. */
async function checkWays() {
  ok(await run("document.querySelector('#modal .shot-hint').offsetParent !== null || document.querySelector('[data-part=\"mail\"] .shot-hint').offsetParent !== null"),
    'with pictures the window says that it attaches nothing');
  ok(await run("/hängt die Bilder nicht/.test(document.querySelector('#modal [data-part=\"mail\"]').textContent)"), 'no "attached"');
  await tap('[data-shot-share]');
  ok(await until('window.shared'), 'share sheet called');
  const files = await run(`(async () => JSON.stringify(await Promise.all(window.shared.files.map(async (f) => [f.name, f.type,
    /GEHEIMORT|Exif|tEXt/.test(new TextDecoder('latin1').decode(await f.arrayBuffer()))]))))()`);
  ok(/^\[\["layerholm-bild-\d\.(jpg|png)"/.test(files) && !files.includes('Anna') && !files.includes('true'), `own names, no metadata: ${files}`);
  ok(await run("window.shared.text === document.querySelector('#report-text').value"), 'the text goes along');
  await run("window.saved.length = 0");
  await tap('[data-shot-save]');
  ok(await run("window.saved.length === 3 && window.saved.every((n) => n.startsWith('layerholm-bild-'))"), 'every picture saved');
  ok(await run("getComputedStyle(document.querySelector('#modal .shot-copy')).display === 'none'"), 'no "copy picture" by e-mail');
  await tap('#report-other');
  await tap('#report-remember');
  await tap('[data-way="github"]');
  ok(await run("document.querySelector('#modal .shot-copy').offsetParent !== null"), '"copy picture" on GitHub');
  await tap('[data-shot-copy="0"]');
  ok(await until("window.copiedItems.length === 1 && window.copiedItems[0].types.join() === 'image/png'"), 'picture on the clipboard as PNG');
  ok(await run("window.calls.length === 0"), `no request with pictures: ${await run('window.calls.join()')}`);
}

/** The real Escape key, pressed twice: the browser must not close the window on its own the second time. */
async function checkEscapeKey() {
  await run("document.querySelector('#report-text').focus(); window.answer = false; window.asked.length = 0");
  for (let i = 0; i < 2; i++) {
    for (const t of ['keyDown', 'keyUp']) await edge.dispatch('Input.dispatchKeyEvent', { type: t, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  }
  ok(await until('window.asked.length === 2') && await run(`!(${CLOSED}) && ${SHOWN} === 3`), 'the Escape key asks each time');
}

/** Closing releases the previews. The browser may still show a released picture from its cache, so the release itself is watched. */
async function checkRelease() {
  await run(`window.urls = [...document.querySelectorAll('#shot-list img')].map((i) => i.src); window.revoked = [];
    const revoke = URL.revokeObjectURL; URL.revokeObjectURL = (u) => { window.revoked.push(u); revoke.call(URL, u); };`);
  await close();
  ok(await run('window.asked.length === 4'), 'asked once more, then closed');
  ok(await until('window.urls.length === 3 && window.urls.every((u) => window.revoked.includes(u))'), 'the previews are released');
}

/** Closing with text or pictures asks; afterwards the pictures are gone. @param {string} base */
async function checkClosing(base) {
  await run("window.answer = false; window.asked.length = 0");
  await tap('.m-foot [data-close]');
  await tap('.m-head [data-close]');
  await run("document.querySelector('#report-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
  ok(await run(`window.asked.length === 3 && !(${CLOSED}) && ${SHOWN} === 3`), 'X, "Schließen" and Escape ask and leave everything');
  await checkEscapeKey();
  await run('window.asked.length = 3');
  await checkRelease();
  await run("document.querySelector('#bug-btn').click()");
  ok(await until(`document.querySelector('#modal[open] #report-text') && ${SHOWN} === 0`), 'opened again: no pictures');
  await run('window.asked.length = 0');
  await tap('.m-foot [data-close]');
  ok(await until(`${CLOSED} && window.asked.length === 0`), 'nothing typed: closes without asking');
  await openWindow(base);
  await type('nur Text');
  await run('window.answer = false; window.asked.length = 0');
  await tap('.m-foot [data-close]');
  ok(await run(`window.asked.length === 1 && !(${CLOSED})`), 'typed text alone asks too');
  await close();
}

/** The section in the account: shows and changes the choice, found by the search of the settings and of the help. @param {Function} call @param {string} base */
async function checkSection(call, base) {
  await edgeOpen(edge, `${base}/#settings?g=account&f=acc-report`, "document.querySelector('#acc-report input[name=\"report-way\"]')");
  ok(await run("document.querySelector('#acc-report input:checked').value === 'mail'"), 'shows the stored choice');
  ok(await run("/weder Passwort noch Token/.test(document.querySelector('#acc-report').textContent)"), 'no GitHub credentials are stored');
  await run("document.querySelector('#acc-report input[value=\"ask\"]').click()");
  ok(await waitUntil(async () => (await call.plain('GET', 'comfort/report-way')).body.way === 'ask', 9000, 100), 'changed to asking');
  if (await run("Boolean(document.querySelector('#set-search'))")) {
    for (const word of ['Fehler melden', 'GitHub', 'Bug']) {
      await run(`(() => { const i = document.querySelector('#set-search'); i.value = ${JSON.stringify(word)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      ok(await run("(() => { const g = document.querySelector('.set-grp[data-grp=\"account\"]'); return !g.hidden && g.open; })()"), `settings search "${word}"`);
    }
  }
  for (const word of ['Fehler melden', 'GitHub', 'Bug']) {
    await edgeOpen(edge, `${base}/#help?q=${encodeURIComponent(word)}`, "document.querySelector('#help-out .help-faq')");
    ok(await run("[...document.querySelectorAll('#help-out .help-faq')].some((d) => d.textContent.includes('Wie melde ich einen Fehler'))"), `help search "${word}"`);
  }
}

/** Layout of the window with pictures and of the account section, in all four looks. @param {string} base */
async function checkLooks(base) {
  await eachScreen(edge, async ({ tag, width, dark }) => {
    const name = `${width}-${dark ? 'dark' : 'light'}`;
    await openWindow(base);
    if (await run("!document.querySelector('#report-ask').hidden")) await edgeShot(edge, SHOTS, `send-ask-${name}`);
    await run("(async () => give([await make('image/png', '', 800), await make('image/jpeg', '', 800), await make('image/png', '', 800)]))()");
    await until(`${SHOWN} === 3`);
    for (const way of ['mail', 'github']) {
      await run(`reportShowWay(document.querySelector('#modal form'), '${way}')`);
      const fits = "(() => { const b = document.querySelector('#modal .m-body'); return b.scrollWidth <= b.clientWidth + 1; })()";
      ok(await run(fits), `${tag}: the window with ${way} does not scroll sideways`);
      await run(`document.querySelector('#modal .shot-part').scrollIntoView()`);
      await edgeShot(edge, SHOTS, `send-${way}-${name}`);
    }
    await close();
    await edgeOpen(edge, `${base}/#settings?g=account&f=acc-report`, "document.querySelector('#acc-report input')");
    await edgeClean(edge, ok, `${tag} account`, width);
    await edgeShot(edge, SHOTS, `send-settings-${name}`);
  });
}

try {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await withoutAddress();
  const s = await startServer({ env: { LAYERHOLM_REPORT_MAIL: ADDRESS } });
  try {
    const call = client(s.H);
    await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
    await signIn(call, s.H);
    await checkQuestion(call, s.H);
    await checkMail();
    await close();
    await checkRemembered(call, s.H);
    await checkPictures(s.H);
    await checkWays();
    await checkClosing(s.H);
    await checkSection(call, s.H);
    await checkLooks(s.H);
    ok(await run('(window.__errors || []).join()') === '', `no errors in the page: ${await run('(window.__errors || []).join()')}`);
    await call('POST', 'users', { name: 'bench', password: PASSWORD, role: 'workshop' });
    await call('POST', 'users', { name: 'viewer', password: PASSWORD, role: 'view' });
    for (const [user, has] of [['bench', true], ['viewer', false]]) {
      const other = client(s.H);
      await other('POST', 'auth/login', { name: user, password: PASSWORD });
      await signIn(other, s.H);
      await edgeOpen(edge, `${s.H}/#settings`, "document.querySelector('#acc-pw')");
      ok(await until(has ? "document.querySelector('#acc-report input')" : "!document.querySelector('#acc-report')"), `${user}: section ${has ? 'there' : 'not there'}`);
    }
  } finally { await s.stop(); }
} finally {
  await edgeStop(start);
}
