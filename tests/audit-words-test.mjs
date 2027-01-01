// p14c low 6: the change log names areas in German and carries no paths or internal words.
import crypto from 'node:crypto';
import fs from 'node:fs';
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
  // every table of routes counts, not only what a feature or a table of the database names
  const lib = new URL('../layerholm/lib/', import.meta.url);
  const tables = ['http/routes-table.js', 'core/extra-modules.js'].map((f) => fs.readFileSync(new URL(f, lib), 'utf8')).join('\n');
  // areas that are only read never reach the log
  // `(items)` is a helper of the bot, not a route
  const routed = [...tables.matchAll(/^ {4}'?([a-z][a-z_-]+)'?: (.*)$/gm)]
    .filter((m) => /^(async )?\(/.test(m[2]) && !m[2].includes("method === 'GET'") && !m[2].startsWith('(items)')).map((m) => m[1]);
  // source guard: precondition only, the areas were found
  ok(routed.length > 20, `Bereiche aus den Routentabellen (${routed.length})`);
  const firsts = [...FEATURES.flatMap((f) => f.routes || []), ...Object.keys(TABLES), ...routed, 'pickup', 'waste', 'slips'];
  const unnamed = [...new Set(firsts)].filter((first) => auditArea(first) === 'Sonstiges');
  // source guard: the route tables are the only list of the areas; a new one without a name shows up here
  ok(!unnamed.length, `jeder Bereich hat einen Namen: ${unnamed.join(' ')}`);
  ok(auditText('POST', ['trash', '6', 'restore']) === 'zurückgeholt (Nr. 6)', 'Wiederherstellen');
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
