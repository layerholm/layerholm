// german-all: allow legacy names (checks the old field names of the compartment label route)
// Create compartments right away (POST labels/anlegen): sub-locations under the shelf, label → storage location, nothing is overwritten
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const regal = (await call('POST', 'locations', { name: 'Regal 1', capacity: 21 })).body;
  const codes = Array.from({ length: 21 }, (_, i) => `1-${String(i + 1).padStart(2, '0')}`);
  const a = await call('POST', 'labels/create', { stock: 'Regal 1', codes });
  ok(a.status === 200 && a.body.created.length === 21 && a.body.existing.length === 0, `21 Fächer auf einmal angelegt (${a.status})`);
  const places = (await call('GET', 'locations')).body;
  const compartments = places.filter((l) => l.parent_id === regal.id);
  ok(compartments.length === 21 && compartments.every((l) => l.parent_slots === 1 && /^Regal 1 Fach 1-\d\d$/.test(l.name)), 'Fächer sind Unterorte von „Regal 1“ mit 1 Platz');
  const m = (await call('GET', 'labels/map?code=1-07')).body;
  ok(m.location === 'Regal 1 Fach 1-07', 'Etikett 1-07 zeigt auf das Fach');
  // second run: nothing duplicated, nothing overwritten
  await call('PUT', 'labels/map', { code: '1-01', location: 'Regal 1' });
  const b = await call('POST', 'labels/create', { stock: 'Regal 1', codes: ['1-01', '1-22'] });
  ok(b.status === 200 && b.body.created.length === 1 && b.body.existing.length === 1 && b.body.existing[0].location === 'Regal 1',
    'schon zugeordnetes Etikett bleibt unverändert');
  ok((await call('GET', 'locations')).body.filter((l) => l.parent_id === regal.id).length === 22, 'genau ein Fach dazugekommen');
  // Error
  ok((await call('POST', 'labels/create', { stock: 'Gibt es nicht', codes: ['1-01'] })).status === 400, 'unbekanntes Lager → 400');
  ok((await call('POST', 'labels/create', { stock: 'Regal 1', codes: [] })).status === 400, 'keine Fächer → 400');
  ok((await call('POST', 'labels/create', { stock: 'Regal 1', codes: ['zu lang!!!!!'] })).status === 400, 'ungültiger Code → 400');
  ok((await call('POST', 'labels/create', { stock: 'Regal 1', codes: Array.from({ length: 201 }, (_, i) => `X${i}`) })).status === 400, 'mehr als 200 → 400');
  // Old field name 'lager' (R32 B5): acts like stock, the response knows only the new names, old and new at once: new wins
  const old = await call('POST', 'labels/create', { lager: 'Regal 1', codes: ['1-23'] });
  ok(old.status === 200 && old.body.created.length === 1 && old.body.neu === undefined && old.body.vorhanden === undefined, `altes lager wirkt (${old.status})`);
  const both = await call('POST', 'labels/create', { lager: 'Gibt es nicht', stock: 'Regal 1', codes: ['1-24'] });
  ok(both.status === 200 && both.body.created.length === 1, 'alt und neu zugleich: neu gilt');
  const use = (await call('GET', 'status')).body.legacy_use.api_paths.find((p) => p.old === 'Feld POST labels/create: lager');
  ok(use && use.count === 2, `Status › Alte Namen zählt lager (${use && use.count})`);
} finally { await S.stop(); }