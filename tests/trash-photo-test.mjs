// Photos of entries taken back from the trash: an older backup shows such an entry again (F9b-05) and it brings its photo back,
// but never a photo the user has deleted or replaced in the meantime.
import { ok, startServer, client } from './helpers.mjs';
import { jpeg, dataUrl } from './jpeg-fixture.mjs';

const S = await startServer({ keepData: true });
const call = client(S.H);
const PW = 'chef-trash-1234';

/** Width in the photo of a spool (marks which picture it is), 0 without photo. @param {number} id @returns {Promise<number>} */
async function photoWidth(id) {
  const answer = await call.plain('GET', `spoolphoto/image?id=${id}`);
  const sof = answer.status === 200 ? answer.buf.indexOf(Buffer.from([0xff, 0xc0])) : -1;
  return sof < 0 ? 0 : answer.buf.readUInt16BE(sof + 7);
}

/**
 * Delete a spool, back up, take it back, let the user change the photo, restore the backup and take the spool back again.
 * @param {(id: number) => Promise<any>} change what the user does with the photo after the first take-back
 * @returns {Promise<number>} width of the photo the spool ends up with
 */
async function roundTrip(change) {
  const { id } = (await call('POST', 'spools', { manufacturer: 'X', material: 'PLA', color: 'Red', weight_g: 1000 })).body;
  await call('PUT', `spoolphoto/save?id=${id}`, { image: dataUrl(jpeg({ w: 100 })) });
  const removed = (await call('DELETE', `spools/${id}`)).body;
  const backup = (await call('POST', 'backups', {})).body[0].name;
  await call('POST', `trash/${removed.trash_id}/restore`, {});
  await change(id);
  await call('POST', `backups/${backup}/restore`, {});
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  await call('POST', `trash/${removed.trash_id}/restore`, {});
  return photoWidth(id);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'backups', {}); // wait for the start backup
  ok(await roundTrip(async () => {}) === 100, 'untouched photo comes back with the older backup');
  ok(await roundTrip((id) => call('DELETE', `spoolphoto/remove?id=${id}`)) === 0, 'a deleted photo does not come back');
  ok(await roundTrip((id) => call('PUT', `spoolphoto/save?id=${id}`, { image: dataUrl(jpeg({ w: 40 })) })) === 0, 'a replaced photo does not come back');
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await S.stop();
}
