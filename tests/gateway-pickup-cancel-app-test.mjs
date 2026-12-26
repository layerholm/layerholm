// App and gateway as real processes. The workshop deletes a confirmed pickup appointment: the guest reads that it was cancelled and can propose anew, also when
// the guest sends something at the same moment. An answer to a question of the workshop does not make a wish "changed".
import { setFeatures, ok } from './helpers.mjs';
import { guestInvite, setupConnected, startWithApp, syncRounds } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

const h = await startWithApp('lh-pickup-cancel-');
const { call, guest, stopServers, appWish, gatewayWish, waitUntil: until } = h;
const tomorrow = localDay(1), later = localDay(2);
/** YYYY-MM-DD as DD.MM.YYYY. @param {string} day */
const german = (day) => day.split('-').reverse().join('.');

try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, { guest_gateway_pickup: true });
  const anna = await guestInvite(call, guest, 'Anna');
  const ref = (await guest('POST', '/api/wishes', { title: 'Dose' }, anna.cookie)).data.ref;
  ok(await until(async () => !!(await appWish('Dose'))), 'the wish arrives');
  const id = (await appWish('Dose')).id;
  /** The wish as the guest sees it. */
  const seen = () => gatewayWish(anna.cookie, ref);
  /** Sentences of the workshop about a cancelled appointment. */
  const cancelled = async () => ((await seen()).messages || []).filter((n) => n.by === 'workshop' && n.text.startsWith('Die Werkstatt hat den Termin vom '));

  // ---- answer to a question ----
  await call('POST', `wishes/${id}/question`, { text: 'Welche Höhe?' });
  ok(await until(async () => (await seen()).state === 'query'), 'the guest reads the question');
  ok((await guest('POST', `/api/wishes/${ref}/message`, { text: '12 cm' }, anna.cookie)).status === 200, 'the guest answers');
  ok(await until(async () => (await appWish('Dose')).messages?.some((n) => n.text === '12 cm')), 'the answer arrives');
  const answered = await appWish('Dose');
  ok(answered.status === 'query' && answered.guest_hint === 'answer', `only an answer: not "changed" (${answered.status}, ${answered.guest_hint})`);
  await syncRounds(call);
  ok((await seen()).state === 'query', 'and the guest does not read "Geändert"');

  await call('POST', `wishes/${id}/plan`);
  await call('PUT', `wishes/${id}`, { status: 'printed' });
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { ready_for_pickup: true })).status === 200, 'ready for pickup');

  // ---- a proposal that was only proposed is deleted without a message ----
  await call('PUT', `gateway/wish/${id}/pickup`, { appointment: { day: tomorrow, time: '16:30' } });
  ok(await until(async () => (await seen()).appointment?.by === 'workshop'), 'the guest sees the proposal');
  await call('PUT', `gateway/wish/${id}/pickup`, { appointment: null });
  ok(await until(async () => (await seen()).appointment === null), 'proposal gone');
  await syncRounds(call);
  ok((await cancelled()).length === 0, 'nothing was agreed: no cancellation message');

  // ---- confirmed appointment deleted ----
  await call('PUT', `gateway/wish/${id}/pickup`, { appointment: { day: tomorrow, time: '16:30' } });
  ok(await until(async () => (await seen()).appointment?.by === 'workshop'), 'proposal again');
  ok((await guest('POST', `/api/wishes/${ref}/accept`, { day: tomorrow, time: '16:30' }, anna.cookie)).status === 200, 'the guest accepts');
  // the workshop deletes it before the app has pulled the acceptance, and the guest sends another day at the same moment
  const [, early] = await Promise.all([
    call('PUT', `gateway/wish/${id}/pickup`, { appointment: null }),
    guest('POST', `/api/wishes/${ref}/appointment`, { day: later }, anna.cookie)]);
  ok([200, 409].includes(early.status), `the guest's proposal at the same moment gets a clear answer (${early.status})`);
  ok(await until(async () => (await cancelled()).length === 1), 'the guest reads that the appointment was cancelled');
  ok((await cancelled())[0].text === `Die Werkstatt hat den Termin vom ${german(tomorrow)}, 16:30 Uhr, abgesagt.`,
    `the sentence names day and time (${(await cancelled())[0].text})`);
  ok(await until(async () => (await seen()).appointment === null || (await seen()).appointment?.day === later), 'the old appointment is gone');
  if (early.status !== 200) ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: later }, anna.cookie)).status === 200, 'the guest proposes a new day');
  ok(await until(async () => (await call('GET', `gateway/wish/${id}/pickup`)).body.appointment?.day === later), 'the new proposal reaches the app');
  await syncRounds(call);
  ok((await seen()).appointment?.day === later && (await cancelled()).length === 1, 'it stays, and the cancellation stands once');

  // ---- without a time, and twice ----
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { confirm_appointment: true, appointment_seen: { day: later } })).status === 200, 'the workshop confirms');
  ok(await until(async () => (await seen()).appointment?.state === 'confirmed'), 'confirmed');
  await call('PUT', `gateway/wish/${id}/pickup`, { appointment: null });
  await call('PUT', `gateway/wish/${id}/pickup`, { appointment: null });
  ok(await until(async () => (await cancelled()).length === 2), 'the second appointment is cancelled too');
  await syncRounds(call);
  const texts = (await cancelled()).map((n) => n.text);
  ok(texts.length === 2 && texts[1] === `Die Werkstatt hat den Termin vom ${german(later)} abgesagt.`, `once per cancellation (${texts.join(' | ')})`);
} catch (e) {
  ok(false, `pickup cancel: ${e.message}`);
} finally {
  await stopServers();
}
