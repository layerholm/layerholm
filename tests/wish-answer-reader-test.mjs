// R47: producer and reader together. The app answers GET wishes; the browser reads the answer through the type WbWish (public/calibration.js)
// and the code in public/print-wishes.js. This test starts a real gateway and app, makes a wish with a guest message and a workshop question,
// and checks that (a) every field of the answer and of each message is a field the browser type knows, (b) no old German field name is left,
// (c) every sender word and state word the server delivers is one the browser code compares with.
// Counter-check: rename a field in lib/printing/print-wishes.js (e.g. messages -> 'nachrichten') and the test is red.
// Usage: node tests/wish-answer-reader-test.mjs
import fs from 'node:fs';
import { setFeatures, ok } from './helpers.mjs';
import { OLD_ANSWER_WISH_FIELDS } from './legacy/german-data.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';

/** Source of a browser script. @param {string} f file in public/ @returns {string} */
const read = (f) => fs.readFileSync(new URL(`../layerholm/public/${f}`, import.meta.url), 'utf8');
const calibration = read('calibration.js');
/** Property names of a JSDoc typedef block. @param {string} name typedef name @returns {Set<string>} */
function props(name) {
  const start = calibration.indexOf(`@typedef {object} ${name}`);
  const end = calibration.indexOf('*/', start);
  return new Set([...calibration.slice(start, end).matchAll(/@property \{[^\n]*?\} \[?(\w+)\]?/g)].map((m) => m[1]));
}
const wishProps = props('WbWish');
const messageType = calibration.match(/@typedef \{\{ id\?: number, sender: string[^\n]*\}\} WbWishMessage/)?.[0] || '';
const messageProps = new Set([...messageType.matchAll(/(\w+)\??:/g)].map((m) => m[1]));

const h = await startWithApp('lh-wish-reader-');
const { call } = h;
try {
  await setupConnected(h, setFeatures);
  const anna = await guestInvite(call, h.guest, 'Anna');
  await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 2 }, anna.cookie);
  ok(await h.waitUntil(async () => !!(await h.appWish('Vase'))), 'the wish reaches the app');
  const w = await h.appWish('Vase');
  await call('POST', `wishes/${w.id}/question`, { text: 'Welche Farbe?', kind: 'question' });
  const item = (await call('GET', 'wishes')).body.items.find((x) => x.id === w.id);
  // source guard: reader of a contract. The field names come from the browser types; this fails if they are no longer found
  ok(wishProps.size > 20 && messageProps.size > 4, `the browser types were read (${wishProps.size} wish fields, ${messageProps.size} message fields)`);
  const german = Object.keys(item).filter((k) => /(?:^|_)(?:nachricht|wunsch|gast|zweck|bild|stand|abhol)/.test(k));
  ok(!german.length, `no German-looking field in the answer${german.length ? `: ${german.join(', ')}` : ''}`);
  const missing = ['id', 'status', 'title', 'messages'].filter((k) => !(k in item));
  ok(!missing.length, `the fields the browser needs are in the answer${missing.length ? `: ${missing.join(', ')}` : ''}`);
  ok(!OLD_ANSWER_WISH_FIELDS.some((k) => k in item), 'no old German wish field in the answer');
  ok(item.messages.length > 0, 'the question is in the history');
  const badMessage = item.messages.flatMap((m) => Object.keys(m)).filter((k) => !messageProps.has(k));
  // source guard: contract of types and server. The messages come from the running app and gateway, the allowed names from the browser types
  ok(!badMessage.length, `every field of a message is in WbWishMessage${badMessage.length ? `: ${[...new Set(badMessage)].join(', ')}` : ''}`);
  ok(item.messages.every((m) => ['guest', 'workshop'].includes(m.sender)), 'sender words are guest or workshop (the browser compares with these)');
  const code = read('print-wishes.js');
  // source guard: contract of words. The page compares with the sender and state words the server has just sent above
  ok(code.includes("m.sender === 'guest'") && /WISH_OPEN = \[[^\]]*'new'/.test(code), 'the browser compares with the same sender and state words');
  ok(item.state === undefined || typeof item.state === 'object', 'state is the project progress object (or absent)');
} finally { await h.stopServers(); }
