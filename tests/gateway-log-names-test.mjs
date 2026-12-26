// Guest names in logs and notices, with the real app and real gateway: reset link and "wish for a guest" write their lines with the number only, and after
// deleting the guest no log line, waiting notice or gateway log names the guest, old lines with "(Name)" included (round 20, F1).
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { startWithApp, setupConnected, guestInvite, syncRounds } from './gateway-helpers.mjs';

const NAME = 'Quastenflosser';
const h = await startWithApp('lh-log-names-');
const { call, guest, app, gateway } = h;
/** Every text of the app log, the waiting notices and the stored resends. */
const stored = () => lineRead(app.data, `SELECT COALESCE((SELECT group_concat(text, char(10)) FROM app_log), '') || char(10)
  || COALESCE((SELECT group_concat(value, char(10)) FROM alert_state), '') AS t`).t;

try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, { guest_gateway_reset: true, guest_gateway_wish_for: true });
  const { id, cookie } = await guestInvite(call, guest, NAME);
  await h.waitUntil(async () => ((await call('GET', 'gateway/guests')).body.guests || []).some((g) => g.name === NAME && g.state === 'active'));
  await guest('POST', '/api/wishes', { title: 'Becher', note: 'blau' }, cookie);
  await syncRounds(call, 2);
  ok((await call('POST', `gateway/guests/${id}/wish`, { title: 'Halter', qty: 1 })).status < 300, 'wish entered for the guest');
  ok((await call('POST', `gateway/guests/${id}/reset-link`, {})).status === 201, 'reset link made');
  await call('DELETE', `gateway/guests/${id}/reset-link`);
  for (const action of ['block', 'release']) await call('PUT', `gateway/guests/${id}`, { action });
  await call('PUT', `gateway/guests/${id}`, { action: 'extend', days: 40 });
  await syncRounds(call, 2);
  const lines = stored();
  ok(new RegExp(`Reset-Link für Gast ${id} erzeugt durch chef`).test(lines), 'the reset link line names the number');
  ok(new RegExp(`für Gast ${id} eingetragen durch chef`).test(lines), 'the wish line names the number');
  ok(!lines.includes(NAME), `no stored line names the guest (${lines.split('\n').filter((l) => l.includes(NAME)).join(' | ')})`);
  ok(!gateway.log().includes(NAME), 'the gateway log does not name the guest');

  // ---- lines written by an earlier version go with the guest ----
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  const area = 'Gast-Pforte';
  const add = db.prepare("INSERT INTO app_log (ts, level, area, text) VALUES (?, 'warn', ?, ?)");
  for (const text of [`Reset-Link für Gast ${id} (${NAME}) erzeugt durch chef, gültig 24 Stunden`, `Gast-Pforte: Wunsch 7 für Gast ${id} (${NAME}) eingetragen durch chef`]) {
    add.run(new Date().toISOString(), area, text);
  }
  db.close();
  ok((await call('DELETE', `gateway/guests/${id}`)).status === 200, 'guest deleted');
  await syncRounds(call, 2);
  ok(!stored().includes(NAME), 'after deleting no stored line names the guest, old ones included');
} finally {
  await h.stopServers();
}
