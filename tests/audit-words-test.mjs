// p14c low 6: the change log names areas in German and carries no paths or internal words.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';
import { TABLES } from '../layerholm/lib/db/tables.js';
import { auditArea, auditText } from '../layerholm/lib/http/audit-words.js';

const S = await startServer(), call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await call('POST', 'locations', { name: 'Regal' });
  const project = (await call('POST', 'projects', { name: 'Teil' })).body;
  await call('DELETE', `projects/${project.id}`);
  const trash = (await call('GET', 'trash')).body;
  await call('POST', `trash/${(trash.items || trash)[0].id}/restore`, {});
  const text = (await call('GET', 'log/download')).text;
  for (const want of ['Lagerorte', 'Projekte', 'gelöscht (Nr. ', 'zurückgeholt (Nr. ']) ok(text.includes(want), `Protokoll enthält „${want}“`);
  ok(!/customers|projects|trash|plates|\w\/\d/.test(text), `keine internen Wörter oder Pfade: ${text.slice(0, 600)}`);
  const firsts = [...FEATURES.flatMap((f) => f.routes || []), ...Object.keys(TABLES)];
  const unnamed = [...new Set(firsts)].filter((first) => auditArea(first) === 'Sonstiges');
  ok(!unnamed.length, `jeder Bereich hat einen Namen: ${unnamed.join(' ')}`);
  ok(auditText('POST', ['trash', '6', 'restore']) === 'zurückgeholt (Nr. 6)', 'Wiederherstellen');
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
