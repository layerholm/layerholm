// A choice the app does not know is refused with 400 and nothing changes: replaced by the usual one, the entry would say something
// nobody chose (a sale booked as private, an empty spool put back into the stock, the archive written to another target).
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
/** Setup and control calls: anything but success ends the test. @param {[string, string, any?]} request @returns {Promise<any>} */
const must = async (...request) => {
  const answer = await call(...request);
  if (answer.status < 400) return answer.body;
  throw new Error(`${request[0]} ${request[1]}: ${answer.status} ${answer.body?.error}`);
};
/**
 * Send a wrong word: refused, and what `read` shows stays the same.
 * @param {string} name
 * @param {[string, string, any]} request
 * @param {() => Promise<any>} read
 * @returns {Promise<void>}
 */
async function refused(name, [m, p, body], read) {
  const before = JSON.stringify(await read());
  const r = await call(m, p, body);
  ok(r.status === 400 && /gibt es nicht/.test(r.body?.error || ''), `${name}: ${r.status} ${r.body?.error}`);
  ok(JSON.stringify(await read()) === before, `${name}: nichts geändert`);
}

try {
  await must('POST', 'auth/setup', { name: 'chef', password: 'unknown-choice-password' });
  await setFeatures(call, { receipt_archive: true, repairs: true });
  const spool = await must('POST', 'spools', { manufacturer: 'Testhaus', material: 'PLA', color: 'Rot', weight_g: 1000 });
  const unit = await must('POST', 'ams_units', { name: 'AMS A', slots: 4 });
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: spool.id });
  /** What the app shows of the units. @returns {Promise<any>} */
  const ams = () => must('GET', 'ams');
  /** All prints. @returns {Promise<any>} */
  const prints = () => must('GET', 'prints');
  /** All cases. @returns {Promise<any>} */
  const repairs = () => must('GET', 'repairs');
  await refused('Fach leeren', ['POST', 'ams/unload', { unit_id: unit.id, slot: 1, action: 'gone' }], ams);
  const print = { name: 'Teil', date: '2026-12-30', duration_s: 60, items: [{ spool_id: spool.id, grams: 5 }] };
  await refused('Druck', ['POST', 'prints', { ...print, sale: 'sold' }], prints);
  await refused('Garantie', ['POST', 'repairs', { device_kind: 'other', other_name: 'Fön', title: 'broken', warranty: 'sure' }], repairs);
  await refused('Kalibrierung', ['PUT', 'calib', { kind: 'roll', spool_id: spool.id, k: 0.02 }], () => must('GET', `calib?spool=${spool.id}`));
  await refused('Belegarchiv', ['PUT', 'receipt-archive', { destination: 'mine' }], async () => (await must('GET', 'receipt-archive')).destination);
  await must('POST', 'prints', { ...print, sale: 'selling' });
  await must('POST', 'repairs', { device_kind: 'other', other_name: 'Fön', title: 'broken', warranty: 'yes' });
  await must('POST', 'ams/unload', { unit_id: unit.id, slot: 1, action: 'empty' });
  ok(true, 'die bekannten Wörter gehen');
} finally { await S.stop(); }
