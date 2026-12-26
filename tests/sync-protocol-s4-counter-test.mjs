// Counter-test of package S4 with real processes: a command that is renamed on ONE side only must turn the flows red.
// The app is started from a copy of this clone in which two command names differ (account_block, settings_set); the gateway is this clone. The steps that are green in
// tests/sync-protocol-s4-test.mjs must now fail, and the wire check must find the stray names.
import fs from 'node:fs';
import { ok } from './helpers.mjs';
import { commandsOnWire, unknownNames } from './sync-protocol-helpers.mjs';
import { counterRun, mutatedCopy } from './sync-protocol-pairs.mjs';
import { alive } from './sync-protocol-s2.mjs';
import { inviteGuest } from './sync-protocol-scenario.mjs';
import { settingsFlow } from './sync-protocol-s3.mjs';
import { nameFlow } from './sync-protocol-s4.mjs';

const OK_STATUS = 200;
const APP_DIR = ['layerholm', 'lib', 'gateway'];

const mutant = mutatedCopy('layerholm-s4-mutant-', [...APP_DIR, 'gateway-link.js'], "command('account_block'", "command('account_blok'");
const settingsFile = `${mutant}/${APP_DIR.join('/')}/gateway-settings.js`;
fs.writeFileSync(settingsFile, fs.readFileSync(settingsFile, 'utf8').replaceAll("runCommand('settings_set'", "runCommand('settings_sett'"));

await counterRun(mutant, async (h, note, failed, longUntil) => {
  await settingsFlow(h, note, 'C', 1);
  ok(failed.some((m) => m.includes('delete_days')), `counter: the settings flow is red when the app sends another command name (${failed.slice(0, 2).join(' | ')})`);
  const erna = await inviteGuest(h, 'ErnaC');
  /** @returns {Promise<any>} the guest in the list of the app */
  const listed = async () => ((await h.call('GET', 'gateway/guests')).body.guests || []).find((/** @type {any} */ g) => g.name === 'ErnaC');
  ok(await longUntil(async () => (await listed())?.state === 'active'), 'counter: the account of the guest arrives in the app');
  ok((await h.call('PUT', `gateway/guests/${erna.id}`, { action: 'block' })).status === OK_STATUS, 'counter: the app accepts the block (the command goes out)');
  ok(!(await h.until(async () => !(await alive(h, erna.cookie)))), 'counter: the block of an account has no effect when the app sends another command name');
  failed.length = 0;
  await nameFlow(h, note, 'C');
  ok(failed.length === 0, `counter: the names straight at the gateway are not touched by the change of the app (${failed.slice(0, 2).join(' | ')})`);
  const wire = commandsOnWire(h.recorder.exchanges);
  /** @type {(name: string) => boolean} */
  const stray = (name) => wire.strays.some((l) => l.includes(name));
  ok(stray('settings_sett') && stray('account_blok'), `counter: the wire check finds the stray names (${wire.strays.length} lines)`);
  const strayKeys = unknownNames(h.recorder.exchanges).filter((l) => l.includes('/sync/command'));
  ok(strayKeys.length === 0, 'counter: the keys of the commands are all right, only the command names are wrong');
});
